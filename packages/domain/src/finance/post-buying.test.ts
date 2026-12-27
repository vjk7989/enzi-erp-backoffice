import { describe, expect, it } from "vitest";

import type { PurchaseOrder } from "../procurement/purchase-order";
import type { Receipt } from "../procurement/receipt";
import type { ReturnNote } from "../procurement/return-note";
import { matchInvoice, type SupplierInvoice } from "../procurement/supplier-invoice";
import type { Book } from "./books";
import { validateJournal } from "./journal";
import type { LandedCost } from "./landed-cost";
import type { RateRow } from "./money";
import { postDebitNote, postLandedCost, postPayment, postReceipt, postSupplierInvoice, splitLanded, type JournalDraft, type PostResult } from "./post-buying";

const book = (companyId: string, currency: string, confirmed = false): Book => ({
  companyId,
  currency,
  fiscalStartMonth: 4,
  status: "active",
  settings: confirmed ? [{ key: "importIgstRecoverable", value: true, status: "confirmed" }] : [{ key: "importIgstRecoverable", value: true, status: "placeholder" }],
});
const books = [book("co-sg", "SGD"), book("co-in", "INR")];
const rates: RateRow[] = [
  { from: "USD", to: "SGD", date: "2026-11-01", rate: 1.3 },
  { from: "USD", to: "SGD", date: "2026-11-20", rate: 1.4 },
  { from: "INR", to: "SGD", date: "2026-11-01", rate: 0.016 },
  { from: "USD", to: "INR", date: "2026-11-01", rate: 83 },
  { from: "SGD", to: "INR", date: "2026-11-01", rate: 62 },
];
const env = { rates, books };
const garments = new Set(["g1"]);

const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id: "po1", number: "PO-1", companyId: "co-sg", currency: "USD", fxRate: 83,
    lines: [{ id: "l1", materialId: "m1", qty: 100, uom: "m", rate: 10, taxPct: 9, tolerancePct: 0, receivedQty: 100, invoicedQty: 0, dueDate: "2026-12-01" }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    ...over,
  }) as PurchaseOrder;
const receipt = (over: Partial<Receipt> = {}): Receipt =>
  ({ id: "r1", number: "GRN-1", status: "posted", poId: "po1", receivedOn: "2026-11-01", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, qc: "passed" }], ...over }) as Receipt;
const invoice = (over: Partial<SupplierInvoice> = {}): SupplierInvoice =>
  ({ id: "i1", number: "INV-1", poId: "po1", status: "approved", invoiceDate: "2026-11-20", dueDate: "2026-12-20", lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, rate: 10 }], ...over }) as SupplierInvoice;

const drafts = (r: PostResult): JournalDraft[] => {
  if ("refusal" in r) throw new Error(r.refusal);
  return r.drafts;
};
const sum = (d: JournalDraft, side: "debit" | "credit", account?: string) => d.lines.filter((l) => !account || l.account === account).reduce((s, l) => s + l[side], 0);
const bookFor = (d: JournalDraft) => books.find((b) => b.companyId === d.companyId)!;
const valid = (ds: JournalDraft[]) => ds.forEach((d) => expect(validateJournal(d, bookFor(d))).toBeUndefined());

describe("postReceipt", () => {
  it("debits inventory and credits GRNI with the foreign amount kept", () => {
    const [d] = drafts(postReceipt({ ...env, receipt: receipt(), po: po(), garmentIds: garments }));
    expect(d!.source.key).toBe("receipt:r1");
    expect(d!.companyId).toBe("co-sg");
    expect(sum(d!, "debit", "1310")).toBe(130000);
    expect(d!.lines.find((l) => l.account === "2100")).toMatchObject({ credit: 130000, fx: { currency: "USD", amount: 100000 } });
    valid([d!]);
  });
  it("picks the garment account by company", () => {
    const r = receipt({ lines: [{ poLineId: "l1", materialId: "g1", uom: "pcs", qty: 10, qc: "passed" }] });
    expect(sum(drafts(postReceipt({ ...env, receipt: r, po: po(), garmentIds: garments }))[0]!, "debit", "1320")).toBe(13000);
    expect(sum(drafts(postReceipt({ ...env, receipt: r, po: po({ companyId: "co-in" }), garmentIds: garments }))[0]!, "debit", "1300")).toBe(830000);
  });
  it("gives no draft for a zero value and refuses a missing rate", () => {
    expect(drafts(postReceipt({ ...env, receipt: receipt({ lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 0, qc: "passed" }] }), po: po(), garmentIds: garments }))).toEqual([]);
    expect(postReceipt({ ...env, rates: [], receipt: receipt(), po: po(), garmentIds: garments })).toEqual({ refusal: "Add the USD→SGD rate for 2026-11-01" });
    // Wholly damaged: nothing is booked, so the missing rate does not matter.
    expect(postReceipt({ ...env, rates: [], receipt: receipt({ lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 0, damagedQty: 5, qc: "passed" }] }), po: po(), garmentIds: garments })).toEqual({ drafts: [] });
  });
});

describe("postSupplierInvoice", () => {
  const run = (inv = invoice(), p = po(), rcs = [receipt()]) => postSupplierInvoice({ ...env, invoice: inv, po: p, match: matchInvoice(p, inv), receipts: rcs });
  it("books rate drift and price difference on an SG PO", () => {
    const inv = invoice({ lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 100, rate: 11 }] });
    const [d] = drafts(run(inv));
    expect(d!.source.key).toBe("supplier-invoice:i1");
    expect(sum(d!, "debit", "2100")).toBe(130000);
    expect(sum(d!, "debit", "1400")).toBe(Math.round(110000 * 0.09 * 1.4));
    expect(sum(d!, "debit", "5100")).toBe(14000);
    expect(sum(d!, "debit", "6900")).toBe(10000);
    expect(d!.lines.find((l) => l.account === "2000")).toMatchObject({ fx: { currency: "USD" } });
    expect(sum(d!, "debit")).toBe(sum(d!, "credit"));
    valid([d!]);
  });
  it("takes gain as 4900 when the rate falls", () => {
    const r = { ...env, rates: [...rates, { from: "USD", to: "SGD", date: "2026-11-22", rate: 1.2 }] };
    const [d] = drafts(postSupplierInvoice({ ...r, invoice: invoice({ invoiceDate: "2026-11-25" }), po: po(), match: matchInvoice(po(), invoice()), receipts: [receipt()] }));
    expect(sum(d!, "credit", "4900")).toBe(10000);
    valid([d!]);
  });
  it("clears GRNI pro rata for a part invoice and has no drift in one currency", () => {
    const p = po({ currency: "SGD" });
    const inv = invoice({ lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 40, rate: 10 }] });
    const [d] = drafts(run(inv, p));
    expect(sum(d!, "debit", "2100")).toBe(40000);
    expect(d!.lines.some((l) => l.account === "6900" || l.account === "4900" || l.account === "5100")).toBe(false);
    valid([d!]);
  });
  it("on an IN PO posts IN against IC payable and SG IC receivable against AP", () => {
    const p = po({ companyId: "co-in", currency: "INR" });
    const ds = drafts(run(invoice(), p));
    expect(ds.map((d) => d.source.key)).toEqual(["supplier-invoice:i1:in", "supplier-invoice:i1:sg"]);
    const [inD, sgD] = ds;
    const total = sum(inD!, "credit", "2500");
    expect(total).toBe(109000);
    expect(sum(sgD!, "debit", "1250")).toBe(Math.round(total * 0.016));
    expect(sgD!.lines.find((l) => l.account === "2000")).toMatchObject({ fx: { currency: "INR", amount: total } });
    valid(ds);
  });
  it("refuses an unapproved invoice and a missing rate", () => {
    expect("refusal" in run(invoice({ status: "matched" }))).toBe(true);
    expect(postSupplierInvoice({ ...env, rates: [], invoice: invoice(), po: po(), match: matchInvoice(po(), invoice()), receipts: [receipt()] })).toEqual({ refusal: "Add the USD→SGD rate for 2026-11-20" });
  });
});

const note = (over: Partial<ReturnNote> = {}): ReturnNote =>
  ({
    id: "n1", number: "DN-1", type: "debit-note", status: "acknowledged", currency: "USD", fxRate: 83, poId: "po1",
    lines: [
      { poLineId: "l1", materialId: "m1", description: "short", qty: 10, uom: "m", rate: 10, taxPct: 9 },
      { description: "Late delivery penalty: 2 days", qty: 1, uom: "pcs", rate: 50, taxPct: 0 },
    ],
    ...over,
  }) as ReturnNote;

describe("postDebitNote", () => {
  it("SG: Dr AP, Cr 5100 / 4200 / 1400", () => {
    const [d] = drafts(postDebitNote({ ...env, note: note(), po: po(), date: "2026-11-20", garmentIds: garments }));
    expect(d!.source.key).toBe("debit-note:n1");
    expect(sum(d!, "debit", "2000")).toBe(Math.round(15900 * 1.4));
    expect(sum(d!, "credit", "4200")).toBe(7000);
    expect(sum(d!, "credit", "5100")).toBe(14000);
    expect(sum(d!, "credit", "1400")).toBe(1260);
    valid([d!]);
  });
  it("goods return credits inventory; IN PO mirrors through IC", () => {
    const n = note({ type: "goods-return", currency: "INR", lines: [{ poLineId: "l1", materialId: "g1", description: "back", qty: 2, uom: "pcs", rate: 100, taxPct: 0 }] });
    const ds = drafts(postDebitNote({ ...env, note: n, po: po({ companyId: "co-in", currency: "INR" }), date: "2026-11-20", garmentIds: garments }));
    expect(ds.map((d) => d.source.key)).toEqual(["debit-note:n1:in", "debit-note:n1:sg"]);
    expect(sum(ds[0]!, "debit", "2500")).toBe(20000);
    expect(sum(ds[0]!, "credit", "1300")).toBe(20000);
    expect(sum(ds[1]!, "debit", "2000")).toBe(320);
    expect(sum(ds[1]!, "credit", "1250")).toBe(320);
    valid(ds);
  });
  it("sent goods return: stock leaves at cost, a credit above cost goes to 5100, Singapore legs unchanged", () => {
    const n = note({ type: "goods-return", status: "sent", currency: "INR", lines: [{ poLineId: "l1", materialId: "g1", description: "back", qty: 10, uom: "pcs", rate: 105, taxPct: 5 }] });
    const ds = drafts(postDebitNote({ ...env, note: n, po: po({ companyId: "co-in", currency: "INR" }), date: "2026-11-20", garmentIds: garments, costMinor: { "1300": 100000 } }));
    expect(ds[0]!.memo).toBe("DN-1 sent");
    expect(ds[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2500", 110250, 0], ["1400", 0, 5250], ["1300", 0, 100000], ["5100", 0, 5000]]);
    expect(ds[1]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["2000", 1764, 0], ["1250", 0, 1764]]);
    valid(ds);
  });
  it("refuses a raised note and a credit note request", () => {
    expect("refusal" in postDebitNote({ ...env, note: note({ status: "raised" }), po: po(), date: "2026-11-20", garmentIds: garments })).toBe(true);
    expect("refusal" in postDebitNote({ ...env, note: note({ type: "credit-note-request" }), po: po(), date: "2026-11-20", garmentIds: garments })).toBe(true);
  });
});

describe("splitLanded", () => {
  it("divides by pieces held, gone through customs and gone otherwise, to the paisa", () => {
    expect(splitLanded(100_000, 100_000, 70_000, 0)).toEqual({ inventory: 70_000, customs: 0, sold: 30_000 });
    expect(splitLanded(100, 3000, 1000, 1000)).toEqual({ inventory: 34, customs: 33, sold: 33 });
    expect(splitLanded(500, 1000, 2000, 0)).toEqual({ inventory: 500, customs: 0, sold: 0 });
    expect(splitLanded(500, 1000, -5, 9000)).toEqual({ inventory: 0, customs: 500, sold: 0 });
    expect(splitLanded(500, 0, 0, 0)).toEqual({ inventory: 500, customs: 0, sold: 0 });
  });
});

describe("postPayment", () => {
  const pay = (over = {}) => ({ ...env, runId: "run1", supplierId: "s1", payDate: "2026-11-25", currency: "USD", amount: 1000, bookedMinor: 130000, ...over });
  it("takes FX loss to 6900 at the payment-date rate", () => {
    const [d] = drafts(postPayment(pay()));
    expect(d!.source.key).toBe("payment:run1:s1");
    expect(sum(d!, "debit", "2000")).toBe(130000);
    expect(sum(d!, "credit", "1100")).toBe(140000);
    expect(sum(d!, "debit", "6900")).toBe(10000);
    valid([d!]);
  });
  it("has no FX line in the book currency, and 4900 on a gain", () => {
    const [same] = drafts(postPayment(pay({ currency: "SGD", bookedMinor: undefined })));
    expect(same!.lines).toHaveLength(2);
    expect(sum(drafts(postPayment(pay({ bookedMinor: 150000 })))[0]!, "credit", "4900")).toBe(10000);
  });
  it("refuses a missing rate with the pair and date", () => {
    expect(postPayment(pay({ currency: "EUR" }))).toEqual({ refusal: "Add the EUR→SGD rate for 2026-11-25" });
  });
});

describe("postLandedCost", () => {
  const lc = (charges: LandedCost["charges"]): LandedCost => ({ id: "lc1", number: "LC-1", status: "posted", charges }) as LandedCost;
  const c = (kind: LandedCost["charges"][number]["kind"], amount: number, payerCompanyId: string, currency = "INR") => ({ kind, amount, currency, payerCompanyId });
  it("posts each charge in its payer's book", () => {
    const ds = drafts(postLandedCost({ ...env, date: "2026-11-02", lc: lc([c("freight", 500, "co-sg", "USD"), c("duty", 9000, "co-in"), c("import-igst", 1600, "co-in")]) }));
    expect(ds.map((d) => d.source.key)).toEqual(["landed-cost:lc1:co-sg", "landed-cost:lc1:co-in"]);
    const [sg, inD] = ds;
    expect(sg).toMatchObject({ companyId: "co-sg" });
    expect(sum(sg!, "debit", "1320")).toBe(650);
    expect(sum(sg!, "credit", "2150")).toBe(650);
    expect(sg!.placeholder).toBeUndefined();
    expect(sum(inD!, "debit", "1300")).toBe(9000);
    expect(sum(inD!, "credit", "2160")).toBe(10600);
    expect(sum(inD!, "debit", "1410")).toBe(1600);
    expect(inD!.placeholder).toBe(true);
    valid(ds);
  });
  it("drops the placeholder flag once the setting is confirmed", () => {
    const ds = drafts(postLandedCost({ ...env, books: [book("co-sg", "SGD"), book("co-in", "INR", true)], date: "2026-11-02", lc: lc([c("import-igst", 1600, "co-in")]) }));
    expect(ds[0]!.placeholder).toBeUndefined();
  });
  it("books import IGST to inventory when confirmed not recoverable", () => {
    const nr: Book = { ...book("co-in", "INR"), settings: [{ key: "importIgstRecoverable", value: false, status: "confirmed" }] };
    const ds = drafts(postLandedCost({ ...env, books: [book("co-sg", "SGD"), nr], date: "2026-11-02", lc: lc([c("import-igst", 1600, "co-in")]) }));
    expect(sum(ds[0]!, "debit", "1300")).toBe(1600);
    expect(sum(ds[0]!, "debit", "1410")).toBe(0);
    expect(ds[0]!.placeholder).toBeUndefined();
    valid(ds);
  });
  it("refuses a missing rate", () => {
    expect(postLandedCost({ ...env, date: "2026-11-02", lc: lc([c("freight", 500, "co-sg", "EUR")]) })).toEqual({ refusal: "Add the EUR→SGD rate for 2026-11-02" });
  });
});
