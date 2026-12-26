import type { Journal } from "@enzi/domain/finance/journal";
import type { CustomerReturn } from "@enzi/domain/sales/customer-return";
import { refund } from "@enzi/domain/sales/customer-return";
import type { Order } from "@enzi/domain/sales/order";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { creditRepo, pointsRepo } from "../selling/customers/data";
import { customerReturnRepo } from "../selling/customer-returns/data";
import { orderRepo, useOrderAction } from "../selling/orders/data";
import { loadPostingData, pendingPostings, type PostingData } from "./posting";

// E38.16: points given back reach the books once. One point = Rs 1; GST left out. Amounts below are in rupees.
const DAY = "2026-12-05";
const ALL = { pageSize: 10_000 } as const;
const customer = { id: "cus-pts", phone: "+919800000000", addresses: [] } as never;

let clock = 0;
const tick = () => vi.setSystemTime(new Date(Date.parse(`${DAY}T06:00:00.000Z`) + ++clock * 60_000));

/** A web order paid partly with points; `shipped` lines can be returned, the others cancelled. */
async function order(lines: [price: number, shipped?: boolean][], points: number): Promise<Order> {
  tick();
  const total = lines.reduce((s, [p]) => s + p, 0);
  const row = await orderRepo.create({
    number: "ENZ-900001", customerId: "cus-pts", placedAt: new Date().toISOString(), shipTo: { name: "Demo", line: "1 Road", city: "Pune", stateCode: "MH", pin: "411001" },
    lines: lines.map(([unitPrice, shipped], i) => ({ skuId: `s${i}`, qty: 1, unitPrice, reservedQty: 0, shippedQty: shipped ? 1 : 0, cancelledQty: 0, returnedQty: 0 })),
    payment: { method: "upi", gatewayRef: "DEMO-PAY-900001", paidAt: new Date().toISOString(), amount: Math.round((total - points) * 100) / 100, storeCredit: 0, points },
    history: [], messageIds: [], channel: "web", shipping: 0,
  } as never);
  await pointsRepo.create({ at: DAY, customerId: "cus-pts", kind: "redeem", points, ref: row.number });
  return row;
}

async function cancel(o: Order, ...lines: number[]) {
  tick();
  localStorage.setItem(SESSION_KEY, "usr-sujith");
  const wrapper = ({ children }: { children: ReactNode }) => <AppProviders>{children}</AppProviders>;
  const { result } = renderHook(() => useOrderAction(), { wrapper });
  expect(await result.current(o.id, { kind: "cancel", cancels: lines.map((line) => ({ line, qty: 1 })) })).toMatchObject({ ok: true });
}

const notes: { id: string; number: string; date: string; createdAt: string; totals: Record<string, number> }[] = [];
/** A return as the actions write it: the refund, then credit, points and the credit note, in that order. */
async function takeBack(o: Order, line: number) {
  const stored = (await orderRepo.get(o.id))!;
  const ret = { id: `ret-${line}`, type: "web", status: "inspected", orderId: o.id, orderNumber: o.number, customerId: o.customerId, locationId: "loc-bhiwandi", lines: [{ skuId: `s${line}`, qty: 1, reason: "other" }] } as unknown as CustomerReturn;
  tick();
  const paid = refund(stored, ret, { earlier: (await customerReturnRepo.list(ALL)).items, points: (await pointsRepo.list(ALL)).items, customer, sku: () => ({ hsn: "6109", description: "Tee" }) }, { at: new Date().toISOString(), today: DAY, by: "x" });
  if (!paid.ok) throw new Error(paid.error);
  const noteId = `cn-${line}`;
  await customerReturnRepo.createWithId(ret.id, { ...ret, ...paid.patch, creditNoteId: noteId } as never);
  tick();
  if (paid.creditEntry) await creditRepo.create(paid.creditEntry);
  tick();
  for (const p of paid.pointEntries) await pointsRepo.create(p);
  tick();
  const value = paid.patch.refund!.value;
  notes.push({ id: noteId, number: noteId, date: DAY, createdAt: new Date().toISOString(), totals: { taxable: value, cgst: 0, sgst: 0, igst: 0, total: value } });
}

async function books(): Promise<PostingData> {
  const d = await loadPostingData();
  const mine = <T extends { customerId: string }>(rows: readonly T[]) => rows.filter((r) => r.customerId === "cus-pts");
  return {
    ...d, journals: [], receipts: [], invoices: [], notes: [], landedCosts: [], taxInvoices: [], sales: [], sessions: [], conversions: [], advances: [], creditEvents: [], jobberBills: [], productionOrders: [], movements: [],
    orders: d.orders.filter((o) => o.customerId === "cus-pts"), returns: mine(d.returns), creditNotes: notes as never, creditEntries: mine(d.creditEntries), pointEntries: mine(d.pointEntries),
  };
}

/** "account side amount" lines of each journal of these types, in posting order of the data. */
const journals = (d: PostingData, ...types: string[]) =>
  pendingPostings(d)
    .drafts.filter((x) => types.includes(x.source.type))
    .map((x) => x.lines.map((l) => `${l.debit ? "Dr" : "Cr"} ${l.account} ${(l.debit || l.credit) / 100}`).join(", "));
const GIVEN = ["credit-issue", "points"];
const post = (d: PostingData): PostingData => ({
  ...d,
  journals: [...d.journals, ...pendingPostings(d).drafts.map((x, i) => ({ ...x, number: `JE-${d.journals.length + i}`, periodId: "p", by: "u", at: `${DAY}T20:00:00.000Z` }) as unknown as Journal)],
});
/** What is left in an account, debits positive, in paise. */
const left = (d: PostingData, account: string) => post(d).journals.flatMap((j) => j.lines).reduce((s, l) => s + (l.account === account ? l.debit - l.credit : 0), 0);

beforeEach(() => {
  localStorage.clear();
  notes.length = 0;
  clock = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  tick();
});
afterEach(() => vi.useRealTimers());

describe("worked examples", () => {
  it("Rs 900 and 100 points, all cancelled", async () => {
    await cancel(await order([[500], [500]], 100), 0, 1);
    const d = await books();
    expect(journals(d, ...GIVEN)).toEqual(["Dr 2300 900, Cr 2400 900", "Dr 2300 100, Cr 2410 100"]);
    expect(left(d, "2300")).toBe(0);
    expect(left(d, "2410")).toBe(0);
    expect(pendingPostings(post(d)).drafts).toEqual([]);
  });

  it("half cancelled, then the other half, each with its own key", async () => {
    const o = await order([[500], [500]], 100);
    await cancel(o, 0);
    const half = await books();
    expect(journals(half, ...GIVEN)).toEqual(["Dr 2300 450, Cr 2400 450", "Dr 2300 50, Cr 2410 50"]);
    expect(left(half, "2300")).toBe(-50_000);
    await cancel(o, 1);
    const d = { ...(await books()), journals: post(half).journals };
    expect(journals(d, ...GIVEN)).toEqual(["Dr 2300 450, Cr 2400 450", "Dr 2300 50, Cr 2410 50"]);
    expect(left(d, "2300")).toBe(0);
  });

  it("paid only with 1,000 points, all cancelled: no store credit", async () => {
    await cancel(await order([[1000]], 1000), 0);
    const d = await books();
    expect(journals(d, ...GIVEN)).toEqual(["Dr 2300 1000, Cr 2410 1000"]);
  });

  it("three cancels of amounts that do not divide leave nothing in customer advances", async () => {
    const o = await order([[333.33], [333.33], [333.34]], 100);
    for (const line of [0, 1, 2]) await cancel(o, line);
    const d = await books();
    expect(left(d, "2300")).toBe(0);
    expect(left(d, "2410")).toBe(0);
  });

  it("two returns on one day each take their own points", async () => {
    const o = await order([[300, true], [200, true], [500, true]], 100);
    await takeBack(o, 0);
    await takeBack(o, 1);
    const d = await books();
    expect(journals(d, "credit-note")).toEqual(["Dr 4050 300, Cr 2400 270, Cr 2410 30", "Dr 4050 200, Cr 2400 180, Cr 2410 20"]);
    expect(journals(d, ...GIVEN)).toEqual([]);
    expect(pendingPostings(post(d)).drafts).toEqual([]);
  });

  it("two equal returns with a cancel between them", async () => {
    const o = await order([[250, true], [250, true], [500]], 100);
    await takeBack(o, 0);
    await cancel(o, 2);
    await takeBack(o, 1);
    const d = await books();
    expect(journals(d, "credit-note")).toEqual(["Dr 4050 250, Cr 2400 225, Cr 2410 25", "Dr 4050 250, Cr 2400 225, Cr 2410 25"]);
    expect(journals(d, ...GIVEN)).toEqual(["Dr 2300 450, Cr 2400 450", "Dr 2300 50, Cr 2410 50"]);
    expect((await pointsRepo.list(ALL)).items.filter((e) => e.ref === o.number && e.kind === "restore").reduce((s, e) => s + e.points, 0)).toBe(100);
  });

  it("Rs 500 cancelled, then Rs 500 returned: 50 points each and the note balances", async () => {
    const o = await order([[500], [500, true]], 100);
    await cancel(o, 0);
    await takeBack(o, 1);
    const d = await books();
    expect(journals(d, ...GIVEN)).toEqual(["Dr 2300 450, Cr 2400 450", "Dr 2300 50, Cr 2410 50"]);
    expect(journals(d, "credit-note")).toEqual(["Dr 4050 500, Cr 2400 450, Cr 2410 50"]);
  });

  it("returned, then cancelled: the cancel gives the other 50 points back", async () => {
    const o = await order([[500], [500, true]], 100);
    await takeBack(o, 1);
    await cancel(o, 0);
    const d = await books();
    expect(journals(d, "credit-note")).toEqual(["Dr 4050 500, Cr 2400 450, Cr 2410 50"]);
    expect(journals(d, ...GIVEN)).toEqual(["Dr 2300 450, Cr 2400 450", "Dr 2300 50, Cr 2410 50"]);
  });

  it("Rs 333.33 returned: the part point goes to loyalty expense", async () => {
    const o = await order([[333.33, true], [666.67, true]], 100);
    await takeBack(o, 0);
    expect(journals(await books(), "credit-note")).toEqual(["Dr 4050 333.33, Cr 2400 300, Cr 2410 33, Cr 6000 0.33"]);
  });

  it("a closed month shows the cancel's points as an exception", async () => {
    await cancel(await order([[1000]], 1000), 0);
    const d = await books();
    const closed = { ...d, periods: d.periods.map((p) => (p.start === "2026-12-01" ? { ...p, status: "closed" as const } : p)) };
    const p = pendingPostings(closed);
    expect(p.drafts.filter((x) => x.source.type === "points")).toEqual([]);
    expect(p.exceptions.map((e) => [e.sourceType, e.label])).toContainEqual(["points", "Points restore ENZ-900001"]);
  });

  it("a half-saved return is an exception, not a cancel", async () => {
    const o = await order([[500], [500, true]], 100);
    await cancel(o, 0);
    await takeBack(o, 1);
    await customerReturnRepo.update("ret-1", { creditNoteId: undefined });
    notes.length = 0;
    const p = pendingPostings(await books());
    expect(p.exceptions.filter((e) => e.sourceType === "points").map((e) => e.reason)).toEqual(["The credit note of this return is missing."]);
    expect(p.drafts.filter((x) => x.source.type === "points")).toHaveLength(1);
  });

  it("two partial returns of one till sale on one day both post", async () => {
    const at = (n: number) => `${DAY}T07:0${n}:00.000Z`;
    const entry = (n: number) => ({ id: `pt-${n}`, at: DAY, createdAt: at(n), customerId: "cus-pts", kind: "restore" as const, points: 30, ref: "S-1" });
    const ret = (n: number) => ({ id: `ret-${n}`, orderNumber: "S-1", customerId: "cus-pts", creditNoteId: `cn-${n}` }) as never;
    const note = (n: number) => ({ id: `cn-${n}`, number: `CN-${n}`, date: DAY, createdAt: at(n + 1), totals: { taxable: 300, cgst: 0, sgst: 0, igst: 0, total: 300 } }) as never;
    const credit = (n: number) => ({ id: `cr-${n}`, at: DAY, createdAt: at(n - 1), customerId: "cus-pts", kind: "issue" as const, amount: 270, ref: `ret-${n}` });
    const d: PostingData = {
      ...(await books()), sales: [{ number: "S-1", tenders: [{ method: "points", amount: 100 }] }] as never,
      returns: [ret(1), ret(4)], creditNotes: [note(1), note(4)], creditEntries: [credit(1), credit(4)], pointEntries: [entry(1), entry(4)],
    };
    expect(journals(d, "credit-note", ...GIVEN)).toEqual(["Dr 4050 300, Cr 2400 270, Cr 2410 30", "Dr 4050 300, Cr 2400 270, Cr 2410 30"]);
  });
});
