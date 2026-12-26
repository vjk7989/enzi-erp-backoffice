// E38.16 edge tests: points given back reach the books once. Everything goes through the real actions and the real runner.
// Amounts are worked out by hand from the spec (docs/bmad/epics/e38-leftovers.md, E38.16). One point = Rs 1.
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { balance } from "@enzi/domain/sales/loyalty";
import { onHand } from "@enzi/domain/stock/ledger";
import { renderHook } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";

import { useReturnAction, type ReturnOp } from "../selling/customer-returns/actions";
import { customerReturnRepo } from "../selling/customer-returns/data";
import { creditRepo, customerRepo, pointsRepo } from "../selling/customers/data";
import { orderRepo, useOrderAction } from "../selling/orders/data";
import { shipmentRepo } from "../selling/shipments/repo";
import { creditNoteRepo, issueTaxInvoice, taxInvoiceRepo } from "../selling/tax-invoices/data";
import { sessionRepo, useSell } from "../selling/till/data";
import { useCounterReturn } from "../selling/till/returns";
import { ledgerRepo } from "../stock/ledger/data";
import { journalRepo, lockRepo, periodRepo } from "./data";
import { loadPostingData, pendingPostings, postNewEvents, type PostingData } from "./posting";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const DAY = "2026-12-11";
const ALL = { pageSize: 100_000 } as const;
const PRIOR = "ENZ-900000"; // the order the customer's first 1,000 points came from
const SKUS = ["sku-flex-jogger-sage-s", "sku-shift-hoodie-ember-s", "sku-pace-tee-charcoal-xxl"];
const styles = seedStyles as never as Style[];
const MISSING = "The credit note of this return is missing.";
const finance = (): Ctx => ({ user: { id: "usr-farah", name: "Finance One", role: "finance" }, at: new Date().toISOString() });

let clock = 0;
const tick = () => vi.setSystemTime(new Date(Date.parse(`${DAY}T06:00:00.000Z`) + ++clock * 60_000));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:promotions", "[]");
  clock = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  tick();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Line = [price: number, kind: "open" | "sent"];
type Web = { id: string; number: string; customerId: string };

/** A customer with 1,000 points from an earlier order. */
async function customer(id: string): Promise<string> {
  await customerRepo.createWithId(id, { phone: `+9198111100${id.slice(-2)}`, name: "Edge", addresses: [] } as never);
  await pointsRepo.create({ at: DAY, customerId: id, kind: "earn", points: 1000, ref: PRIOR });
  return id;
}

/** A paid web order; the "sent" lines are delivered and invoiced, the "open" ones can be cancelled. */
async function web(no: number, customerId: string, lines: Line[], points: number, earned = 0): Promise<Web> {
  tick();
  const total = Math.round(lines.reduce((s, [p]) => s + p, 0) * 100) / 100;
  const number = `ENZ-90000${no}`;
  const at = new Date().toISOString();
  const row = await orderRepo.create({
    number, customerId, channel: "web", shipping: 0,
    shipTo: { name: "Edge", phone: "+919811110001", line: "1 Edge Road", city: "Pune", stateCode: "MH", pin: "411001" },
    lines: lines.map(([unitPrice, kind], i) => ({ skuId: SKUS[i]!, qty: 1, unitPrice, reservedQty: 0, shippedQty: kind === "sent" ? 1 : 0, cancelledQty: 0, returnedQty: 0 })),
    payment: { method: "upi", gatewayRef: `DEMO-PAY-90000${no}`, paidAt: at, amount: Math.round((total - points) * 100) / 100, storeCredit: 0, points },
  } as never);
  if (points > 0) await pointsRepo.create({ at: DAY, customerId, kind: "redeem", points, ref: number });
  if (earned > 0) await pointsRepo.create({ at: DAY, customerId, kind: "earn", points: earned, ref: number });
  const sent = lines.flatMap(([unitPrice, kind], i) => (kind === "sent" ? [{ skuId: SKUS[i]!, qty: 1, unitPrice }] : []));
  if (sent.length > 0) {
    const invoice = await issueTaxInvoice({
      series: "W", locationId: "loc-bhiwandi", date: DAY, recipient: { name: "Edge", address: "1 Edge Road, Pune" }, placeOfSupplyState: "MH", refType: "shipment", refId: `shp-edge-${no}`,
      lines: sent.map((l) => ({ ...l, hsn: styles.find((s) => skusOf(s).some((k) => k.id === l.skuId))!.hsn, description: l.skuId })),
    });
    const h = (text: string) => ({ at, by: "Edge", text });
    await shipmentRepo.createWithId(`shp-edge-${no}`, {
      number: `SHP-9000${no}0`, orderId: row.id, lines: sent.map(({ skuId, qty }) => ({ skuId, qty })), status: "delivered", attempts: [],
      history: [h("Shipment created"), h("Picked"), h("Packed"), h("Delivered")], invoiceId: invoice.id, carrier: "DTDC", trackingNo: `DTDC-${no}`, shippedAt: DAY,
    } as never);
  }
  return { id: row.id, number, customerId };
}

function founder() {
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  return renderHook(() => ({ order: useOrderAction(), ret: useReturnAction(), sell: useSell(), counter: useCounterReturn() }), { wrapper: AppProviders }).result.current;
}

async function cancel(o: Web, ...lines: number[]) {
  tick();
  expect(await founder().order(o.id, { kind: "cancel", cancels: lines.map((line) => ({ line, qty: 1 })) })).toMatchObject({ ok: true });
}

/** The whole return, from the customer's request to the inspection; the refund is the last step and comes back unrun. */
async function inspected(o: Web, line: number): Promise<{ id: string; refund: () => Promise<unknown> }> {
  const { ret } = founder();
  const run = async (op: ReturnOp) => {
    tick();
    const r = await ret(op);
    if (!r.ok) throw new Error(`${op.kind}: ${r.error}`);
    return r.id;
  };
  const skuId = SKUS[line]!;
  const id = await run({ kind: "request", orderId: o.id, lines: [{ skuId, qty: 1, reason: "other" }] });
  await run({ kind: "approve", id });
  await run({ kind: "in-transit", id });
  await run({ kind: "receive", id });
  await run({ kind: "inspect", id, results: [{ skuId, ready: 1, rework: 0, rejected: 0 }] });
  return { id, refund: () => run({ kind: "refund", id }) };
}
async function takeBack(o: Web, line: number): Promise<string> {
  const r = await inspected(o, line);
  await r.refund();
  return r.id;
}

const all = async <T,>(repo: { list: (q: typeof ALL) => Promise<{ items: T[] }> }) => (await repo.list(ALL)).items;
const given = async (o: Web, kind: "restore" | "reverse") => (await all(pointsRepo)).filter((e) => e.ref === o.number && e.kind === kind).map((e) => e.points);
/** Store credit of the order's cancels and returns, in the order it was given. */
const refunds = async (o: Web) => {
  const own = (await all(customerReturnRepo)).filter((r) => r.orderId === o.id).map((r) => r.id);
  return (await all(creditRepo)).filter((e) => e.kind === "issue" && (e.ref === o.number || own.includes(e.ref))).map((e) => e.amount);
};

/** Every id a journal or an exception of these orders can carry. */
async function idsOf(orders: Web[]) {
  const returns = (await all(customerReturnRepo)).filter((r) => orders.some((o) => o.id === r.orderId));
  const invoices = (await all(taxInvoiceRepo)).filter((i) => i.refId.startsWith("shp-edge-"));
  return new Set([PRIOR, ...orders.flatMap((o) => [o.id, o.number]), ...returns.flatMap((r) => (r.creditNoteId ? [r.creditNoteId] : [])), ...invoices.map((i) => i.id)]);
}
const booked = async (orders: Web[]) => {
  const ids = await idsOf(orders);
  return (await all(journalRepo)).flatMap((j) => (j.source !== "manual" && ids.has(j.source.id) ? [{ ...j, source: j.source }] : []));
};
type Booked = Awaited<ReturnType<typeof booked>>;
/** An account over these journals in paise, debits positive. */
const left = (js: Pick<Booked[number], "lines">[], account: string) => js.flatMap((j) => j.lines).reduce((s, l) => s + (l.account === account ? l.debit - l.credit : 0), 0);
/** What each credit note put to store credit, points and loyalty expense (credits positive, rupees), by return. */
const noteOf = async (js: Booked, retId: string) => {
  const cn = (await customerReturnRepo.get(retId))!.creditNoteId;
  const mine = js.filter((j) => j.source.type === "credit-note" && j.source.id === cn);
  expect(mine).toHaveLength(1);
  return ["2400", "2410", "6000"].map((a) => (0 - left(mine, a)) / 100);
};
const cancelPoints = (js: Pick<Booked[number], "source" | "lines">[]) => js.filter((j) => j.source.type === "points" && j.source.key.includes(":restore:")).map((j) => j.lines.map((l) => [l.account, l.debit / 100, l.credit / 100]));

/** Posts, checks that every key is there once, that a second run adds nothing, and that 2410 is what the customers hold. */
async function post(orders: Web[]): Promise<Booked> {
  tick();
  expect((await postNewEvents(finance())).refusal).toBeUndefined();
  const js = await booked(orders);
  expect(new Set(js.map((j) => j.source.key)).size).toBe(js.length);
  tick();
  await postNewEvents(finance());
  expect(await booked(orders)).toEqual(js);
  const points = await all(pointsRepo);
  const held = [...new Set(orders.map((o) => o.customerId))].reduce((s, c) => s + balance(points, c, DAY), 0);
  expect(0 - left(js, "2410")).toBe(held * 100);
  return js;
}
const pointExceptions = (d: PostingData, number: string) => pendingPostings(d).exceptions.filter((e) => e.sourceType === "points" && e.sourceId.startsWith(number)).map((e) => e.reason);
const pointDrafts = (d: PostingData, number: string) => pendingPostings(d).drafts.filter((x) => x.source.type === "points" && x.source.id === number && x.source.key.includes(":restore:"));

describe("a fully cancelled order leaves nothing in 2300 (AC 1, 2, 8, 9)", () => {
  const THIRDS: Line[] = [[333.33, "open"], [333.33, "open"], [333.34, "open"]];
  // Money 899 + 101 points: 299.66 / 599.33 / 899.00 and 34 / 67 / 101 so far. Points only: 333 / 667 / 1000.
  it.each([
    { name: "money and points, one step", points: 101, steps: [[0, 1, 2]], money: [899], back: [101] },
    { name: "money and points, two steps", points: 101, steps: [[0, 1], [2]], money: [599.33, 299.67], back: [67, 34] },
    { name: "money and points, three steps", points: 101, steps: [[0], [1], [2]], money: [299.66, 299.67, 299.67], back: [34, 33, 34] },
    { name: "points only, three steps", points: 1000, steps: [[0], [1], [2]], money: [], back: [333, 334, 333] },
    { name: "money only, three steps", points: 0, steps: [[0], [1], [2]], money: [333.33, 333.33, 333.34], back: [] },
  ])("$name", async ({ points, steps, money, back }) => {
    const o = await web(1, await customer("cus-edge-01"), THIRDS, points, 90);
    for (const s of steps) await cancel(o, ...s);
    expect(await refunds(o)).toEqual(money);
    expect(await given(o, "restore")).toEqual(back);
    expect((await given(o, "reverse")).reduce((s, n) => s + n, 0)).toBe(90);
    const js = await post([o]);
    expect(cancelPoints(js).sort()).toEqual(back.map((n) => [["2300", n, 0], ["2410", 0, n]]).sort());
    expect(left(js, "2300")).toBe(0);
    expect(left(js, "2410")).toBe(-100_000);
  });

  it("posting between the steps keeps the first journal and adds only the new one", async () => {
    const o = await web(1, await customer("cus-edge-01"), [[500, "open"], [500, "open"]], 100);
    await cancel(o, 0);
    const half = await post([o]);
    expect(left(half, "2300")).toBe(-50_000);
    await cancel(o, 1);
    const js = await post([o]);
    expect(js.filter((j) => half.some((h) => h.source.key === j.source.key))).toEqual(half);
    expect(js).toHaveLength(half.length + 2);
    expect(left(js, "2300")).toBe(0);
  });
});

describe("cancels and returns of one order on one day (AC 3, 4, 6)", () => {
  // 899 + 101 points on 333.33 (sent), 333.33 (open), 333.34 (sent); 90 points earned. Money of the returns by the old formula:
  // 899 x 333.33/1000 = 299.66 and, after both, 899 x 666.67/1000 = 599.34; the cancel is 299.66. It never depends on the order of the steps.
  const LINES: Line[] = [[333.33, "sent"], [333.33, "open"], [333.34, "sent"]];
  it.each([
    { name: "cancel, return, return", steps: ["c", 0, 2], money: [299.66, 299.66, 299.68], back: [34, 33, 34], n0: [299.66, 33, 0.67], n2: [299.68, 34, -0.34] },
    { name: "return, cancel, return", steps: [0, "c", 2], money: [299.66, 299.66, 299.68], back: [34, 33, 34], n0: [299.66, 34, -0.33], n2: [299.68, 34, -0.34] },
    { name: "return, return, cancel", steps: [0, 2, "c"], money: [299.66, 299.68, 299.66], back: [34, 33, 34], n0: [299.66, 34, -0.33], n2: [299.68, 33, 0.66] },
  ])("$name: all points once, the same money, each note its own", async ({ steps, money, back, n0, n2 }) => {
    const o = await web(1, await customer("cus-edge-01"), LINES, 101, 90);
    const rets = new Map<number, string>();
    for (const s of steps) {
      if (typeof s === "number") rets.set(s, await takeBack(o, s));
      else await cancel(o, 1);
    }
    expect(await refunds(o)).toEqual(money);
    expect(await given(o, "restore")).toEqual(back);
    expect(await given(o, "reverse")).toEqual([30, 30, 30]);
    const js = await post([o]);
    expect(await noteOf(js, rets.get(0)!)).toEqual(n0);
    expect(await noteOf(js, rets.get(2)!)).toEqual(n2);
    const c = back[steps.indexOf("c")]!;
    expect(cancelPoints(js)).toEqual([[["2300", c, 0], ["2410", 0, c]]]);
  });

  it("three equal returns on one day take 25 points each", async () => {
    // 750 = 675 + 75 points: 225 and 25 each.
    const o = await web(1, await customer("cus-edge-01"), [[250, "sent"], [250, "sent"], [250, "sent"]], 75);
    const rets = [await takeBack(o, 2), await takeBack(o, 0), await takeBack(o, 1)];
    const js = await post([o]);
    for (const r of rets) expect(await noteOf(js, r)).toEqual([225, 25, 0]);
    expect(cancelPoints(js)).toEqual([]);
  });

  it("points only: cancel 666.67, then return 333.33, with no store credit to go by", async () => {
    const o = await web(1, await customer("cus-edge-01"), [[333.33, "sent"], [666.67, "open"]], 1000);
    await cancel(o, 1);
    const r = await takeBack(o, 0);
    expect(await refunds(o)).toEqual([]);
    expect(await given(o, "restore")).toEqual([667, 333]);
    const js = await post([o]);
    expect(await noteOf(js, r)).toEqual([0, 333, 0.33]);
    expect(cancelPoints(js)).toEqual([[["2300", 667, 0], ["2410", 0, 667]]]);
  });

  it("money only: no points, no 6000 line", async () => {
    const o = await web(1, await customer("cus-edge-01"), [[333.33, "sent"], [666.67, "open"]], 0);
    await cancel(o, 1);
    const r = await takeBack(o, 0);
    expect(await refunds(o)).toEqual([666.67, 333.33]);
    expect(await given(o, "restore")).toEqual([]);
    const js = await post([o]);
    expect(await noteOf(js, r)).toEqual([333.33, 0, 0]);
  });

  it("another order of the same customer and one of another customer do not mix", async () => {
    const a = await customer("cus-edge-01");
    const o1 = await web(1, a, [[500, "sent"], [500, "open"]], 100); // 50 points for each half
    const o2 = await web(2, a, [[500, "sent"], [500, "open"]], 300); // 150
    const o3 = await web(3, await customer("cus-edge-02"), [[500, "sent"], [500, "open"]], 100);
    const waiting = [await inspected(o1, 0), await inspected(o2, 0), await inspected(o3, 0)];
    await cancel(o2, 1);
    await waiting[0]!.refund();
    await cancel(o3, 1);
    await waiting[2]!.refund();
    await waiting[1]!.refund();
    await cancel(o1, 1);
    const js = await post([o1, o2, o3]);
    expect(await noteOf(js, waiting[0]!.id)).toEqual([450, 50, 0]);
    expect(await noteOf(js, waiting[1]!.id)).toEqual([350, 150, 0]);
    expect(await noteOf(js, waiting[2]!.id)).toEqual([450, 50, 0]);
    expect(cancelPoints(js).map((l) => l[0]![1]).sort()).toEqual([150, 50, 50]);
  });
});

it("till: three partial returns of one sale on one day all post, and 2300 is not touched (AC 5)", async () => {
  // 3 pieces at the member price 2,299 = 6,897: card 6,797 and 100 points. Money 2265.67 / 4531.33 / 6797.00 and points 33 / 67 / 100 so far.
  const store = "loc-store-bandra";
  const moves = await all(ledgerRepo);
  const tee = skusOf(styles.find((s) => s.code === "pace-tee")!).find((k) => onHand(moves, { skuId: k.id, locationId: store, state: "ready", ownerId: "co-in" }) >= 3)!;
  const buyer = (await customerRepo.get("cus-001"))!;
  await pointsRepo.create({ at: "2026-11-11", customerId: buyer.id, kind: "earn", points: 1000, ref: PRIOR });
  await sessionRepo.create({ storeId: store, openedAt: new Date().toISOString(), openedBy: "x", float: 2000, status: "open" });
  const sale = await founder().sell({ storeId: store, lines: [{ skuId: tee.id, qty: 3 }], tenders: [{ method: "card", amount: 6797 }, { method: "points", amount: 100 }], customer: buyer });
  if (!sale.ok) throw new Error(sale.error);
  const rets: string[] = [];
  for (let i = 0; i < 3; i++) {
    tick();
    const r = await founder().counter({ saleId: sale.sale.id, lines: [{ skuId: tee.id, reason: "defect", ready: 1, rework: 0, rejected: 0 }] });
    if (!r.ok) throw new Error(r.error);
    rets.push(r.ret.id);
  }
  await postNewEvents(finance());
  await postNewEvents(finance());
  const js = (await all(journalRepo)).flatMap((j) => (j.source !== "manual" ? [{ ...j, source: j.source }] : []));
  expect(await Promise.all(rets.map((r) => noteOf(js, r)))).toEqual([[2265.67, 33, 0.33], [2265.66, 34, -0.66], [2265.67, 33, 0.33]]);
  expect(js.filter((j) => j.source.type === "points" && j.source.key.startsWith(`points:${sale.sale.number}:restore`))).toEqual([]);
  expect(pointExceptions(await loadPostingData(), sale.sale.number)).toEqual([]);
});

describe("saves that stopped half-way (AC 7)", () => {
  /** The next credit note cannot be saved: the action stops after the store credit and the points. */
  const stopAtNote = async (run: () => Promise<unknown>) => {
    const real = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.endsWith(":credit-notes")) throw new DOMException("full", "QuotaExceededError");
      real.call(this, k, v);
    });
    await expect(run()).rejects.toThrow();
    spy.mockRestore();
  };

  it("a refund that stops before its note is an exception; the cancels before and after it still post", async () => {
    const o = await web(1, await customer("cus-edge-01"), [[250, "open"], [500, "sent"], [250, "open"]], 100);
    await cancel(o, 0);
    const r = await inspected(o, 1);
    await stopAtNote(r.refund);
    await cancel(o, 2);
    expect(await given(o, "restore")).toEqual([25, 50, 25]);
    const d = await loadPostingData();
    expect(pointExceptions(d, o.number)).toEqual([MISSING]);
    expect(pointDrafts(d, o.number).map((x) => x.lines[0]!.debit)).toEqual([2500, 2500]);
  });

  it("a note whose return does not name it is refused, and its points are not taken for a cancel", async () => {
    const o = await web(1, await customer("cus-edge-01"), [[500, "sent"], [500, "open"]], 100);
    await cancel(o, 1);
    const id = await takeBack(o, 0);
    const cn = (await customerReturnRepo.get(id))!.creditNoteId!;
    await customerReturnRepo.update(id, { creditNoteId: undefined });
    const d = await loadPostingData();
    expect(pendingPostings(d).exceptions.filter((e) => e.sourceId === cn).map((e) => e.reason)).toEqual([expect.stringContaining("does not balance")]);
    expect(pointExceptions(d, o.number)).toEqual([MISSING]);
    expect(pointDrafts(d, o.number)).toHaveLength(1);
  });
});

describe("rows and journals from before this story (AC 7, 8)", () => {
  it("the payment and store credit posted under the old key stay; only the cancel's points are offered", async () => {
    const o = await web(1, await customer("cus-edge-01"), [[500, "open"], [500, "open"]], 100);
    await cancel(o, 0, 1);
    const d = await loadPostingData();
    const mine = pendingPostings(d).drafts.filter((x) => [o.id, o.number].includes(x.source.id) && !x.source.key.includes(":restore:"));
    const old = mine.map((x, i) => ({ ...x, source: x.source.type === "credit-issue" ? { ...x.source, key: `credit-issue:${o.number}` } : x.source, number: `JE-${i}`, periodId: "p", by: "u", at: `${DAY}T20:00:00.000Z` }));
    expect(old.map((j) => j.source.type).sort()).toEqual(["credit-issue", "web-payment"]);
    const after = pendingPostings({ ...d, journals: old as never });
    const offered = after.drafts.filter((x) => [o.id, o.number].includes(x.source.id));
    expect(offered.map((x) => x.source.key)).toEqual([expect.stringMatching(new RegExp(`^points:${o.number}:restore:.+`))]);
    expect(left([...old, ...offered], "2300")).toBe(0);
  });

  it("an old return that gave too few points stays refused and does not take the cancel's points", async () => {
    // Before: the cancel of 500 gave 50 points, the return of 500 gave none. The note is Rs 50 short.
    const o = await web(1, await customer("cus-edge-01"), [[500, "sent"], [500, "open"]], 100);
    await cancel(o, 1);
    const id = await takeBack(o, 0);
    const d = await loadPostingData();
    const last = d.pointEntries.filter((e) => e.ref === o.number && e.kind === "restore").at(-1)!;
    const before = { ...d, pointEntries: d.pointEntries.filter((e) => e !== last) };
    const cn = d.returns.find((r) => r.id === id)!.creditNoteId;
    expect(pendingPostings(before).exceptions.filter((e) => e.sourceId === cn).map((e) => e.reason)).toEqual([expect.stringContaining("does not balance")]);
    expect(pointDrafts(before, o.number).map((x) => x.lines[0]!.debit)).toEqual([5000]);
  });
});

describe("a closed or locked month (AC 8)", () => {
  const cancelled = async () => {
    const o = await web(1, await customer("cus-edge-01"), [[1000, "open"]], 1000);
    await cancel(o, 0);
    return o;
  };

  it("closed: an exception that names the month, and nothing is posted", async () => {
    const o = await cancelled();
    const month = (await all(periodRepo)).find((p) => p.companyId === "co-in" && p.start <= DAY && DAY <= p.end)!;
    await periodRepo.update(month.id, { status: "closed" });
    expect(pointExceptions(await loadPostingData(), o.number)).toEqual([expect.stringContaining("closed")]);
    await postNewEvents(finance());
    expect(cancelPoints(await booked([o]))).toEqual([]);
  });

  it("the selling lock stops it on its last day; a stock lock or an earlier day does not; unlocked, it posts once", async () => {
    const o = await cancelled();
    const lock = await lockRepo.create({ companyId: "co-in", module: "selling", through: DAY, history: [] } as never);
    const d = await loadPostingData();
    expect(pointExceptions(d, o.number)).toEqual([`Selling is locked to ${DAY} for ${d.books.find((b) => b.companyId === "co-in")!.name}; nothing can be posted on ${DAY}.`]);
    expect(pointDrafts(d, o.number)).toEqual([]);
    expect(pointDrafts({ ...d, locks: [{ ...lock, module: "stock" }] }, o.number)).toHaveLength(1);
    await lockRepo.update(lock.id, { through: "2026-12-10" });
    expect(left(await post([o]), "2300")).toBe(0);
  });
});

it("a refund retried after the credit note is refused and gives nothing twice", async () => {
  const o = await web(1, await customer("cus-edge-01"), [[500, "sent"], [500, "open"]], 100);
  const id = await takeBack(o, 0);
  tick();
  expect(await founder().ret({ kind: "refund", id })).toMatchObject({ ok: false });
  expect(await given(o, "restore")).toEqual([50]);
  expect((await all(creditNoteRepo)).filter((n) => n.originalInvoiceDate === DAY)).toHaveLength(1);
});
