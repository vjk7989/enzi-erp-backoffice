import { describe, expect, it } from "vitest";
import type { PoLine, PurchaseOrder } from "../procurement/purchase-order";
import type { InvoiceMatch, SupplierInvoice } from "../procurement/supplier-invoice";
import { STARTER_CHART, type Book } from "./books";
import { validateJournal } from "./journal";
import type { RateRow } from "./money";
import { postSupplierInvoice, type JournalDraft, type PostResult } from "./post-buying";

const book = (companyId: string, currency: string): Book => ({ companyId, currency, fiscalStartMonth: 4, status: "active", settings: [{ key: "importIgstRecoverable", value: true, status: "placeholder" }] });
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [
  { from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 },
  { from: "SGD", to: "INR", date: "2026-11-01", rate: 62 },
];
const env = { rates, books };
const pl = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "svc", qty: 3, uom: "pcs", rate: 40000, taxPct: 18, tolerancePct: 0, receivedQty: 2, invoicedQty: 0, dueDate: "2026-12-01", accountCode: "6410", ...over });
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({ id: "po1", number: "PO-IN-000201", kind: "service", companyId: "co-in", currency: "INR", fxRate: 1, lines: [pl()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, ...over }) as PurchaseOrder;
const invoice = (qty: number, rate: number, over: Partial<SupplierInvoice> = {}): SupplierInvoice =>
  ({ id: "i1", number: "INV-1", poId: "po1", status: "approved", invoiceDate: "2026-11-20", dueDate: "2026-12-20", lines: [{ poLineId: "l1", materialId: "svc", uom: "pcs", qty, rate }], ...over }) as SupplierInvoice;
const match = (n = 1) => ({ lines: Array.from({ length: n }, () => ({ payableQty: 2 })) }) as unknown as InvoiceMatch;
const run = (p: PurchaseOrder, i: SupplierInvoice, e = env): PostResult => postSupplierInvoice({ ...e, invoice: i, po: p, match: match(i.lines.length), receipts: [] });
const drafts = (r: PostResult): JournalDraft[] => {
  if ("refusal" in r) throw new Error(r.refusal);
  return r.drafts;
};
// The founder expense accounts live in the seed chart, not the starter one.
const chart = [...STARTER_CHART, { ...STARTER_CHART.find((c) => c.code === "6100")!, code: "6410" }, { ...STARTER_CHART.find((c) => c.code === "6100")!, code: "6420" }];
const valid = (ds: JournalDraft[]) => ds.forEach((d) => expect(validateJournal(d, books.find((b) => b.companyId === d.companyId)!, chart)).toBeUndefined());
const shape = (d: JournalDraft) => d.lines.map((l) => [l.account, l.debit, l.credit]);

describe("service invoice posting", () => {
  it("posts 2 done at 40,000 to the expense account", () => {
    const ds = drafts(run(po(), invoice(2, 40000)));
    expect(shape(ds[0]!)).toEqual([["6410", 8000000, 0], ["1400", 1440000, 0], ["2500", 0, 9440000]]);
    expect(ds[0]!.lines[0]!.memo).toBe("l1");
    expect(ds[1]!.companyId).toBe("co-sg");
    expect(shape(ds[1]!)).toEqual([["1250", 151040, 0], ["2000", 0, 151040]]);
    valid(ds);
  });
  it("puts the whole billed value on the expense when billed at 42,000", () => {
    const ds = drafts(run(po(), invoice(2, 42000)));
    expect(shape(ds[0]!)).toEqual([["6410", 8400000, 0], ["1400", 1512000, 0], ["2500", 0, 9912000]]);
  });
  it("never uses 2100, 5100 or 6900", () => {
    const accounts = drafts(run(po(), invoice(2, 42000))).flatMap((d) => d.lines.map((l) => l.account));
    for (const a of ["2100", "5100", "6900", "4900"]) expect(accounts).not.toContain(a);
  });
  it("splits over lines with their own accounts and balances", () => {
    const p = po({ lines: [pl(), pl({ id: "l2", accountCode: "6420", taxPct: 5, rate: 333.33 })] });
    const i = invoice(2, 40000, { lines: [{ poLineId: "l1", materialId: "svc", uom: "pcs", qty: 2, rate: 40000 }, { poLineId: "l2", materialId: "svc", uom: "pcs", qty: 3, rate: 333.33 }] as SupplierInvoice["lines"] });
    const ds = drafts(run(p, i));
    const d = ds[0]!;
    expect(d.lines.filter((l) => l.account === "6410" || l.account === "6420")).toHaveLength(2);
    expect(d.lines.reduce((s, l) => s + l.debit, 0)).toBe(d.lines.reduce((s, l) => s + l.credit, 0));
    valid(ds);
  });
  it("balances an SGD service order after allocation", () => {
    const p = po({ companyId: "co-sg", currency: "SGD", lines: [pl({ rate: 33.33, taxPct: 9 }), pl({ id: "l2", rate: 10.01, taxPct: 0, accountCode: "6420" })] });
    const i = invoice(1, 1, { lines: [{ poLineId: "l1", materialId: "svc", uom: "pcs", qty: 3, rate: 33.33 }, { poLineId: "l2", materialId: "svc", uom: "pcs", qty: 7, rate: 10.01 }] as SupplierInvoice["lines"] });
    const ds = drafts(run(p, i));
    expect(ds).toHaveLength(1);
    expect(ds[0]!.lines.at(-1)!.account).toBe("2000");
    expect(ds[0]!.lines.reduce((s, l) => s + l.debit, 0)).toBe(ds[0]!.lines.reduce((s, l) => s + l.credit, 0));
    valid(ds);
  });
  it("gives the sentence for a line without an account", () => {
    expect(run(po({ lines: [pl({ accountCode: undefined })] }), invoice(2, 40000))).toEqual({ refusal: "PO-IN-000201 line 1 has no expense account." });
  });
  it("keeps the unapproved refusal and posts nothing for a zero bill", () => {
    expect(run(po(), invoice(2, 40000, { status: "matched" }))).toEqual({ refusal: "The invoice is not approved yet." });
    expect(drafts(run(po(), invoice(2, 0)))).toEqual([]);
  });
});
