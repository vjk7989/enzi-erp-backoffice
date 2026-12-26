import { skusOf } from "@enzi/domain/product/style";
import { ValidationError } from "@enzi/domain";
import { LOYALTY_RULES, type Customer } from "@enzi/domain/sales/customer";
import { balance } from "@enzi/domain/sales/loyalty";
import { onHand } from "@enzi/domain/stock/ledger";
import { fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seedStyles from "@/src/data/seed/stock/styles.json";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { customerReturnRepo } from "../customer-returns/data";
import { messageRepo } from "../messages/data";
import { creditNoteRepo, issueCreditNote } from "../tax-invoices/data";
import { ALL, saleRepo, sessionRepo, useSell, type SaleRow } from "./data";
import { SaleView } from "./sale-view";
import { returnOrderOf, useCounterReturn, useExchange } from "./returns";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/src/data/seed/selling/customer-returns.json", () => ({ default: [] })); // these tests start with no returns

const FOUNDER = "usr-sujith";
const PRIYA = "usr-priya"; // store manager, Bandra
const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const styles = seedStyles as never as import("@enzi/domain/product/style").Style[];
const allSkus = styles.flatMap((s) => skusOf(s).map((k) => ({ ...k, style: s })));

beforeAll(() => {
  // jsdom lacks what Radix Select calls when it opens.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 11, 12) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ledger = async () => (await ledgerRepo.list({ pageSize: 100_000 })).items;
const at = (moves: Awaited<ReturnType<typeof ledger>>, skuId: string, state: string, loc = BANDRA) => onHand(moves, { skuId, locationId: loc, state: state as never, ownerId: "co-in" });
async function stocked(store: string, min = 1) {
  const moves = await ledger();
  const hit = allSkus.find((k) => at(moves, k.id, "ready", store) >= min && k.style.memberPrice !== undefined);
  if (!hit) throw new Error("no stocked SKU");
  return hit;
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
});
async function soldTwo(userId = PRIYA, customer?: Customer) {
  const sku = await stocked(BANDRA, 3);
  await openTill(BANDRA);
  const h = hooks(userId);
  const res = await h.sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 2 }], tenders: [{ method: "card", amount: (customer ? sku.style.memberPrice! : sku.style.mrp) * 2 }], ...(customer ? { customer } : {}) });
  if (!res.ok) throw new Error(res.error);
  return { sku, sale: res.sale, invoice: res.invoice, h };
}
const one = (skuId: string, ready = 1, rework = 0, rejected = 0) => ({ skuId, reason: "defect" as const, ready, rework, rejected });

describe("returnOrderOf", () => {
  it("maps a sale: all shipped, earlier returns counted, payment net of change", async () => {
    const { sale } = await soldTwo();
    const row = { ...sale, tenders: [{ method: "cash" as const, amount: 2000 }, { method: "store-credit" as const, amount: 100 }], changeGiven: 500 } as SaleRow;
    const earlier = [{ orderId: sale.id, lines: [{ skuId: sale.lines[0].skuId, qty: 1, reason: "defect" }] }] as never;
    const o = returnOrderOf(row, "cus-1", earlier);
    expect(o.lines[0]).toMatchObject({ shippedQty: 2, returnedQty: 1, cancelledQty: 0 });
    expect(o.payment).toMatchObject({ amount: 1500, storeCredit: 100 });
  });
});

describe("useCounterReturn", () => {
  it("returns one of two pieces: inspected per piece, refunded as the paid share, credit note cites the invoice", async () => {
    const { sku, sale, invoice, h } = await soldTwo(PRIYA, MEMBER);
    const before = await ledger();
    const res = await h.ret({ saleId: sale.id, lines: [one(sku.id, 0, 1, 0)] });
    if (!res.ok) throw new Error(res.error);
    const price = sale.lines[0].unitPrice;
    expect(res.amount).toBe(price);
    expect(res.ret).toMatchObject({ type: "store", status: "refunded", locationId: BANDRA, inspection: [{ skuId: sku.id, ready: 0, rework: 1, rejected: 0 }], refund: { value: price, amount: price } });
    const after = await ledger();
    expect(at(after, sku.id, "awaiting-inspection")).toBe(at(before, sku.id, "awaiting-inspection"));
    expect(at(after, sku.id, "rework")).toBe(at(before, sku.id, "rework") + 1);
    expect(at(after, sku.id, "ready")).toBe(at(before, sku.id, "ready"));
    const credit = (await creditRepo.list(ALL)).items.filter((c) => c.ref === res.ret.id);
    expect(credit).toMatchObject([{ kind: "issue", amount: price, customerId: MEMBER.id }]);
    expect(res.creditNote).toMatchObject({ originalInvoiceNumber: invoice.number, lines: [{ skuId: sku.id, qty: 1 }] });
    // the second piece is still returnable, the first is not
    const again = await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] });
    expect(again).toMatchObject({ ok: false, error: expect.stringContaining("Only 1") });
  });

  it("ready pieces go back on the shelf; points earned are reversed pro rata", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const earned = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === sale.number && p.kind === "earn").reduce((s, p) => s + p.points, 0);
    expect(earned).toBeGreaterThan(0);
    const before = await ledger();
    const res = await h.ret({ saleId: sale.id, lines: [one(sku.id, 2)] });
    expect(res.ok).toBe(true);
    expect(at(await ledger(), sku.id, "ready")).toBe(at(before, sku.id, "ready") + 2);
    const reversed = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === sale.number && p.kind === "reverse").reduce((s, p) => s + p.points, 0);
    expect(reversed).toBe(earned);
  });

  it("points spent on the sale are restored", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    await pointsRepo.create({ at: "2026-11-01", customerId: MEMBER.id, kind: "earn", points: 400, ref: "seed" });
    const h = hooks(PRIYA);
    const value = 100 * LOYALTY_RULES.pointValue;
    const res = await h.sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "points", amount: value }, { method: "card", amount: sku.style.memberPrice! - value }], customer: MEMBER });
    if (!res.ok) throw new Error(res.error);
    const ret = await h.ret({ saleId: res.sale.id, lines: [one(sku.id)] });
    if (!ret.ok) throw new Error(ret.error);
    expect(ret.amount).toBeCloseTo(sku.style.memberPrice! - value, 2); // only the cash and card share is refunded as credit
    const restored = (await pointsRepo.list(ALL)).items.filter((p) => p.ref === res.sale.number && p.kind === "restore");
    expect(restored.reduce((s, p) => s + p.points, 0)).toBe(100);
    expect(balance((await pointsRepo.list(ALL)).items, MEMBER.id, "2026-12-11")).toBeGreaterThanOrEqual(400 - 100 + 100);
  });

  it("refuses points still inside the return window, and writes nothing", async () => {
    const sku = await stocked(BANDRA, 2);
    await openTill(BANDRA);
    const old = balance((await pointsRepo.list(ALL)).items, MEMBER.id, "2026-12-11");
    await pointsRepo.create({ at: "2026-12-01", customerId: MEMBER.id, kind: "earn", points: 400, ref: "BD-R-9999" });
    const before = await counts();
    const value = (old + 1) * LOYALTY_RULES.pointValue;
    const res = await hooks(PRIYA).sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "points", amount: value }, { method: "card", amount: sku.style.memberPrice! - value }], customer: MEMBER });
    expect(res).toEqual({ ok: false, error: `Only ${old} points can be used now; 400 more after the return window.` });
    expect(await counts()).toEqual(before);
  });

  it("returning a discounted item refunds the net price", async () => {
    const sku = await stocked(BANDRA);
    await openTill(BANDRA);
    const h = hooks(PRIYA);
    const net = Math.round(sku.style.mrp * 90) / 100;
    const res = await h.sell({ storeId: BANDRA, lines: [{ skuId: sku.id, qty: 1 }], tenders: [{ method: "card", amount: net }], customer: { ...MEMBER, member: undefined }, code: "ENZI10" });
    if (!res.ok) throw new Error(res.error);
    expect(res.sale.lines[0].promotionId).toBe("promo-enzi10");
    const ret = await h.ret({ saleId: res.sale.id, lines: [one(sku.id)] });
    if (!ret.ok) throw new Error(ret.error);
    expect(ret.amount).toBe(net);
  });

  it("a guest sale needs a customer; nothing is written until one is given", async () => {
    const { sku, sale, h } = await soldTwo();
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toMatchObject({ ok: false, error: expect.stringContaining("customer") });
    expect(await counts()).toEqual(before);
    const guest = (await customerRepo.list(ALL)).items.find((c) => !c.member)!;
    const res = await h.ret({ saleId: sale.id, customer: guest, lines: [one(sku.id)] });
    expect(res).toMatchObject({ ok: true, ret: { customerId: guest.id } });
  });

  it("later returns of a guest sale go to the customer of the first", async () => {
    const { sku, sale, h } = await soldTwo();
    const [one1, two] = (await customerRepo.list(ALL)).items.filter((c) => !c.member);
    const first = await h.ret({ saleId: sale.id, customer: one1, lines: [one(sku.id)] });
    expect(first).toMatchObject({ ok: true, ret: { customerId: one1.id } });
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, customer: two, lines: [one(sku.id)] })).toEqual({ ok: false, error: `This sale's returns go to ${one1.name ?? one1.phone}` });
    expect(await counts()).toEqual(before);
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toMatchObject({ ok: true, ret: { customerId: one1.id } });
  });

  it("refuses up front when the sale has no invoice", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const { id: _i, createdAt: _c, updatedAt: _u, ...row } = sale;
    const bare = await saleRepo.create({ ...row, number: "BD-R-9999" });
    const before = await counts();
    expect(await h.ret({ saleId: bare.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "This sale has no tax invoice to credit." });
    expect(await counts()).toEqual(before);
  });

  it("a store user cannot return at another store; the founder can", async () => {
    const { sku, sale, h } = await soldTwo(FOUNDER, MEMBER);
    const before = await counts();
    const other = await sessionRepo.create({ storeId: KHAN, openedAt: "x", openedBy: "x", float: 0, status: "open" });
    void other;
    // Priya is Bandra; a sale made at Khan is refused to her
    const khan = { ...sale, id: "khan-sale", storeId: KHAN } as SaleRow;
    await saleRepo.createWithId(khan.id, (({ id: _i, createdAt: _c, updatedAt: _u, ...r }) => r)(khan));
    const refused = await hooks(PRIYA).ret({ saleId: khan.id, lines: [one(sku.id)] });
    expect(refused).toEqual({ ok: false, error: "You can take returns only at your own store" });
    expect(await counts()).toEqual(before);
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toMatchObject({ ok: true });
  });

  it("refuses inspection totals that differ from the pieces, and returns nothing", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [{ ...one(sku.id, 0), reason: "defect" }] })).toMatchObject({ ok: false });
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id, 3)] })).toMatchObject({ ok: false, error: expect.stringContaining("Only 2") });
    expect(await counts()).toEqual(before);
  });

  it("a line with no reason is refused and nothing is written", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [{ skuId: sku.id, ready: 1, rework: 0, rejected: 0 }] })).toEqual({ ok: false, error: "Choose a reason for each item." });
    expect(await counts()).toEqual(before);
  });

  it("writes the received and refund messages for the return, and keeps its credit note id", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const res = await h.ret({ saleId: sale.id, lines: [one(sku.id)] });
    if (!res.ok) throw new Error(res.error);
    const msgs = (await messageRepo.list(ALL)).items.filter((m) => m.refType === "customer-return" && m.refId === res.ret.id);
    expect(msgs.map((m) => m.event).sort()).toEqual(["refund-issued", "return-received"]);
    expect(res.ret.creditNoteId).toBe(res.creditNote.id);
    expect((await customerReturnRepo.get(res.ret.id))?.creditNoteId).toBe(res.creditNote.id);
  });

  it("refuses up front what the credit note would refuse, writing nothing", async () => {
    const { sku, sale, invoice, h } = await soldTwo(PRIYA, MEMBER);
    await issueCreditNote(invoice, invoice.lines.map((l) => ({ skuId: l.skuId, hsn: l.hsn, description: l.description, qty: l.qty, unitPrice: sale.lines[0].unitPrice })), "2026-12-11");
    const before = await counts();
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toMatchObject({ ok: false, error: expect.stringContaining("left to credit") });
    expect(await counts()).toEqual(before);
  });

  it("a double click returns once", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const input = { saleId: sale.id, lines: [one(sku.id)] };
    const before = await counts();
    const [a, b] = await Promise.all([h.ret(input), h.ret(input)]);
    expect(a.ok && b.ok && a.ret.id === b.ret.id).toBe(true);
    const after = await counts();
    expect(after.returns).toBe(before.returns + 1);
    expect(after.notes).toBe(before.notes + 1);
    expect(after.moves).toBe(before.moves + 3); // in, then out of awaiting-inspection and into ready
  });

  it("writes nothing when the ledger refuses", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const before = await counts();
    vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new ValidationError({ _: ["Ledger said no"] }));
    expect(await h.ret({ saleId: sale.id, lines: [one(sku.id)] })).toEqual({ ok: false, error: "Ledger said no" });
    expect(await counts()).toEqual(before);
  });
});

describe("useExchange", () => {
  it("pays a new sale from the refund credit first, then the other tender", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const ret = await h.ret({ saleId: sale.id, lines: [one(sku.id)] });
    if (!ret.ok) throw new Error(ret.error);
    const swapFor = await stocked(BANDRA, 1);
    const price = swapFor.style.memberPrice!;
    const credit0 = (await creditRepo.list(ALL)).items.length;
    const res = await h.swap(ret.ret, { skuId: swapFor.id, qty: 1, method: "cash" });
    if (!res.ok) throw new Error(res.error);
    const spend = res.sale.tenders.find((t) => t.method === "store-credit")!;
    expect(spend.amount).toBe(Math.min(price, ret.amount));
    const rest = Math.round((price - spend.amount) * 100) / 100;
    expect(res.sale.tenders.find((t) => t.method === "cash")?.amount ?? 0).toBe(rest);
    expect((await creditRepo.list(ALL)).items.length).toBe(credit0 + 1);
  });

  it("asks how to pay the rest when the credit does not cover the item", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const ret = await h.ret({ saleId: sale.id, lines: [one(sku.id)] });
    if (!ret.ok) throw new Error(ret.error);
    const res = await h.swap(ret.ret, { skuId: sku.id, qty: 5 });
    expect(res).toEqual({ ok: false, error: "Choose how to pay the rest." });
  });
});

describe("receipt", () => {
  it("shows Return items, then the earlier return and its credit note", async () => {
    const { sku, sale, invoice, h } = await soldTwo(PRIYA, MEMBER);
    const res = await h.ret({ saleId: sale.id, lines: [one(sku.id, 1)] });
    if (!res.ok) throw new Error(res.error);
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    expect(await screen.findByText(/refunded .* as store credit/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: res.creditNote.number })).toBeInTheDocument();
    expect(res.creditNote.originalInvoiceNumber).toBe(invoice.number);
    fireEvent.click(await screen.findByRole("button", { name: "Return items" }));
    expect(await screen.findByText(/1 can be returned/)).toBeInTheDocument();
  });

  it("links each return to its own credit note", async () => {
    const { sku, sale, h } = await soldTwo(PRIYA, MEMBER);
    const a = await h.ret({ saleId: sale.id, lines: [one(sku.id)] });
    const b = await h.ret({ saleId: sale.id, lines: [one(sku.id)] });
    if (!a.ok || !b.ok) throw new Error("returns failed");
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    for (const c of [a.creditNote, b.creditNote]) expect(await screen.findByRole("link", { name: c.number })).toHaveAttribute("href", expect.stringContaining(c.id));
  });

  it("needs a reason chosen in the dialog, then refunds", async () => {
    const { sku, sale } = await soldTwo(PRIYA, MEMBER);
    localStorage.setItem(SESSION_KEY, PRIYA);
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Return items" }));
    fireEvent.change(await screen.findByLabelText(`Ready (${sku.id})`), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Refund as store credit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a reason for each item.");
    expect(await customerReturnRepo.list(ALL)).toMatchObject({ total: 0 });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Reason" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Defect" }));
    fireEvent.click(screen.getByRole("button", { name: "Refund as store credit" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/Refunded .* as store credit/);
    expect((await customerReturnRepo.list(ALL)).items[0].lines[0].reason).toBe("defect");
  });

  it("hides Return items from another store's user", async () => {
    const { sale } = await soldTwo(FOUNDER, MEMBER);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<SaleView id={sale.id} />, { wrapper: AppProviders });
    await screen.findByText(sale.number);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Return items" })).not.toBeInTheDocument());
  });
});
