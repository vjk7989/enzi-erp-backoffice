import { skusOf } from "@enzi/domain/product/style";
import { ValidationError } from "@enzi/domain";
import type { Customer } from "@enzi/domain/sales/customer";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import seedCustomers from "@/src/data/seed/selling/customers.json";
import seedSales from "@/src/data/seed/selling/pos-sales.json";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { customerReturnRepo, type ReturnRow } from "../customer-returns/data";
import { messageRepo } from "../messages/data";
import { creditNoteRepo, issueCreditNote, taxInvoiceRepo } from "../tax-invoices/data";
import { ALL, saleRepo, sessionRepo, useSell, type SaleRow, type SellInput } from "./data";
import { SaleView } from "./sale-view";
import { returnedQtyOf, returnOrderOf, useCounterReturn, useExchange } from "./returns";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store manager, Bandra
const NEHA = "usr-neha"; // support
const ANIL = "usr-anil"; // auditor
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const styles = seedStyles as never as import("@enzi/domain/product/style").Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));
const r2 = (n: number) => Math.round(n * 100) / 100;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:promotions", "[]"); // S-G.8: no live offers, so these tests price at MRP / member price as written
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
type Moves = Awaited<ReturnType<typeof ledger>>;
const at = (moves: Moves, skuId: string, state: string, loc = BANDRA) => onHand(moves, { skuId, locationId: loc, state: state as never, ownerId: "co-in" });
async function stockedMany(store: string, min: number, count: number) {
  const moves = await ledger();
  const hits = allSkus.filter((k) => at(moves, k.id, "ready", store) >= min && k.style.memberPrice !== undefined).slice(0, count);
  if (hits.length < count) throw new Error("not enough stocked SKUs");
  return hits;
}
const hooks = (userId: string) => {
  localStorage.setItem(SESSION_KEY, userId);
  return renderHook(() => ({ sell: useSell(), ret: useCounterReturn(), swap: useExchange() }), { wrapper: AppProviders }).result.current;
};
const MEMBER: Customer = { id: "cus-001", phone: "+919800010001", addresses: [], member: { joinedAt: "2026-01-06", via: "online", otpVerifiedAt: "2026-01-06", tier: "founding", consent: { whatsapp: true, email: true }, preferredChannel: "email" } };
const openTill = (storeId: string) => sessionRepo.create({ storeId, openedAt: "2026-12-11T09:00:00.000Z", openedBy: "x", float: 2000, status: "open" });
const counts = async () => ({
  moves: (await ledger()).length,
  returns: (await customerReturnRepo.list(ALL)).total,
  notes: (await creditNoteRepo.list(ALL)).total,
  points: (await pointsRepo.list(ALL)).total,
  messages: (await messageRepo.list(ALL)).total,
  credit: (await creditRepo.list(ALL)).total,
  sales: (await saleRepo.list(ALL)).total,
});
const one = (skuId: string, ready = 1, rework = 0, rejected = 0) => ({ skuId, reason: "defect" as const, ready, rework, rejected });

/** A member sale of `qty` pieces of one stocked SKU at Bandra, paid by card unless tenders are given. */
async function sold(o: { qty?: number; userId?: string; customer?: Customer | null; tenders?: (total: number) => SellInput["tenders"] } = {}) {
  const qty = o.qty ?? 2;
  const [sku] = await stockedMany(BANDRA, qty + 1, 1);
  await openTill(BANDRA);
  const h = hooks(o.userId ?? PRIYA);
  const customer = o.customer === null ? undefined : (o.customer ?? MEMBER);
  const price = customer ? sku.style.memberPrice! : sku.style.mrp;
  const total = price * qty;
  const res = await h.sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty }], tenders: o.tenders ? o.tenders(total) : [{ method: "card", amount: total }], ...(customer ? { customer } : {}) });
  if (!res.ok) throw new Error(res.error);
  return { sku, price, total, sale: res.sale, invoice: res.invoice, h };
}
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as never as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};

describe("returnedQtyOf / returnOrderOf (edges)", () => {
  const sale = {
    id: "sale-x",
    number: "BD-R-0099",
    storeId: BANDRA,
    sessionId: "ses-x",
    at: "2026-12-10T10:00:00.000Z",
    lines: [{ skuId: "a", qty: 3, unitPrice: 999.99 }, { skuId: "b", qty: 1, unitPrice: 500 }],
    tenders: [{ method: "card", amount: 1000.25 }, { method: "cash", amount: 2000.5 }, { method: "points", amount: 30 }, { method: "store-credit", amount: 0.31 }],
    changeGiven: 30.59,
    createdAt: "x",
    updatedAt: "x",
  } as SaleRow;

  it("no earlier returns: nothing returned, every piece shipped, nothing cancelled or reserved", () => {
    const o = returnOrderOf(sale, "cus-1", []);
    expect(o.lines.map((l) => [l.skuId, l.shippedQty, l.returnedQty, l.cancelledQty, l.reservedQty])).toEqual([["a", 3, 0, 0, 0], ["b", 1, 0, 0, 0]]);
    expect(o).toMatchObject({ id: "sale-x", number: "BD-R-0099", customerId: "cus-1" });
  });

  it("payment: cash + card − change to the paisa; store credit and points as tendered", () => {
    const o = returnOrderOf(sale, "cus-1", []);
    expect(o.payment.amount).toBe(2970.16); // 1000.25 + 2000.50 − 30.59
    expect(o.payment.storeCredit).toBe(0.31);
    expect(o.payment.points).toBe(30);
    expect(o.payment.paidAt).toBe(sale.at);
  });

  it("a sale with only points and credit has a zero cash/card share", () => {
    const o = returnOrderOf({ ...sale, tenders: [{ method: "store-credit", amount: 100 }], changeGiven: 0 }, "c", []);
    expect(o.payment).toMatchObject({ amount: 0, storeCredit: 100, points: 0 });
  });

  it("sums earlier returns per SKU of this sale only", () => {
    const earlier = [
      { orderId: "sale-x", lines: [{ skuId: "a", qty: 1 }, { skuId: "b", qty: 1 }] },
      { orderId: "sale-x", lines: [{ skuId: "a", qty: 1 }] },
      { orderId: "sale-other", lines: [{ skuId: "a", qty: 5 }] },
    ] as never as ReturnRow[];
    expect([...returnedQtyOf("sale-x", earlier)]).toEqual([["a", 2], ["b", 1]]);
    expect(returnedQtyOf("sale-none", earlier).size).toBe(0);
    expect(returnOrderOf(sale, "c", earlier).lines.map((l) => l.returnedQty)).toEqual([2, 1]);
  });

  it("does not mutate the sale or the returns", () => {
    const earlier = [{ orderId: "sale-x", lines: [{ skuId: "a", qty: 1, reason: "defect" }] }] as never as ReturnRow[];
    const s0 = structuredClone(sale);
    const e0 = structuredClone(earlier);
    const o = returnOrderOf(sale, "c", earlier);
    o.lines[0].returnedQty = 99;
    expect(sale).toEqual(s0);
    expect(earlier).toEqual(e0);
  });
});

describe("useCounterReturn: quantities", () => {
  it("returning exactly the remaining pieces works; one more is refused and writes nothing", async () => {
    const { sku, sale, h } = await sold({ qty: 2 });
    ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] }));
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] })).toMatchObject({ ok: false, error: expect.stringContaining("Only 0") });
    expect(await counts()).toEqual(before);
  });

  it("two partial returns, then a third beyond what is left is refused", async () => {
    const { sku, sale, h } = await sold({ qty: 3 });
    ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] }));
    ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] }));
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
    expect((await customerReturnRepo.list(ALL)).items.filter((r) => r.orderId === sale.id)).toHaveLength(2);
  });

  it("all-zero lines are refused as nothing to return", async () => {
    const { sku, sale, h } = await sold();
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 0)] })).toEqual({ ok: false, error: "Choose what to return." });
    expect(await h.ret({ saleId: sale.id, lines: [] })).toEqual({ ok: false, error: "Choose what to return." });
    expect(await counts()).toEqual(before);
  });

  it("negative or fractional inspection counts are refused and write nothing", async () => {
    const { sku, sale, h } = await sold();
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2, 0, -1)] })).toMatchObject({ ok: false });
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 0.5, 0.5, 0)] })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
  });

  it("a SKU not on the sale is refused", async () => {
    const { sale, h, sku } = await sold();
    const other = allSkus.find((k) => k.id !== sku.id)!;
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(other.id)] })).toMatchObject({ ok: false, error: expect.stringContaining("not on the order") });
    expect(await counts()).toEqual(before);
  });

  it("an unknown sale is refused", async () => {
    const h = hooks(PRIYA);
    expect(await h.ret({ saleId: "sale-nope", lines: [one("x")] })).toEqual({ ok: false, error: "We can't find that sale." });
  });
});

describe("useCounterReturn: inspection results in the ledger", () => {
  it.each([
    ["rejected", [0, 0, 2]],
    ["rework", [0, 2, 0]],
  ] as const)("all pieces %s: none go back to ready, awaiting-inspection is cleared, the refund is still full", async (state, [ready, rework, rejected]) => {
    const { sku, sale, total, h } = await sold({ qty: 2 });
    const before = await ledger();
    const res = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, ready, rework, rejected)] }));
    const after = await ledger();
    expect(at(after, sku.id, state)).toBe(at(before, sku.id, state) + 2);
    expect(at(after, sku.id, "ready")).toBe(at(before, sku.id, "ready"));
    expect(at(after, sku.id, "awaiting-inspection")).toBe(at(before, sku.id, "awaiting-inspection"));
    expect(res.amount).toBe(total);
    expect(after.filter((m) => m.refId === res.ret.id).every((m) => m.refType === "customer-return")).toBe(true);
  });

  it("one ready, one rework, one rejected: each state gets one piece", async () => {
    const { sku, sale, h } = await sold({ qty: 3 });
    const before = await ledger();
    ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1, 1, 1)] }));
    const after = await ledger();
    for (const s of ["ready", "rework", "rejected"]) expect(at(after, sku.id, s)).toBe(at(before, sku.id, s) + 1);
  });
});

describe("useCounterReturn: why pieces are not ready (E38.11)", () => {
  it("rework and rejected rows keep the customer's reason in the ledger, the ready ones none", async () => {
    const { sku, sale, h } = await sold({ qty: 3 });
    const res = ok(await h.ret({ saleId: sale.id, lines: [{ ...one(sku.id, 1, 1, 1), reason: "too-large" }] }));
    const rows = (await ledger()).filter((m) => m.refId === res.ret.id && m.kind === "state-change" && m.qty > 0);
    const why = "Customer return: Too large";
    expect(Object.fromEntries(rows.map((m) => [m.state, m.reason]))).toEqual({ ready: undefined, rework: why, rejected: why });
  });
});

describe("useCounterReturn: money and points", () => {
  it("card + cash with change, three pieces returned 1 then 2: refunds are the paid share, exact to the paisa in total", async () => {
    await pointsRepo.create({ at: "2026-12-01", customerId: MEMBER.id, kind: "earn", points: 400, ref: "seed-edge" });
    const { sku, sale, total, h } = await sold({
      qty: 3,
      // 1 point (₹1) makes the paid share not divisible by 3
      tenders: (t) => [{ method: "points", amount: 1 }, { method: "card", amount: 100.33 }, { method: "cash", amount: r2(t - 1 - 100.33 + 50) }],
    });
    expect(sale.changeGiven).toBe(50);
    const paid = r2(total - 1);
    expect(paid % 3).not.toBe(0);
    const a = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] }));
    const b = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] }));
    expect(a.amount).toBe(r2(paid / 3));
    expect(r2(a.amount + b.amount)).toBe(paid);
    const issued = (await creditRepo.list(ALL)).items.filter((c) => c.ref === a.ret.id || c.ref === b.ret.id);
    expect(r2(issued.reduce((s, c) => s + c.amount, 0))).toBe(paid);
    // the point spent comes back once all pieces are back
    const restored = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === sale.number && p.kind === "restore");
    expect(restored.reduce((s, p) => s + p.points, 0)).toBe(1);
  });

  it("a sale partly paid with store credit: the credit share and the card share come back as credit", async () => {
    await creditRepo.create({ at: "2026-12-01", customerId: MEMBER.id, kind: "issue", amount: 300, ref: "seed-edge" });
    const { sku, sale, total, h } = await sold({ qty: 2, tenders: (t) => [{ method: "store-credit", amount: 300 }, { method: "card", amount: r2(t - 300) }] });
    const credit0 = creditBalance((await creditRepo.list(ALL)).items, MEMBER.id);
    const res = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] }));
    expect(res.amount).toBe(total);
    expect(creditBalance((await creditRepo.list(ALL)).items, MEMBER.id)).toBe(r2(credit0 + total));
  });

  it("a sale partly paid with points: half the pieces back restores half the points; the points share is not credited", async () => {
    await pointsRepo.create({ at: "2026-12-01", customerId: MEMBER.id, kind: "earn", points: 400, ref: "seed-edge" });
    const { sku, sale, total, h } = await sold({ qty: 2, tenders: (t) => [{ method: "points", amount: 100 }, { method: "card", amount: r2(t - 100) }] });
    const earned = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === sale.number && p.kind === "earn").reduce((s, p) => s + p.points, 0);
    const res = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] }));
    expect(res.amount).toBe(r2((total - 100) / 2));
    const mine = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === sale.number);
    expect(mine.filter((p) => p.kind === "restore").reduce((s, p) => s + p.points, 0)).toBe(50);
    expect(mine.filter((p) => p.kind === "reverse").reduce((s, p) => s + p.points, 0)).toBe(Math.round(earned / 2));
  });
});

describe("useCounterReturn: customer", () => {
  it("a guest: refused with nothing written; a newly enrolled customer then gets the credit, no points entries", async () => {
    const { sku, sale, total, h } = await sold({ qty: 1, customer: null });
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "Choose or enrol the customer first: the refund is store credit." });
    expect(await counts()).toEqual(before);
    const enrolled = await customerRepo.create({ phone: "+919811122233", addresses: [] } as never);
    const res = ok(await h.ret({ saleId: sale.id, customer: enrolled, lines: [one(sku.id)] }));
    expect(res.ret.customerId).toBe(enrolled.id);
    expect(res.amount).toBe(total);
    expect(creditBalance((await creditRepo.list(ALL)).items, enrolled.id)).toBe(total);
    expect((await pointsRepo.list(ALL)).total).toBe(before.points);
  });

  it("a guest sale's second return goes to the first return's customer; a different customer is refused, writing nothing", async () => {
    const { sku, sale, h } = await sold({ qty: 2, customer: null });
    const first = await customerRepo.create({ phone: "+919811122255", name: "Asha", addresses: [] } as never);
    const other = await customerRepo.create({ phone: "+919811122266", addresses: [] } as never);
    ok(await h.ret({ saleId: sale.id, customer: first, lines: [one(sku.id)] }));
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, customer: other, lines: [one(sku.id)] })).toEqual({ ok: false, error: "This sale's returns go to Asha" });
    expect(await counts()).toEqual(before);
    expect(creditBalance((await creditRepo.list(ALL)).items, other.id)).toBe(0);
    const again = ok(await h.ret({ saleId: sale.id, customer: first, lines: [one(sku.id)] }));
    expect(again.ret.customerId).toBe(first.id);
  });

  it("a guest sale's second return with no customer given still goes to the first return's customer", async () => {
    const { sku, sale, h } = await sold({ qty: 2, customer: null });
    const first = await customerRepo.create({ phone: "+919811122277", addresses: [] } as never);
    ok(await h.ret({ saleId: sale.id, customer: first, lines: [one(sku.id)] }));
    expect(ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).ret.customerId).toBe(first.id);
  });

  it("a sale with its own customer ignores a different customer passed in", async () => {
    const { sku, sale, h } = await sold({ qty: 1 });
    const stranger = await customerRepo.create({ phone: "+919811122244", addresses: [] } as never);
    const res = ok(await h.ret({ saleId: sale.id, customer: stranger, lines: [one(sku.id)] }));
    expect(res.ret.customerId).toBe(MEMBER.id);
    expect(creditBalance((await creditRepo.list(ALL)).items, stranger.id)).toBe(0);
  });
});

describe("useCounterReturn: who may take a return", () => {
  async function khanSale() {
    const { sku, sale } = await sold({ qty: 1, userId: FOUNDER });
    const row = { ...sale, id: "sale-khan-edge", storeId: KHAN };
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = row;
    await saleRepo.createWithId(row.id, rest);
    return { sku, saleId: row.id };
  }

  it("a store user is refused at another store's sale, writing nothing", async () => {
    const { sku, saleId } = await khanSale();
    const before = await counts();
    expect(await hooks(PRIYA).ret({ saleId, lines: [one(sku.id)] })).toEqual({ ok: false, error: "You can take returns only at your own store" });
    expect(await counts()).toEqual(before);
  });

  it.each([[NEHA], [ANIL]])("%s (no till rights) is refused at the sale's own store", async (userId) => {
    const { sku, sale } = await sold({ qty: 1 });
    const before = await counts();
    expect(await hooks(userId).ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "You can take returns only at your own store" });
    expect(await counts()).toEqual(before);
  });

  it("the founder may return a Bandra sale; Priya may return her own store's sale made by the founder", async () => {
    const { sku, sale } = await sold({ qty: 2, userId: FOUNDER });
    expect(await hooks(FOUNDER).ret({ saleId: sale.id, lines: [one(sku.id)] })).toMatchObject({ ok: true, ret: { locationId: BANDRA } });
    expect(await hooks(PRIYA).ret({ saleId: sale.id, lines: [one(sku.id)] })).toMatchObject({ ok: true, ret: { locationId: BANDRA } });
  });
});

describe("useCounterReturn: reasons", () => {
  async function twoLineSale() {
    const [a, b] = await stockedMany(BANDRA, 2, 2);
    await openTill(BANDRA);
    const h = hooks(PRIYA);
    const total = a.style.memberPrice! + b.style.memberPrice!;
    const res = ok(await h.sell({ storeId: BANDRA, lines: [{ skuId: a.id, qty: 1 }, { skuId: b.id, qty: 1 }], tenders: [{ method: "card", amount: total }], customer: MEMBER }));
    return { a, b, sale: res.sale, h };
  }

  it("a reason missing on one of two lines is refused and writes nothing", async () => {
    const { a, b, sale, h } = await twoLineSale();
    const before = await counts();
    const res = await h.ret({ saleId: sale.id, lines: [one(a.id), { skuId: b.id, ready: 1, rework: 0, rejected: 0 }] });
    expect(res).toEqual({ ok: false, error: "Choose a reason for each item." });
    expect(await counts()).toEqual(before);
  });

  it("an untouched line needs no reason (the dialog sends every line)", async () => {
    const { a, b, sale, h } = await twoLineSale();
    const res = ok(await h.ret({ saleId: sale.id, lines: [one(a.id), { skuId: b.id, ready: 0, rework: 0, rejected: 0 }] }));
    expect(res.ret.lines).toEqual([{ skuId: a.id, qty: 1, reason: "defect" }]);
    expect(res.creditNote.lines.map((l) => l.skuId)).toEqual([a.id]);
  });

  it("an unknown reason is refused", async () => {
    const { a, sale, h } = await twoLineSale();
    expect(await h.ret({ saleId: sale.id, lines: [{ ...one(a.id), reason: "bored" as never }] })).toEqual({ ok: false, error: "Choose a reason for each item." });
  });
});

describe("useCounterReturn: credit-note pre-checks write nothing", () => {
  it("the sale's invoice is missing", async () => {
    const { sku, sale, h } = await sold();
    const real = taxInvoiceRepo.list;
    vi.spyOn(taxInvoiceRepo, "list").mockImplementation(async (q) => {
      const r = await real(q);
      return { ...r, items: r.items.filter((x) => x.refId !== sale.number) };
    });
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "This sale has no tax invoice to credit." });
    expect(await counts()).toEqual(before);
  });

  it("the invoice is listed but cannot be read by id (as issueCreditNote reads it)", async () => {
    const { sku, sale, h } = await sold();
    vi.spyOn(taxInvoiceRepo, "get").mockResolvedValue(undefined as never);
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "This sale has no tax invoice to credit." });
    expect(await counts()).toEqual(before);
  });

  it("the invoice is dated after today", async () => {
    const { sku, sale, invoice, h } = await sold();
    const real = taxInvoiceRepo.get;
    vi.spyOn(taxInvoiceRepo, "get").mockImplementation(async (id) => {
      const x = await real(id);
      return x && x.id === invoice.id ? { ...x, date: "2026-12-12" } : x;
    });
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "A credit note cannot be dated before its invoice" });
    expect(await counts()).toEqual(before);
  });

  it("an over-credit after a prior credit note: only what is left may be credited", async () => {
    const { sku, sale, invoice, price, h } = await sold({ qty: 2 });
    const l = invoice.lines[0];
    await issueCreditNote(invoice, [{ skuId: l.skuId, hsn: l.hsn, description: l.description, qty: 1, unitPrice: price }], "2026-12-11");
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] })).toEqual({ ok: false, error: `Cannot credit 2 of ${sku.id}: only 1 left to credit` });
    expect(await counts()).toEqual(before);
    ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] }));
  });
});

describe("useCounterReturn: ledger and concurrency", () => {
  it("a ledger refusal without field messages uses the fallback message and writes nothing", async () => {
    const { sku, sale, h } = await sold();
    const before = await counts();
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({}));
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "The stock ledger refused this return" });
    expect(await counts()).toEqual(before);
  });

  it("an unexpected ledger error rejects, writes nothing, and does not jam the till queue", async () => {
    const { sku, sale, h } = await sold();
    const before = await counts();
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    await expect(h.ret({ saleId: sale.id, lines: [one(sku.id)] })).rejects.toThrow("disk full");
    expect(await counts()).toEqual(before);
    ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
  });

  it("a triple click returns once: one row, one credit, one note, two messages", async () => {
    const { sku, sale, h } = await sold();
    const input = { saleId: sale.id, lines: [one(sku.id)] };
    const before = await counts();
    const res = await Promise.all([h.ret(input), h.ret(input), h.ret(input)]);
    const ids = new Set(res.map((r) => ok(r).ret.id));
    expect(ids.size).toBe(1);
    const after = await counts();
    expect(after.returns - before.returns).toBe(1);
    expect(after.credit - before.credit).toBe(1);
    expect(after.notes - before.notes).toBe(1);
    expect(after.messages - before.messages).toBe(2);
  });

  it("two different returns racing for the last piece: one wins, the other is refused", async () => {
    const { sku, sale, h } = await sold({ qty: 1 });
    const [a, b] = await Promise.all([h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] }), h.ret({ saleId: sale.id, lines: [one(sku.id, 0, 1)] })]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect((await customerReturnRepo.list(ALL)).items.filter((r) => r.orderId === sale.id)).toHaveLength(1);
    expect((await creditNoteRepo.list(ALL)).items.filter((c) => c.lines.some((l) => l.skuId === sku.id))).toHaveLength(1);
  });
});

describe("useCounterReturn: messages and credit notes", () => {
  it("each return writes its own received and refund messages exactly once", async () => {
    const { sku, sale, h } = await sold({ qty: 2 });
    const a = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const b = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const msgs = (await messageRepo.list(ALL)).items.filter((m) => m.refType === "customer-return");
    for (const r of [a, b]) expect(msgs.filter((m) => m.refId === r.ret.id).map((m) => m.event).sort()).toEqual(["refund-issued", "return-received"]);
  });

  it("credit note numbers continue the CN series and cite the sale invoice; the row keeps its own note id", async () => {
    const { sku, sale, invoice, h } = await sold({ qty: 2 });
    const a = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const b = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const seq = (n: string) => Number(n.slice(n.lastIndexOf("-") + 1));
    const prefix = (n: string) => n.slice(0, n.lastIndexOf("-") + 1);
    expect(a.creditNote.number).toMatch(/-CN-/);
    expect(prefix(b.creditNote.number)).toBe(prefix(a.creditNote.number));
    expect(seq(b.creditNote.number)).toBe(seq(a.creditNote.number) + 1);
    for (const r of [a, b]) {
      expect(r.creditNote).toMatchObject({ originalInvoiceNumber: invoice.number, originalInvoiceDate: invoice.date, lines: [{ skuId: sku.id, qty: 1 }] });
      expect((await customerReturnRepo.get(r.ret.id))?.creditNoteId).toBe(r.creditNote.id);
    }
    expect(a.creditNote.id).not.toBe(b.creditNote.id);
  });

  it("does not mutate its input, the sale or the seeds", async () => {
    const { sku, sale, h } = await sold();
    const input = { saleId: sale.id, lines: [one(sku.id)] };
    const i0 = structuredClone(input);
    const sale0 = structuredClone(await saleRepo.get(sale.id));
    const seeds0 = structuredClone([seedStyles, seedCustomers, seedSales]);
    ok(await h.ret(Object.freeze({ ...input, lines: Object.freeze(input.lines.map((l) => Object.freeze({ ...l }))) }) as never));
    expect(input).toEqual(i0);
    expect(await saleRepo.get(sale.id)).toEqual(sale0);
    expect([seedStyles, seedCustomers, seedSales]).toEqual(seeds0);
  });
});

describe("useExchange (edges)", () => {
  it("the credit covers the item exactly: paid by store credit only, balance back to where it was", async () => {
    const { sku, sale, price, h } = await sold({ qty: 2 });
    const credit0 = creditBalance((await creditRepo.list(ALL)).items, MEMBER.id);
    const ret = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const res = ok(await h.swap(ret.ret, { skuId: sku.id, qty: 1 }));
    expect(res.sale.tenders).toEqual([{ method: "store-credit", amount: price }]);
    expect(res.sale.customerId).toBe(MEMBER.id);
    expect(creditBalance((await creditRepo.list(ALL)).items, MEMBER.id)).toBe(credit0);
  });

  it("the credit exceeds the item: store credit only, the rest stays on the balance", async () => {
    const { sku, sale, price, total, h } = await sold({ qty: 2 });
    const credit0 = creditBalance((await creditRepo.list(ALL)).items, MEMBER.id);
    const ret = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] }));
    const res = ok(await h.swap(ret.ret, { skuId: sku.id, qty: 1, method: "card" }));
    expect(res.sale.tenders).toEqual([{ method: "store-credit", amount: price }]);
    expect(creditBalance((await creditRepo.list(ALL)).items, MEMBER.id)).toBe(r2(credit0 + total - price));
  });

  it("the credit covers part: the rest by card, and the exchange sale gets its own invoice", async () => {
    const { sku, sale, invoice, price, h } = await sold({ qty: 2 });
    const ret = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const credit = creditBalance((await creditRepo.list(ALL)).items, MEMBER.id);
    const res = ok(await h.swap(ret.ret, { skuId: sku.id, qty: 2, method: "card" }));
    const spent = res.sale.tenders.find((t) => t.method === "store-credit")!.amount;
    expect(spent).toBe(Math.min(credit, price * 2));
    expect(res.sale.tenders.find((t) => t.method === "card")?.amount).toBe(r2(price * 2 - spent));
    expect(res.sale.changeGiven).toBe(0);
    expect(res.invoice.number).not.toBe(invoice.number);
    expect(res.invoice).toMatchObject({ refId: res.sale.number });
    expect(res.sale.number).not.toBe(sale.number);
  });

  it("\"Choose how to pay the rest.\" writes nothing", async () => {
    const { sku, sale, h } = await sold({ qty: 2 });
    const ret = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const before = await counts();
    expect(await h.swap(ret.ret, { skuId: sku.id, qty: 2 })).toEqual({ ok: false, error: "Choose how to pay the rest." });
    expect(await counts()).toEqual(before);
  });

  it("an unknown SKU or zero pieces is refused, writing nothing", async () => {
    const { sku, sale, h } = await sold({ qty: 2 });
    const ret = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const before = await counts();
    expect(await h.swap(ret.ret, { skuId: "sku-nope", qty: 1 })).toEqual({ ok: false, error: "Choose an item to exchange for." });
    expect(await h.swap(ret.ret, { skuId: sku.id, qty: 0 })).toMatchObject({ ok: false });
    expect(await counts()).toEqual(before);
  });
});

describe("receipt (edges)", () => {
  it("a sale with no returns: Return items shown, no Returns section", async () => {
    const { sale } = await sold();
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    expect(await screen.findByRole("button", { name: "Return items" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Returns" })).not.toBeInTheDocument();
  });

  it("two returns: two links, each to its own credit note; nothing left means no Return items", async () => {
    const { sku, sale, h } = await sold({ qty: 2 });
    const a = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    const b = ok(await h.ret({ saleId: sale.id, lines: [one(sku.id)] }));
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    const section = await screen.findByRole("region", { name: "Returns" });
    await waitFor(() => expect(within(section).getAllByRole("link")).toHaveLength(2));
    for (const r of [a, b]) {
      const link = within(section).getByRole("link", { name: r.creditNote.number });
      expect(link.getAttribute("href")).toContain(r.creditNote.id);
      expect(link.getAttribute("href")).not.toContain((r === a ? b : a).creditNote.id);
    }
    expect(screen.queryByRole("button", { name: "Return items" })).not.toBeInTheDocument();
  });

  it.each([[NEHA], [ANIL]])("%s sees no Return items", async (userId) => {
    const { sale } = await sold();
    localStorage.setItem(SESSION_KEY, userId);
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    await screen.findByText(sale.number);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Return items" })).not.toBeInTheDocument());
  });

  it("a guest sale: the dialog says when no customer has the phone, then finds one and refunds", async () => {
    const { sku, sale } = await sold({ qty: 1, customer: null });
    localStorage.setItem(SESSION_KEY, PRIYA);
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Return items" }));
    fireEvent.change(await screen.findByLabelText("Customer phone"), { target: { value: "9999999999" } });
    fireEvent.click(screen.getByRole("button", { name: "Find customer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No customer with that number. Enrol them.");
    fireEvent.change(screen.getByLabelText("Customer phone"), { target: { value: "98000 10001" } });
    fireEvent.click(screen.getByRole("button", { name: "Find customer" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(`Ready (${sku.id})`), { target: { value: "1" } });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Defect" }));
    fireEvent.click(screen.getByRole("button", { name: "Refund as store credit" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Refunded .* as store credit/);
    expect((await customerReturnRepo.list(ALL)).items.filter((r) => r.type === "store").map((r) => r.customerId)).toEqual([MEMBER.id]); // S3.4.1 seeds web and RTO returns
  });
});
