import { describe, expect, it } from "vitest";

import type { Book } from "./books";
import type { RateRow } from "./money";
import type { PayableInvoice, PayableNote, RunRef } from "./payables";
import { applyCreditProblem, postCreditSettlement, postRefund, refundProblem, settlesInvoice } from "./vendor-credit";

const fin = { role: "finance" as const };
const inv = (over: Partial<PayableInvoice> = {}): PayableInvoice => ({ id: "i1", number: "INV-5", supplierId: "s1", poId: "po1", dueDate: "2026-12-30", status: "approved", currency: "INR", totalMinor: 48510000, ...over });
const dn = (over: Partial<PayableNote> = {}): PayableNote => ({ id: "n1", number: "DN-1", supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: "2026-12-01", currency: "INR", totalMinor: 19530000, ...over });
const run = (over: Partial<RunRef> & { number?: string } = {}): RunRef => ({ status: "draft", items: [{ invoiceIds: ["z"], creditNoteIds: ["n1"] }], ...over });
const names = { supplier: (id: string) => (id === "s1" ? "Shree" : "Metro"), po: () => "PO-IN-1", invoice: (id: string) => (id === "i1" ? "INV-5" : id) };
const why = (c: PayableNote, i: PayableInvoice, credits: PayableNote[] = [c], runs: RunRef[] = [], user = fin) => applyCreditProblem(c, i, credits, runs, user, names);
const books = [{ companyId: "co-sg", currency: "SGD" }] as unknown as Book[];

describe("applyCreditProblem (R7), in rule order", () => {
  it("allows DN-1 on INV-5", () => expect(why(dn(), inv())).toBeUndefined());
  it("refuses without payment.prepare", () => expect(why(dn(), inv(), [dn()], [], { role: "sourcing" as never })).toBe("Only finance or the founder can apply a credit."));
  it("refuses a settled credit, an applied one and one held by a run", () => {
    expect(why(dn({ status: "settled" }), inv())).toBe("DN-1 is not an open credit.");
    expect(why(dn({ appliedTo: "i1" }), inv())).toBe("DN-1 is already applied to INV-5.");
    expect(why(dn(), inv(), [dn()], [{ ...run(), number: "PMT-SG-0001" } as RunRef])).toBe("DN-1 is in payment run PMT-SG-0001.");
  });
  it("refuses an invoice that is not approved or is in a run", () => {
    expect(why(dn(), inv({ status: "matched" }))).toBe("INV-5 is matched; only an approved invoice takes a credit.");
    expect(why(dn(), inv(), [dn()], [run({ items: [{ invoiceIds: ["i1"], creditNoteIds: [] }] })])).toBe("INV-5 is already in a payment run.");
  });
  it("refuses another supplier, another currency and an advance on another order", () => {
    expect(why(dn({ supplierId: "s2" }), inv())).toBe("DN-1 is from Metro; INV-5 is from Shree.");
    expect(why(dn({ currency: "SGD" }), inv())).toBe("DN-1 is in SGD, INV-5 in INR; nothing is converted.");
    expect(why(dn({ type: "advance", poId: "po2" }), inv())).toBe("DN-1 is an advance on PO-IN-1; apply it to an invoice of that order.");
    expect(why(dn({ type: "advance", poId: "po1" }), inv())).toBeUndefined();
  });
  it("refuses a credit larger than what is left, counting what is already applied", () => {
    expect(why(dn(), inv({ totalMinor: 2378880 }))).toBe("DN-1 (₹1,95,300.00) is more than the ₹23,788.80 left on INV-5. Apply it to a larger invoice, take it in a payment run with more invoices, or record a refund.");
    const other = dn({ id: "n2", number: "DN-2", appliedTo: "i1", totalMinor: 30000000 });
    expect(why(dn(), inv(), [dn(), other])).toMatch(/more than the ₹1,85,100.00 left/);
  });
  it("sees a full settlement only when the credits cover the invoice exactly", () => {
    expect(settlesInvoice(dn({ totalMinor: 48510000 }), inv(), [])).toBe(true);
    expect(settlesInvoice(dn(), inv(), [])).toBe(false);
    expect(settlesInvoice(dn({ totalMinor: 18510000 }), inv(), [dn({ id: "n2", appliedTo: "i1", totalMinor: 30000000 })])).toBe(true);
  });
});

describe("postCreditSettlement", () => {
  const at = { invoice: { id: "i1", number: "INV-5" }, date: "2026-12-19", books };
  it("posts nothing when the book values agree", () => expect(postCreditSettlement({ ...at, invoiceBookedMinor: 1000, creditsBookedMinor: -1000 })).toEqual({ drafts: [] }));
  it("d > 0 is Dr 2000 / Cr 4900", () => {
    const r = postCreditSettlement({ ...at, invoiceBookedMinor: 1000, creditsBookedMinor: -990 });
    expect("drafts" in r && r.drafts[0]!.lines).toEqual([{ account: "2000", debit: 10, credit: 0 }, { account: "4900", debit: 0, credit: 10 }]);
    expect("drafts" in r && r.drafts[0]!.source.key).toBe("credit-settlement:i1");
  });
  it("d < 0 is Dr 6900 / Cr 2000", () => {
    const r = postCreditSettlement({ ...at, invoiceBookedMinor: 1000, creditsBookedMinor: -1010 });
    expect("drafts" in r && r.drafts[0]!.lines).toEqual([{ account: "6900", debit: 10, credit: 0 }, { account: "2000", debit: 0, credit: 10 }]);
  });
});

describe("refundProblem and postRefund (R8)", () => {
  const ask = (c: PayableNote, date = "2026-12-19", posted = true, runs: RunRef[] = []) => refundProblem(c, date, runs, fin, "2026-12-19", posted, names);
  it("allows a posted open credit today", () => expect(ask(dn())).toBeUndefined());
  it("refuses a future date, an applied credit, a held credit and an unposted one", () => {
    expect(ask(dn(), "2026-12-20")).toBe("The refund date cannot be after today.");
    expect(ask(dn({ appliedTo: "i1" }))).toBe("DN-1 is already applied to INV-5.");
    expect(ask(dn(), "2026-12-19", true, [run()])).toMatch(/^DN-1 is in payment run/);
    expect(ask(dn(), "2026-12-19", false)).toBe("Post DN-1 first (Money › Overview → Post new events).");
    expect(refundProblem(dn(), "2026-12-19", [], { role: "sourcing" as never }, "2026-12-19", true)).toBe("Only finance or the founder can record a refund.");
  });
  const cnr = { id: "n1", number: "CNR-1", currency: "INR", totalMinor: 99120 };
  it("same rate: Dr 1100 / Cr 2000 only", () => {
    const r = postRefund({ credit: cnr, bookedMinor: 1599, date: "2026-12-19", rates: [{ from: "INR", to: "SGD", rate: 0.01613, date: "2026-12-19" }] as unknown as RateRow[], books });
    const lines = "drafts" in r ? r.drafts[0]!.lines : [];
    expect(lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1100", 1599, 0], ["2000", 0, 1599]]);
  });
  it("a better rate credits 4900 and a worse one debits 6900", () => {
    const at = (rate: number) => postRefund({ credit: cnr, bookedMinor: 1599, date: "2026-12-19", rates: [{ from: "SGD", to: "INR", rate, date: "2026-12-19" }] as unknown as RateRow[], books });
    const gain = at(61.5);
    expect("drafts" in gain && gain.drafts[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["1100", 1612, 0], ["2000", 0, 1599], ["4900", 0, 13]]);
    const loss = at(64);
    expect("drafts" in loss && loss.drafts[0]!.lines.some((l) => l.account === "6900")).toBe(true);
  });
  it("asks for a missing rate", () => expect(postRefund({ credit: cnr, bookedMinor: 1599, date: "2026-12-19", rates: [], books })).toEqual({ refusal: "Add the INR→SGD rate for 2026-12-19" }));
});
