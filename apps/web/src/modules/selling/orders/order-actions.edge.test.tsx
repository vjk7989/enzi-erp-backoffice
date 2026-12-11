// S3.2.4 edge cases: useCreateOrder and useOrderAction, driven directly (no form), against the seeded local stores.
import { ValidationError } from "@enzi/domain";
import { orderStatus, type Order } from "@enzi/domain/sales/order";
import { balance } from "@enzi/domain/sales/loyalty";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { onHand, sellable, stateChange, transferIn, transferOut, type Movement } from "@enzi/domain/stock/ledger";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import customerSeed from "@/src/data/seed/selling/customers.json";
import creditSeed from "@/src/data/seed/selling/credit-entries.json";
import pointsSeed from "@/src/data/seed/selling/loyalty-entries.json";
import seed from "@/src/data/seed/selling/orders.json";
import styleSeed from "@/src/data/seed/stock/styles.json";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { messageRepo } from "../messages/data";
import { orderRepo, useCreateOrder, useOrderAction, type NewOrder } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const ALL = { pageSize: 100_000 };
const FOUNDER = "usr-sujith";
const MEMBER = "cus-004"; // founding member, 84 points, ₹1,500 credit
const MEMBER_PHONE = "9800010004";
const GUEST_PHONE = "9800010029";
const PACE = styleSeed.find((s) => s.id === "sty-pace-tee")!;
const EMBER_M = "sku-pace-tee-ember-m";
const HEADBAND = "sku-headband-ember-m"; // ₹599, no member price: fits inside the member's ₹1,500 credit
const SHIP = { name: "Demo Buyer", line: "12 Demo Road", city: "Pune", stateCode: "MH", pin: "411001" };
const TODAY = () => new Date().toISOString().slice(0, 10);

const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
function hooks(userId = FOUNDER) {
  localStorage.setItem(SESSION_KEY, userId);
  const { result } = renderHook(() => ({ create: useCreateOrder(), act: useOrderAction() }), { wrapper });
  return { create: (i: NewOrder) => result.current.create(i), act: (...a: Parameters<ReturnType<typeof useOrderAction>>) => result.current.act(...a) };
}
const input = (over: Partial<NewOrder> = {}): NewOrder => ({ phone: MEMBER_PHONE, shipTo: { ...SHIP }, lines: [{ skuId: EMBER_M, qty: 1 }], method: "upi", points: 0, credit: 0, ...over });

const orders = async () => (await orderRepo.list(ALL)).items;
const ledger = async () => (await ledgerRepo.list(ALL)).items as Movement[];
const online = (m: Movement[], sku: string) => sellable(m, sku, "loc-bhiwandi", { channel: "online", ownerId: "co-in" });
const pointsOf = async (ref: string) => (await pointsRepo.list(ALL)).items.filter((e) => e.ref === ref);
const creditOf = async (ref: string) => (await creditRepo.list(ALL)).items.filter((e) => e.ref === ref);
async function snapshot() {
  return {
    orders: (await orders()).length,
    customers: (await customerRepo.list(ALL)).total,
    points: (await pointsRepo.list(ALL)).total,
    credit: (await creditRepo.list(ALL)).total,
    messages: (await messageRepo.list(ALL)).total,
    ledger: (await ledger()).length,
  };
}
async function created(res: { ok: boolean; id?: string; error?: string }) {
  if (!res.ok) throw new Error(`expected ok, got ${res.error}`);
  return (await orderRepo.get(res.id!))!;
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("useCreateOrder: numbers", () => {
  it("two orders created at once get consecutive numbers and both are stored", async () => {
    const { create } = hooks();
    const [a, b] = await Promise.all([create(input()), create(input({ phone: "9811100001" }))]);
    const nums = [(await created(a)).number, (await created(b)).number].sort();
    expect(nums).toEqual(["ENZ-100270", "ENZ-100271"]); // S3.3.4: the shipped seed ends at ENZ-100269
    expect((await created(a)).payment.gatewayRef).toBe(`DEMO-PAY-${(await created(a)).number.slice(4)}`);
  });

  it("after a gap the next number is the highest plus one, not the gap", async () => {
    await orderRepo.createWithId("ord-high", { ...(seed[0] as unknown as Omit<Order, "id" | "createdAt" | "updatedAt">), number: "ENZ-100300" });
    const { create } = hooks();
    expect((await created(await create(input()))).number).toBe("ENZ-100301");
  });

  it("after the highest order is deleted, the number follows the highest that remains", async () => {
    await orderRepo.remove("ord-seed-40"); // ENZ-100269, the highest since S3.3.4
    const { create } = hooks();
    expect((await created(await create(input()))).number).toBe("ENZ-100269");
  });
});

describe("useCreateOrder: customer and price", () => {
  it.each(["+91 98111-22233", "098111 22233", "9811122233", "(98111) 22233"])("phone %s maps to the guest cus-9811122233, created once", async (phone) => {
    const { create } = hooks();
    const o1 = await created(await create(input({ phone: "9811122233" })));
    const o2 = await created(await create(input({ phone })));
    expect(o1.customerId).toBe("cus-9811122233");
    expect(o2.customerId).toBe("cus-9811122233");
    const guests = (await customerRepo.list(ALL)).items.filter((c) => c.phone === "+919811122233");
    expect(guests).toHaveLength(1);
    expect(guests[0]).toMatchObject({ id: "cus-9811122233", addresses: [] });
    expect(guests[0].member).toBeUndefined();
    expect(o2.shipTo.phone).toBe("+919811122233");
  });

  it("refuses a phone that is not a 10-digit Indian number and writes nothing", async () => {
    const before = await snapshot();
    const { create } = hooks();
    for (const phone of ["", "12345", "+1 415 555 0100", "98111222333"]) {
      const res = await create(input({ phone }));
      expect(res.ok).toBe(false);
    }
    expect(await snapshot()).toEqual(before);
  });

  it("a member pays the member price, a guest the MRP", async () => {
    const { create } = hooks();
    expect((await created(await create(input()))).lines[0].unitPrice).toBe(PACE.memberPrice);
    expect((await created(await create(input({ phone: GUEST_PHONE })))).lines[0].unitPrice).toBe(PACE.mrp);
  });

  it("a style with no member price charges a member the MRP", async () => {
    const { create } = hooks();
    const o = await created(await create(input({ lines: [{ skuId: "sku-base-layer-navy-m", qty: 1 }] })));
    expect(o.lines[0].unitPrice).toBe(2799);
  });

  it("a SKU that is not in the catalogue is refused", async () => {
    const before = await snapshot();
    const res = await hooks().create(input({ lines: [{ skuId: "sku-nope", qty: 1 }] }));
    expect(res).toEqual({ ok: false, error: "Choose a style, colour and size for every line." });
    expect(await snapshot()).toEqual(before);
  });
});

describe("useCreateOrder: points and store credit", () => {
  it("refuses points for an existing guest and for a new phone", async () => {
    const before = await snapshot();
    const { create } = hooks();
    expect(await create(input({ phone: GUEST_PHONE, points: 5 }))).toEqual({ ok: false, error: "Only members can use points." });
    expect(await create(input({ phone: "9811133344", points: 1 }))).toEqual({ ok: false, error: "Only members can use points." });
    expect(await snapshot()).toEqual(before);
  });

  it("points: exactly the balance is taken, one more is refused", async () => {
    const have = balance(pointsSeed as never, MEMBER, TODAY());
    expect(have).toBeGreaterThan(0);
    const { create } = hooks();
    const before = await snapshot();
    expect((await create(input({ points: have + 1 }))).ok).toBe(false);
    expect(await snapshot()).toEqual(before);
    const o = await created(await create(input({ points: have })));
    expect(o.payment.points).toBe(have);
    expect(balance((await pointsRepo.list(ALL)).items, MEMBER, TODAY())).toBe(Math.floor(o.payment.amount / 100) * 2);
  });

  it("fractional or negative points are refused", async () => {
    const before = await snapshot();
    const { create } = hooks();
    expect((await create(input({ points: 2.5 }))).ok).toBe(false);
    expect((await create(input({ points: -1 }))).ok).toBe(false);
    expect((await create(input({ points: Number.NaN }))).ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("credit: exactly the balance is taken, a paisa more is refused", async () => {
    const have = creditBalance(creditSeed as never, MEMBER);
    const { create } = hooks();
    const before = await snapshot();
    const lines = [{ skuId: EMBER_M, qty: 1 }];
    expect((await create(input({ credit: have + 0.01, lines }))).ok).toBe(false);
    expect(await snapshot()).toEqual(before);
    const o = await created(await create(input({ credit: have, lines })));
    expect(o.payment.storeCredit).toBe(have);
    expect(creditBalance((await creditRepo.list(ALL)).items, MEMBER)).toBe(0);
  });

  it("credit with more than two decimals or below zero is refused", async () => {
    const before = await snapshot();
    const { create } = hooks();
    expect((await create(input({ credit: 0.005 }))).ok).toBe(false);
    expect((await create(input({ credit: -10 }))).ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("points + credit above the total is refused", async () => {
    const res = await hooks().create(input({ points: 10, credit: PACE.memberPrice! - 9 }));
    expect(res).toEqual({ ok: false, error: "Points and store credit cannot be more than the order total." });
  });

  it("a total fully covered by credit + points records amount 0, keeps the method, and earns nothing", async () => {
    const { create } = hooks();
    const o = await created(await create(input({ lines: [{ skuId: HEADBAND, qty: 1 }], points: 50, credit: 549, method: "wallet" })));
    expect(o.payment).toMatchObject({ amount: 0, method: "wallet", points: 50, storeCredit: 549 });
    const kinds = (await pointsOf(o.number)).map((e) => e.kind);
    expect(kinds).toEqual(["redeem"]);
  });

  it("an unknown payment method is refused even when nothing is left to pay", async () => {
    const before = await snapshot();
    const res = await hooks().create(input({ lines: [{ skuId: HEADBAND, qty: 1 }], credit: 599, method: "cash" as never }));
    expect(res.ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("points are earned on the amount paid for a member (founding: double), never for a guest", async () => {
    const { create } = hooks();
    const m = await created(await create(input({ credit: 199, lines: [{ skuId: EMBER_M, qty: 2 }] })));
    expect(m.payment.amount).toBe(PACE.memberPrice! * 2 - 199);
    expect((await pointsOf(m.number)).find((e) => e.kind === "earn")).toMatchObject({ points: Math.floor(m.payment.amount / 100) * 2, customerId: MEMBER });
    const g = await created(await create(input({ phone: GUEST_PHONE })));
    expect(await pointsOf(g.number)).toEqual([]);
  });
});

describe("useCreateOrder: lines and ship-to", () => {
  it.each([0, -1, 1.5, 0.5])("a line quantity of %s is refused and nothing is written", async (qty) => {
    const before = await snapshot();
    const res = await hooks().create(input({ lines: [{ skuId: EMBER_M, qty }] }));
    expect(res.ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("a line quantity that is not a number is refused (not thrown) and nothing is written", async () => {
    const before = await snapshot();
    const res = await hooks()
      .create(input({ lines: [{ skuId: EMBER_M, qty: Number.NaN }] }))
      .catch((e: unknown) => ({ thrown: String(e) }));
    expect(res).toMatchObject({ ok: false });
    expect(await snapshot()).toEqual(before);
  });

  it("no lines is refused", async () => {
    expect(await hooks().create(input({ lines: [] }))).toEqual({ ok: false, error: "Add at least one line." });
  });

  it.each([
    ["blank name", { name: "  " }],
    ["5-digit PIN", { pin: "41100" }],
    ["7-digit PIN", { pin: "4110011" }],
    ["letters in PIN", { pin: "41100a" }],
    ["lower-case state", { stateCode: "mh" }],
    ["no state", { stateCode: "" }],
  ])("ship-to with %s is refused", async (_, patch) => {
    const before = await snapshot();
    const res = await hooks().create(input({ shipTo: { ...SHIP, ...patch } }));
    expect(res.ok).toBe(false);
    expect(await snapshot()).toEqual(before);
  });

  it("exactly the sellable count is all reserved; the next piece waits; the count is then zero", async () => {
    const n = online(await ledger(), EMBER_M);
    expect(n).toBeGreaterThan(0);
    const { create } = hooks();
    const a = await created(await create(input({ lines: [{ skuId: EMBER_M, qty: n }] })));
    expect(a.lines[0].reservedQty).toBe(n);
    expect(orderStatus(a)).toBe("reserved");
    expect(online(await ledger(), EMBER_M)).toBe(0);
    const b = await created(await create(input({ phone: GUEST_PHONE })));
    expect(b.lines[0].reservedQty).toBe(0);
    expect(orderStatus(b)).toBe("waiting");
  });

  it("one more than the sellable count reserves the count and the extra piece waits", async () => {
    const n = online(await ledger(), EMBER_M);
    const o = await created(await hooks().create(input({ lines: [{ skuId: EMBER_M, qty: n + 1 }] })));
    expect(o.lines[0]).toMatchObject({ qty: n + 1, reservedQty: n });
    expect(orderStatus(o)).toBe("waiting");
  });

  it("two lines of the same SKU share the sellable count, never more", async () => {
    const n = online(await ledger(), EMBER_M);
    const o = await created(await hooks().create(input({ lines: [{ skuId: EMBER_M, qty: n }, { skuId: EMBER_M, qty: 1 }] })));
    expect(o.lines.map((l) => l.reservedQty)).toEqual([n, 0]);
    expect(onHand(await ledger(), { skuId: EMBER_M, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in" })).toBeGreaterThanOrEqual(0);
  });

  it("two orders at once for the last sellable piece: one reserves, the other waits", async () => {
    const n = online(await ledger(), EMBER_M);
    const { create } = hooks();
    await created(await create(input({ lines: [{ skuId: EMBER_M, qty: n - 1 }] })));
    const [a, b] = await Promise.all([create(input()), create(input({ phone: GUEST_PHONE }))]);
    const reserved = [(await created(a)).lines[0].reservedQty, (await created(b)).lines[0].reservedQty].sort();
    expect(reserved).toEqual([0, 1]);
    expect(online(await ledger(), EMBER_M)).toBe(0);
  });

  it("does not change the input it was given", async () => {
    const given = input({ phone: "9811144455", credit: 0 });
    const copy = structuredClone(given);
    Object.freeze(given.shipTo);
    given.lines.forEach((l) => Object.freeze(l));
    await created(await hooks().create(given));
    expect(given).toEqual(copy);
  });
});

describe("useCreateOrder: ledger refusal and write order", () => {
  it("stock taken by someone else between read and write: nothing at all is written", async () => {
    const real = ledgerRepo.list.bind(ledgerRepo);
    const before = await snapshot();
    const n = online((await real(ALL)).items as Movement[], EMBER_M);
    // The hook reads a stale ledger that still shows 50 more pieces; the real append checks the store and refuses.
    vi.spyOn(ledgerRepo, "list").mockImplementationOnce(async (q) => {
      const page = await real(q);
      const ghost = { id: "ghost", createdAt: "", updatedAt: "", at: "2026-01-01T00:00:00.000Z", skuId: EMBER_M, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty: 50, kind: "opening", by: "t", refId: "t" } as Movement;
      return { ...page, items: [...page.items, ghost] };
    });
    const res = await hooks().create(input({ phone: "9811155566", lines: [{ skuId: EMBER_M, qty: n + 10 }] }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Not enough stock/);
    expect(await snapshot()).toEqual(before);
    expect((await customerRepo.list(ALL)).items.some((c) => c.id === "cus-9811155566")).toBe(false);
  });

  it("a ledger refusal for a member with points and credit writes no entries and no message", async () => {
    vi.spyOn(ledgerRepo, "append").mockRejectedValue(new ValidationError({ _: ["Not enough stock to set aside."] }));
    const before = await snapshot();
    const res = await hooks().create(input({ points: 5, credit: 100 }));
    expect(res).toEqual({ ok: false, error: "Not enough stock to set aside." });
    expect(await snapshot()).toEqual(before);
  });

  it("a ledger error without reasons still gives one sentence", async () => {
    vi.spyOn(ledgerRepo, "append").mockRejectedValue(new Error("boom"));
    expect(await hooks().create(input())).toEqual({ ok: false, error: "The stock could not be moved." });
  });

  it("an order for an out-of-stock SKU writes no movement but still records the order, waiting", async () => {
    const spy = vi.spyOn(ledgerRepo, "append");
    const o = await created(await hooks().create(input({ lines: [{ skuId: "sku-pace-tee-ember-xxl", qty: 1 }] })));
    expect(spy).not.toHaveBeenCalled();
    expect(orderStatus(o)).toBe("waiting");
  });

  it("the ledger is written before the guest, the order, the entries and the message", async () => {
    const calls: string[] = [];
    const tap = <T extends object>(obj: T, key: keyof T, label: string) => {
      const orig = (obj[key] as unknown as (...a: unknown[]) => unknown).bind(obj);
      vi.spyOn(obj, key as never).mockImplementation(((...a: unknown[]) => (calls.push(label), orig(...a))) as never);
    };
    tap(ledgerRepo, "append", "ledger");
    tap(customerRepo, "createWithId", "customer");
    tap(orderRepo, "createWithId", "order");
    tap(pointsRepo, "create", "points");
    tap(creditRepo, "create", "credit");
    tap(messageRepo, "create", "message");
    const newGuest = await hooks().create(input({ phone: "9811166677" }));
    expect(newGuest.ok).toBe(true);
    expect(calls).toEqual(["ledger", "customer", "order", "message"]);
    calls.length = 0;
    await created(await hooks().create(input({ points: 5, credit: 100 })));
    expect(calls).toEqual(["ledger", "order", "points", "points", "credit", "message"]);
  });

  it("the confirmation message points at the new order", async () => {
    const o = await created(await hooks().create(input()));
    const msgs = (await messageRepo.list(ALL)).items;
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ event: "order-confirmed", refType: "sales-order", refId: o.id, customerId: MEMBER });
  });
});

describe("useOrderAction: cancel", () => {
  async function order(lines: { qty: number; unitPrice: number }[], payment: Partial<Order["payment"]> = {}, id = "ord-edge") {
    const base = seed[0] as unknown as Omit<Order, "id" | "createdAt" | "updatedAt">;
    const total = lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
    return orderRepo.createWithId(id, {
      ...base,
      number: "ENZ-100900",
      customerId: MEMBER,
      lines: lines.map((l, i) => ({ skuId: i === 0 ? "sku-pace-tee-ember-xxl" : "sku-shift-hoodie-ember-xxl", qty: l.qty, unitPrice: l.unitPrice, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 })),
      payment: { method: "upi", gatewayRef: "DEMO-PAY-100900", paidAt: "2026-12-11T10:00:00.000Z", amount: total, storeCredit: 0, points: 0, ...payment },
    });
  }
  const issued = async () => (await creditOf("ENZ-100900")).filter((e) => e.kind === "issue").map((e) => e.amount);

  it("partial then full: refunds add up to the paid value exactly, and the order ends cancelled", async () => {
    await order([{ qty: 3, unitPrice: 2299 }]);
    const { act } = hooks();
    expect((await act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).ok).toBe(true);
    expect((await act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 2 }] })).ok).toBe(true);
    expect(await issued()).toEqual([2299, 4598]);
    expect(orderStatus((await orderRepo.get("ord-edge"))!)).toBe("cancelled");
    expect((await act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).ok).toBe(false);
    expect(await issued()).toEqual([2299, 4598]);
  });

  it("odd totals with points: each step rounds to paise, the sum equals total − points value", async () => {
    await order([{ qty: 3, unitPrice: 2299 }], { points: 7, amount: 6890 });
    const { act } = hooks();
    for (let i = 0; i < 3; i++) {
      const res = await act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] });
      expect(res.ok).toBe(true);
    }
    const parts = await issued();
    expect(parts).toEqual([2296.67, 2296.66, 2296.67]);
    parts.forEach((p) => expect(Math.round(p * 100) / 100).toBe(p));
    expect(Math.round(parts.reduce((s, p) => s + p, 0) * 100) / 100).toBe(6890);
  });

  it("an order paid partly with credit refunds the credit part too (money + credit), not the points", async () => {
    await order([{ qty: 2, unitPrice: 2299 }], { amount: 4098, storeCredit: 400, points: 100 });
    const res = await hooks().act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 2 }] });
    expect(res.ok).toBe(true);
    expect(await issued()).toEqual([4498]);
    if (res.ok) expect(res.note).toBe("₹4,498.00 refunded as store credit (client to confirm).");
  });

  it("restores spent points and reverses earned ones pro rata, and in full after the last cancel", async () => {
    await order([{ qty: 4, unitPrice: 1000 }], { points: 10, amount: 3990 });
    await pointsRepo.create({ at: TODAY(), customerId: MEMBER, kind: "redeem", points: 10, ref: "ENZ-100900" });
    await pointsRepo.create({ at: TODAY(), customerId: MEMBER, kind: "earn", points: 78, ref: "ENZ-100900" });
    const { act } = hooks();
    await act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] });
    const sum = async (k: string) => (await pointsOf("ENZ-100900")).filter((e) => e.kind === k).reduce((s, e) => s + e.points, 0);
    expect(await sum("restore")).toBe(3); // round(10 × 1/4)
    expect(await sum("reverse")).toBe(20); // round(78 × 1/4)
    await act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 3 }] });
    expect(await sum("restore")).toBe(10);
    expect(await sum("reverse")).toBe(78);
  });

  it("does not write a refund-issued message", async () => {
    await order([{ qty: 1, unitPrice: 999 }]);
    await hooks().act("ord-edge", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] });
    expect((await messageRepo.list(ALL)).items.filter((m) => m.event === "refund-issued")).toEqual([]);
  });

  it.each([
    ["zero pieces", [{ line: 0, qty: 0 }]],
    ["half a piece", [{ line: 0, qty: 0.5 }]],
    ["more than ordered", [{ line: 0, qty: 3 }]],
    ["a line that is not there", [{ line: 5, qty: 1 }]],
    ["nothing", []],
  ])("cancelling %s is refused and writes nothing", async (_, cancels) => {
    await order([{ qty: 2, unitPrice: 2299 }]);
    const before = await snapshot();
    const res = await hooks().act("ord-edge", { kind: "cancel", cancels });
    expect(res.ok).toBe(false);
    expect(await snapshot()).toEqual(before);
    expect((await orderRepo.get("ord-edge"))!.lines[0].cancelledQty).toBe(0);
  });

  it("an unknown order id is refused", async () => {
    expect(await hooks().act("ord-nope", { kind: "reserve" })).toEqual({ ok: false, error: "We could not find this order." });
    expect(await hooks().act("", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] })).toEqual({ ok: false, error: "We could not find this order." });
  });

  it("cancelling reserved pieces puts them back to ready for this order only", async () => {
    const o = await created(await hooks().create(input({ lines: [{ skuId: EMBER_M, qty: 2 }] })));
    const n = online(await ledger(), EMBER_M);
    await hooks().act(o.id, { kind: "cancel", cancels: [{ line: 0, qty: 2 }] });
    expect(online(await ledger(), EMBER_M)).toBe(n + 2);
    expect(onHand((await ledger()).filter((m) => m.refId === o.id), { state: "reserved" })).toBe(0);
  });
});

describe("useOrderAction: change size and reserve", () => {
  it("to a sold-out size is refused and nothing moves", async () => {
    const o = await created(await hooks().create(input()));
    const before = await snapshot();
    const res = await hooks().act(o.id, { kind: "change-size", line: 0, skuId: "sku-pace-tee-ember-xxl" });
    expect(res.ok).toBe(false);
    expect(await snapshot()).toEqual(before);
    expect((await orderRepo.get(o.id))!.lines[0].skuId).toBe(EMBER_M);
  });

  it("to the same size is refused", async () => {
    const o = await created(await hooks().create(input()));
    expect(await hooks().act(o.id, { kind: "change-size", line: 0, skuId: EMBER_M })).toEqual({ ok: false, error: "Choose a different size." });
  });

  it("to a SKU that does not exist is refused", async () => {
    const o = await created(await hooks().create(input()));
    expect((await hooks().act(o.id, { kind: "change-size", line: 0, skuId: "sku-nope" })).ok).toBe(false);
  });

  it("a waiting line changed to an in-stock size becomes fully reserved", async () => {
    const o = await created(await hooks().create(input({ lines: [{ skuId: "sku-pace-tee-ember-xxl", qty: 1 }] })));
    const res = await hooks().act(o.id, { kind: "change-size", line: 0, skuId: "sku-pace-tee-ember-l" });
    expect(res.ok).toBe(true);
    const after = (await orderRepo.get(o.id))!;
    expect(after.lines[0]).toMatchObject({ skuId: "sku-pace-tee-ember-l", reservedQty: 1 });
    expect(orderStatus(after)).toBe("reserved");
  });

  it("reserve with nothing to set aside says so and writes nothing", async () => {
    const before = await snapshot();
    expect(await hooks().act("ord-seed-10", { kind: "reserve" })).toEqual({ ok: false, error: "There is no stock to set aside yet." });
    expect(await hooks().act("ord-seed-01", { kind: "reserve" })).toEqual({ ok: false, error: "There is no stock to set aside yet." });
    expect(await snapshot()).toEqual(before);
  });

  it("reserve after a transfer brings stock sets aside only the waiting pieces", async () => {
    const n = online(await ledger(), EMBER_M);
    const o = await created(await hooks().create(input({ lines: [{ skuId: EMBER_M, qty: n + 2 }] })));
    expect(o.lines[0].reservedQty).toBe(n);
    const at = new Date().toISOString();
    const c = { skuId: EMBER_M, ownerId: "co-in", at, by: "test", refId: "tr-edge" };
    await ledgerRepo.append([
      transferOut({ ...c, locationId: "loc-store-bandra", qty: 3 }),
      transferIn({ ...c, locationId: "loc-bhiwandi", qty: 3 }),
      ...stateChange({ ...c, locationId: "loc-bhiwandi", from: "on-the-way", to: "ready", qty: 3 }),
    ]);
    const res = await hooks("usr-rajesh").act(o.id, { kind: "reserve" });
    expect(res.ok).toBe(true);
    const after = (await orderRepo.get(o.id))!;
    expect(after.lines[0].reservedQty).toBe(n + 2);
    expect(orderStatus(after)).toBe("reserved");
    expect(online(await ledger(), EMBER_M)).toBe(1);
  });
});

describe("seeds stay untouched", () => {
  it("creating, cancelling and changing do not mutate the imported seed JSON", async () => {
    const copies = [seed, customerSeed, creditSeed, pointsSeed, styleSeed].map((s) => structuredClone(s));
    const { create, act } = hooks();
    const o = await created(await create(input({ points: 5, credit: 100 })));
    await act("ord-seed-01", { kind: "cancel", cancels: [{ line: 0, qty: 1 }] });
    await act(o.id, { kind: "change-size", line: 0, skuId: "sku-pace-tee-ember-l" });
    expect([seed, customerSeed, creditSeed, pointsSeed, styleSeed]).toEqual(copies);
  });
});
