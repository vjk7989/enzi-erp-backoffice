import { describe, expect, it } from "vitest";
import type { PoLine, PurchaseOrder } from "../procurement/purchase-order";
import type { Receipt } from "../procurement/receipt";
import { matchInvoice, type SupplierInvoice } from "../procurement/supplier-invoice";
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
type InvLine = SupplierInvoice["lines"][number];
const il = (poLineId: string, qty: number, rate: number): InvLine => ({ poLineId, materialId: "svc", uom: "pcs", qty, rate }) as InvLine;
const invoice = (lines: InvLine[], over: Partial<SupplierInvoice> = {}): SupplierInvoice =>
  ({ id: "i1", number: "INV-1", poId: "po1", status: "approved", invoiceDate: "2026-11-20", dueDate: "2026-12-20", lines, ...over }) as SupplierInvoice;
const run = (p: PurchaseOrder, i: SupplierInvoice, receipts: Receipt[] = []): PostResult => postSupplierInvoice({ ...env, invoice: i, po: p, match: matchInvoice(p, i), receipts });
const drafts = (r: PostResult): JournalDraft[] => {
  if ("refusal" in r) throw new Error(r.refusal);
  return r.drafts;
};
// The founder expense accounts 6410/6420 live in the seed chart, not the starter one.
const chart = [...STARTER_CHART, { ...STARTER_CHART.find((c) => c.code === "6100")!, code: "6410" }, { ...STARTER_CHART.find((c) => c.code === "6100")!, code: "6420" }];
const valid = (ds: JournalDraft[]) => ds.forEach((d) => expect(validateJournal(d, books.find((b) => b.companyId === d.companyId)!, chart)).toBeUndefined());
const sum = (d: JournalDraft, side: "debit" | "credit", account?: string) => d.lines.filter((l) => !account || l.account === account).reduce((s, l) => s + l[side], 0);
const balanced = (ds: JournalDraft[]) => ds.forEach((d) => expect(sum(d, "debit")).toBe(sum(d, "credit")));
const accounts = (ds: JournalDraft[]) => ds.flatMap((d) => d.lines.map((l) => l.account));

describe("service invoice posting edges (R5)", () => {
  it("worked: 2 done at ₹40,000 is Dr 6410 ₹80,000, Dr 1400 ₹14,400, Cr 2500 ₹94,400, keyed to the invoice", () => {
    const ds = drafts(run(po(), invoice([il("l1", 2, 40000)])));
    const d = ds[0]!;
    expect(d.companyId).toBe("co-in");
    expect(d.source.key).toBe("supplier-invoice:i1:in");
    expect(sum(d, "debit", "6410")).toBe(8000000);
    expect(sum(d, "debit", "1400")).toBe(1440000);
    expect(sum(d, "credit", "2500")).toBe(9440000);
    expect(d.lines.find((l) => l.account === "2500")).toMatchObject({ fx: { currency: "INR", amount: 9440000 } });
    balanced(ds);
    valid(ds);
  });
  it("never posts 2100, 5100, 6900 or 4900, billed above, at or below the order rate", () => {
    for (const rate of [38000, 40000, 42000]) {
      const a = accounts(drafts(run(po(), invoice([il("l1", 2, rate)]))));
      for (const bad of ["2100", "5100", "6900", "4900"]) expect(a, `${rate} ${bad}`).not.toContain(bad);
    }
  });
  it("a 0 % tax service has no 1400 line and still balances", () => {
    const ds = drafts(run(po({ lines: [pl({ taxPct: 0 })] }), invoice([il("l1", 2, 40000)])));
    expect(accounts([ds[0]!])).toEqual(["6410", "2500"]);
    balanced(ds);
    valid(ds);
  });
  it("an INR company billed in SGD: paisa allocation keeps debits equal to the credit in both drafts", () => {
    const p = po({ currency: "SGD", lines: [pl({ rate: 33.33, taxPct: 9 }), pl({ id: "l2", rate: 10.01, taxPct: 18, accountCode: "6420" }), pl({ id: "l3", rate: 0.07, taxPct: 5 })] });
    const ds = drafts(run(p, invoice([il("l1", 3, 33.33), il("l2", 7, 10.01), il("l3", 1, 0.07)])));
    expect(ds).toHaveLength(2);
    const d = ds[0]!;
    expect(sum(d, "debit", "6410") + sum(d, "debit", "6420")).toBe(sum(d, "credit", "2500") - sum(d, "debit", "1400"));
    expect(d.lines.filter((l) => l.account === "6410" || l.account === "6420").map((l) => l.memo)).toEqual(["l1", "l2", "l3"]);
    expect(ds[1]!.companyId).toBe("co-sg");
    balanced(ds);
    valid(ds);
  });
  it("an SG service order in SGD posts one draft to 2000 and balances", () => {
    const p = po({ companyId: "co-sg", currency: "SGD", number: "PO-SG-000009", lines: [pl({ rate: 0.01, taxPct: 9 }), pl({ id: "l2", rate: 19.99, taxPct: 9, accountCode: "6420" })] });
    const ds = drafts(run(p, invoice([il("l1", 1, 0.01), il("l2", 3, 19.99)])));
    expect(ds).toHaveLength(1);
    expect(ds[0]!.lines.at(-1)!.account).toBe("2000");
    balanced(ds);
    valid(ds);
  });
  it("names the PO line number when the second line has no account", () => {
    const p = po({ lines: [pl(), pl({ id: "l2", accountCode: undefined })] });
    expect(run(p, invoice([il("l1", 1, 40000), il("l2", 1, 40000)]))).toEqual({ refusal: "PO-IN-000201 line 2 has no expense account." });
  });
  it("a goods invoice is unchanged next to a service one: GRNI, no expense account, same as an order without a kind", () => {
    const receipt = { id: "r1", number: "GRN-1", status: "posted", poId: "po1", receivedOn: "2026-11-01", lines: [{ poLineId: "l1", materialId: "svc", uom: "pcs", qty: 2, qc: "passed" }] } as Receipt;
    const inv = invoice([il("l1", 2, 40000)]);
    const goods = drafts(run(po({ kind: "goods" }), inv, [receipt]));
    const old = drafts(run(po({ kind: undefined }), inv, [receipt]));
    expect(goods).toEqual(old);
    expect(sum(goods[0]!, "debit", "2100")).toBe(8000000);
    expect(accounts(goods)).not.toContain("6410");
    const service = drafts(run(po(), inv));
    expect(sum(service[0]!, "credit", "2500")).toBe(sum(goods[0]!, "credit", "2500"));
    expect(accounts(service)).not.toContain("2100");
  });
});
