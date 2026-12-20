// E13.6 edge tests (R7, R8, ADR-181, rulings 2 and 3a): refusal order, the one-paisa boundary, the FX side and the SG book.
import { describe, expect, it } from "vitest";

import type { Book } from "./books";
import type { RateRow } from "./money";
import type { PayableInvoice, PayableNote, RunRef } from "./payables";
import { applyCreditProblem, postCreditSettlement, postRefund, refundProblem, settlesInvoice } from "./vendor-credit";

const fin = { role: "finance" as const };
const founder = { role: "founder" as const };
const books = [{ companyId: "co-sg", currency: "SGD" }] as unknown as Book[];
const inBookOnly = [{ companyId: "co-in", currency: "INR" }] as unknown as Book[];
const names = { supplier: (id: string) => (id === "s1" ? "Supplier One" : "Supplier Two"), po: (id: string) => `PO ${id}`, invoice: (id: string) => (id === "i1" ? "INV-5" : id) };

const inv = (over: Partial<PayableInvoice> = {}): PayableInvoice => ({ id: "i1", number: "INV-5", supplierId: "s1", poId: "po1", dueDate: "2026-12-30", status: "approved", currency: "INR", totalMinor: 100000, ...over });
const note = (over: Partial<PayableNote> = {}): PayableNote => ({ id: "n1", number: "DN-1", supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-01", currency: "INR", totalMinor: 60000, ...over });
const holding = (status: RunRef["status"], over: { invoiceIds?: string[]; creditNoteIds?: string[] } = {}) =>
  ({ status, number: `RUN-${status}`, items: [{ invoiceIds: over.invoiceIds ?? ["zz"], creditNoteIds: over.creditNoteIds ?? ["n1"] }] }) as RunRef;
const why = (c: PayableNote, i: PayableInvoice, credits: PayableNote[] = [c], runs: RunRef[] = [], user: unknown = fin) =>
  applyCreditProblem(c, i, credits, runs, user as never, names);
const cells = (r: ReturnType<typeof postRefund>) => ("drafts" in r ? r.drafts[0]!.lines.map((l) => [l.account, l.debit, l.credit]) : r);
const balanced = (r: ReturnType<typeof postRefund>) => {
  const lines = "drafts" in r ? r.drafts.flatMap((d) => d.lines) : [];
  return lines.reduce((s, l) => s + l.debit, 0) === lines.reduce((s, l) => s + l.credit, 0);
};

describe("R7 refusal order: with several faults the earliest rule speaks", () => {
  it("peels the faults one at a time and each next sentence follows the R7 order", () => {
    const run = holding("draft", { invoiceIds: ["i1"], creditNoteIds: ["n1"] });
    const otherRun = holding("approved", { invoiceIds: ["i1"], creditNoteIds: [] });
    const c = note({ status: "settled", appliedTo: "i9", supplierId: "s2", currency: "EUR", type: "debit-note", totalMinor: 999999 });
    const i = inv({ status: "matched" });
    expect(why(c, i, [c], [run], { role: "auditor" })).toBe("Only finance or the founder can apply a credit.");
    expect(why(c, i, [c], [run])).toBe("DN-1 is not an open credit.");
    const c2 = { ...c, status: "acknowledged" as const };
    expect(why(c2, i, [c2], [run])).toBe("DN-1 is already applied to i9.");
    const c3 = { ...c2, appliedTo: undefined };
    expect(why(c3, i, [c3], [run])).toBe("DN-1 is in payment run RUN-draft.");
    expect(why(c3, i, [c3], [otherRun])).toBe("INV-5 is matched; only an approved invoice takes a credit.");
    expect(why(c3, inv(), [c3], [otherRun])).toBe("INV-5 is already in a payment run.");
    expect(why(c3, inv(), [c3])).toBe("DN-1 is from Supplier Two; INV-5 is from Supplier One.");
    const c4 = { ...c3, supplierId: "s1", type: "advance" as const, poId: "po2" };
    expect(why(c4, inv(), [c4])).toBe("DN-1 is in EUR, INV-5 in INR; nothing is converted.");
    const c5 = { ...c4, currency: "INR" };
    expect(why(c5, inv(), [c5])).toBe("DN-1 is an advance on PO po2; apply it to an invoice of that order.");
    const c6 = { ...c5, poId: "po1" };
    expect(why(c6, inv(), [c6])).toMatch(/^DN-1 \(₹9,999.99\) is more than the ₹1,000.00 left on INV-5\./);
  });

  it("a cancelled run does not hold the credit; a paid run does", () => {
    expect(why(note(), inv(), [note()], [holding("cancelled")])).toBeUndefined();
    expect(why(note(), inv(), [note()], [holding("paid")])).toBe("DN-1 is in payment run RUN-paid.");
    expect(why(note(), inv(), [note()], [holding("file-generated", { invoiceIds: ["i1"], creditNoteIds: [] })])).toBe("INV-5 is already in a payment run.");
  });

  it("an uncredited credit note request is not an open credit; a credited one is", () => {
    expect(why(note({ type: "credit-note-request" }), inv())).toBe("DN-1 is not an open credit.");
    expect(why(note({ type: "credit-note-request", credited: true }), inv())).toBeUndefined();
  });

  it("refuses an empty or unknown user", () => {
    expect(why(note(), inv(), [note()], [], null)).toBe("Only finance or the founder can apply a credit.");
    expect(applyCreditProblem(note(), inv(), [note()], [], undefined, names)).toBe("Only finance or the founder can apply a credit.");
    expect(why(note(), inv(), [note()], [], founder)).toBeUndefined();
  });
});

describe("R7 boundary: exactly what is left versus one paisa more", () => {
  const applied = note({ id: "n0", number: "DN-0", appliedTo: "i1", totalMinor: 40000 });
  it("a credit equal to what is left is allowed and settles the invoice", () => {
    const c = note({ totalMinor: 60000 });
    expect(why(c, inv(), [applied, c])).toBeUndefined();
    expect(settlesInvoice(c, inv(), [applied, c])).toBe(true);
  });
  it("one paisa more is refused with the left amount, one paisa less links without settling", () => {
    const more = note({ totalMinor: 60001 });
    expect(why(more, inv(), [applied, more])).toBe(
      "DN-1 (₹600.01) is more than the ₹600.00 left on INV-5. Apply it to a larger invoice, take it in a payment run with more invoices, or record a refund.",
    );
    const less = note({ totalMinor: 59999 });
    expect(why(less, inv(), [applied, less])).toBeUndefined();
    expect(settlesInvoice(less, inv(), [applied, less])).toBe(false);
  });
  it("an invoice already covered shows ₹0.00 left, never a negative amount", () => {
    const over = note({ id: "n0", number: "DN-0", appliedTo: "i1", totalMinor: 120000 });
    expect(why(note({ totalMinor: 1 }), inv(), [over, note({ totalMinor: 1 })])).toMatch(/more than the ₹0.00 left on INV-5/);
  });
  it("credits applied to another invoice do not count against this one", () => {
    const elsewhere = note({ id: "n0", number: "DN-0", appliedTo: "i2", totalMinor: 90000 });
    expect(why(note(), inv(), [elsewhere, note()])).toBeUndefined();
  });
});

describe("postCreditSettlement: the SG FX pair only", () => {
  const at = { invoice: { id: "inv-a", number: "INV-A" }, date: "2026-12-19", books };
  it("d = +1 paisa is Dr 2000 / Cr 4900 in co-sg with key credit-settlement:<invoiceId>", () => {
    const r = postCreditSettlement({ ...at, invoiceBookedMinor: 777404, creditsBookedMinor: -777403 });
    expect("drafts" in r && r.drafts).toHaveLength(1);
    const d = "drafts" in r ? r.drafts[0]! : undefined;
    expect(d).toMatchObject({ companyId: "co-sg", date: "2026-12-19", source: { type: "credit-settlement", id: "inv-a", key: "credit-settlement:inv-a" } });
    expect(cells(r)).toEqual([["2000", 1, 0], ["4900", 0, 1]]);
  });
  it("d = -1 paisa is Dr 6900 / Cr 2000; d = 0 posts nothing", () => {
    expect(cells(postCreditSettlement({ ...at, invoiceBookedMinor: 777404, creditsBookedMinor: -777405 }))).toEqual([["6900", 1, 0], ["2000", 0, 1]]);
    expect(postCreditSettlement({ ...at, invoiceBookedMinor: 777404, creditsBookedMinor: -777404 })).toEqual({ drafts: [] });
  });
  it("refuses without an SG book, even when only the Indian book exists (ruling 2)", () => {
    expect(postCreditSettlement({ ...at, books: inBookOnly, invoiceBookedMinor: 10, creditsBookedMinor: -5 })).toEqual({ refusal: "There is no book for co-sg." });
  });
});

describe("refundProblem (R8): boundaries and order", () => {
  const today = "2026-12-19";
  const ask = (c: PayableNote, date: string, opts: { posted?: boolean; runs?: RunRef[]; user?: unknown } = {}) =>
    refundProblem(c, date, opts.runs ?? [], (opts.user ?? fin) as never, today, opts.posted ?? true, names);
  it("today is allowed, tomorrow is refused, and an empty or impossible date is refused", () => {
    expect(ask(note(), today)).toBeUndefined();
    expect(ask(note(), "2026-12-20")).toBe("The refund date cannot be after today.");
    expect(ask(note(), "")).toBe("The refund date cannot be after today.");
    expect(ask(note(), "2026-02-30")).toBe("The refund date cannot be after today.");
  });
  it("order: role, open, applied, run, date, posted", () => {
    const run = holding("draft");
    const bad = note({ appliedTo: "i1" });
    expect(ask(note({ status: "settled" }), "2027-01-01", { user: { role: "auditor" }, posted: false })).toBe("Only finance or the founder can record a refund.");
    expect(ask(note({ status: "settled", appliedTo: "i1" }), "2027-01-01", { runs: [run], posted: false })).toBe("DN-1 is not an open credit.");
    expect(ask(bad, "2027-01-01", { runs: [run], posted: false })).toBe("DN-1 is already applied to INV-5.");
    expect(ask(note(), "2027-01-01", { runs: [run], posted: false })).toBe("DN-1 is in payment run RUN-draft.");
    expect(ask(note(), "2027-01-01", { posted: false })).toBe("The refund date cannot be after today.");
    expect(ask(note(), today, { posted: false })).toBe("Post DN-1 first (Money › Overview → Post new events).");
  });
  it("a used or refunded advance (mapped to settled) cannot be refunded again", () => {
    expect(ask(note({ type: "advance", status: "settled", number: "ADV-1" }), today)).toBe("ADV-1 is not an open credit.");
  });
});

describe("postRefund (R8): bank at the refund-date rate, 2000 at the booked value", () => {
  const cnr = { id: "ret-x", number: "CNR-X", currency: "INR", totalMinor: 99120 };
  const sgdInr = (rate: number) => [{ from: "SGD", to: "INR", rate, date: "2026-12-19" }] as unknown as RateRow[];
  it("a worse rate puts the loss on 6900 as a debit, with the INR amount carried on 1100 and 2000", () => {
    const r = postRefund({ credit: cnr, bookedMinor: 1599, date: "2026-12-19", rates: sgdInr(64), books });
    expect(cells(r)).toEqual([["1100", 1549, 0], ["6900", 50, 0], ["2000", 0, 1599]]);
    expect(balanced(r)).toBe(true);
    const lines = "drafts" in r ? r.drafts[0]!.lines : [];
    expect(lines.find((l) => l.account === "1100")).toMatchObject({ fx: { currency: "INR", amount: 99120 } });
    expect(lines.find((l) => l.account === "2000")).toMatchObject({ fx: { currency: "INR", amount: 99120 } });
    expect("drafts" in r && r.drafts[0]).toMatchObject({ companyId: "co-sg", date: "2026-12-19", source: { type: "vendor-refund", id: "ret-x", key: "vendor-refund:ret-x" } });
  });
  it("the R8 worked gain (rate 61.5) balances with 4900 S$0.13", () => {
    const r = postRefund({ credit: cnr, bookedMinor: 1599, date: "2026-12-19", rates: sgdInr(61.5), books });
    expect(cells(r)).toEqual([["1100", 1612, 0], ["2000", 0, 1599], ["4900", 0, 13]]);
    expect(balanced(r)).toBe(true);
  });
  it("an SGD credit needs no rate, carries no fx, and has no FX line", () => {
    const r = postRefund({ credit: { id: "adv-1", number: "ADV-1", currency: "SGD", totalMinor: 144000 }, bookedMinor: 144000, date: "2026-12-19", rates: [], books });
    expect(cells(r)).toEqual([["1100", 144000, 0], ["2000", 0, 144000]]);
    const lines = "drafts" in r ? r.drafts[0]!.lines : [];
    expect(lines.every((l) => !("fx" in l))).toBe(true);
  });
  it("refuses without an SG book (ruling 2: never the Indian book)", () => {
    expect(postRefund({ credit: cnr, bookedMinor: 1599, date: "2026-12-19", rates: sgdInr(62), books: inBookOnly })).toEqual({ refusal: "There is no book for co-sg." });
  });
});
