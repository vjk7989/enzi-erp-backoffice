import { describe, expect, it } from "vitest";

import type { ApprovalRule } from "./approvals";
import { ATTACHMENT_MAX_BYTES, AttachmentSchema, keepsFile, type Attachment } from "./attachment";
import {
  CANCEL_REASONS,
  CANCEL_REASON_LABELS,
  PO_STATUSES,
  PurchaseOrderSchema,
  amendOrder,
  attentionKind,
  cancelOrder,
  cancelProblem,
  isCommitted,
  isLate,
  lineDifference,
  lineDifferenceValue,
  lineRemaining,
  lineSubtotal,
  lineTax,
  netRate,
  poTotals,
  receivedPct,
  round2,
  type Actor,
  type PoLine,
  type PoStatus,
  type PurchaseOrder,
} from "./purchase-order";
import { ReceiptSchema, postReceipt, receiptLinesFromPo, receiptProblems, type Receipt } from "./receipt";
import { SupplierInvoiceSchema, type SupplierInvoice } from "./supplier-invoice";

/* Edge cases for SB2.3: line discount, cancellation with a reason, attachments. */

const AT = "2026-12-10T10:00:00.000Z";
const LATER = "2026-12-11T10:00:00.000Z";
const charges0 = { freight: 0, insurance: 0, duty: 0, other: 0 };
const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "m", qty: 100, uom: "m", rate: 10, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-05", receivedQty: 0, invoicedQty: 0, ...over });
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "p", createdAt: "t", updatedAt: "t", number: "PO-1", status: "sent", companyId: "co-in", supplierId: "s", deliverToId: "d", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-11-14", lines: [line()], charges: charges0, notes: "", history: [], ...over,
});
const who = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const founder = who("founder");
const rule = (over: Partial<ApprovalRule>): ApprovalRule => ({ id: "r", createdAt: "t", updatedAt: "t", document: "po", name: "r", minValueInr: 0, levels: ["founder"], active: true, ...over });
const RULES = [rule({ id: "a", minValueInr: 200000, levels: ["founder"] }), rule({ id: "b", minValueInr: 1000000, levels: ["founder", "finance"] })];
const parses = (p: PurchaseOrder) => PurchaseOrderSchema.safeParse(p).success;

describe("edge: discount values", () => {
  it.each([
    [0, true], [0.01, true], [0.29, true], [1.1, true], [33.33, true], [99.99, true], [100, true],
    [0.005, false], [33.333, false], [-0.01, false], [-1, false], [100.01, false], [101, false], [Number.NaN, false], [Number.POSITIVE_INFINITY, false],
  ])("schema: discount %s is accepted = %s", (d, ok) => {
    expect(parses(po({ lines: [line({ discountPct: d })] }))).toBe(ok);
  });

  it("a missing discount and 0 give the same totals as before the feature", () => {
    const lines = [line({ qty: 37, rate: 312.45, taxPct: 12 }), line({ id: "l2", qty: 3, rate: 0.1, taxPct: 5 })];
    const without = poTotals({ lines, charges: charges0, fxRate: 1 });
    const zero = poTotals({ lines: lines.map((l) => ({ ...l, discountPct: 0 })), charges: charges0, fxRate: 1 });
    expect(zero).toEqual(without);
    // qty × rate, unchanged formula
    expect(without.subtotal).toBe(round2(37 * 312.45 + 0.3));
  });

  it("100% leaves the line at 0 net and 0 tax, but charges still count", () => {
    const t = poTotals({ lines: [line({ discountPct: 100, taxPct: 18 })], charges: { ...charges0, freight: 500 }, fxRate: 1 });
    expect(t).toMatchObject({ subtotal: 0, tax: 0, charges: 500, total: 500, totalInr: 500 });
    expect(netRate(line({ discountPct: 100 }))).toBe(0);
  });

  it("33.33% on 3 × ₹100 is ₹200.01 net, and tax is on the net amount", () => {
    const l = line({ qty: 3, rate: 100, taxPct: 18, discountPct: 33.33 });
    expect(lineSubtotal(l)).toBe(200.01);
    expect(lineTax(l)).toBe(36);
  });

  it("tax is never on the gross: 50% off ₹1,000 at 18% is ₹90 tax", () => {
    expect(lineTax(line({ qty: 1, rate: 1000, taxPct: 18, discountPct: 50 }))).toBe(90);
  });

  it("rounding across many lines: every line rounds to the paisa, subtotal is their sum and total adds up exactly", () => {
    const lines = Array.from({ length: 40 }, (_, i) => line({ id: `l${i}`, qty: 1 + (i % 7), rate: 0.15 + i * 0.37, taxPct: [0, 5, 12, 18][i % 4], discountPct: [33.33, 12.5, 0.01, 7.77][i % 4] }));
    const t = poTotals({ lines, charges: { freight: 10.1, insurance: 0.2, duty: 0, other: 0 }, fxRate: 1 });
    expect(t.subtotal).toBe(round2(lines.reduce((s, l) => s + lineSubtotal(l), 0)));
    expect(t.tax).toBe(round2(lines.reduce((s, l) => s + lineTax(l), 0)));
    for (const l of lines) {
      expect(Number.isInteger(Math.round(lineSubtotal(l) * 100))).toBe(true);
      expect(Math.abs(lineSubtotal(l) * 100 - Math.round(lineSubtotal(l) * 100))).toBeLessThan(1e-6);
    }
    expect(t.total).toBe(round2(t.subtotal + t.tax + t.charges));
    // Seven ₹0.15 lines at 33.33% are each ₹0.10, so ₹0.70, not 7 × 0.100005 rounded once.
    const tiny = Array.from({ length: 7 }, (_, i) => line({ id: `t${i}`, qty: 1, rate: 0.15, taxPct: 0, discountPct: 33.33 }));
    expect(poTotals({ lines: tiny, charges: charges0, fxRate: 1 }).subtotal).toBe(0.7);
  });

  it("foreign currency: the discount is applied in the order currency and converted to rupees once", () => {
    const usd = po({ currency: "USD", fxRate: 83.25, lines: [line({ qty: 600, rate: 4.4, taxPct: 0, discountPct: 10 })] });
    const t = poTotals(usd);
    expect(t.subtotal).toBe(2376);
    expect(t.totalInr).toBe(Math.round(2376 * 83.25));
  });
});

describe("edge: a discount and the approval threshold on a sent PO (ADR-033 addendum 1)", () => {
  // ₹1,000 × 250 m = ₹2,50,000, above the ₹2 lakh rule.
  const big = (over: Partial<PoLine> = {}) => line({ qty: 1000, rate: 250, taxPct: 0, dueDate: "2026-12-30", ...over });

  it("downward: a discount that takes the order under ₹2 lakh is a cut: revision, amendment, still sent", () => {
    const sent = po({ lines: [big()], approvedTotalInr: 250000 });
    const out = amendOrder(sent, { lines: [big({ discountPct: 30 })] }, founder, AT, RULES);
    expect(out.status).toBe("sent");
    expect(out.revision).toBe(1);
    expect(out.amendments).toEqual([expect.objectContaining({ version: 1, field: "Line 1 discount %", from: "0", to: "30" })]);
    expect(poTotals(out).totalInr).toBe(175000);
  });

  it("upward: removing the discount takes the order over ₹2 lakh and back to approval", () => {
    const sent = po({ lines: [big({ discountPct: 30 })], approvedTotalInr: 175000 });
    const out = amendOrder(sent, { lines: [big()] }, founder, AT, RULES);
    expect(out.status).toBe("pending-approval");
    expect(out.approval?.levels.map((l) => l.role)).toEqual(["founder"]);
    expect(out.amendments?.[0]).toMatchObject({ field: "Line 1 discount %", from: "30", to: "0" });
  });

  it("upward but still under the last approved total: no re-approval", () => {
    const sent = po({ lines: [big({ discountPct: 50 })], approvedTotalInr: 250000 });
    const out = amendOrder(sent, { lines: [big({ discountPct: 20 })] }, founder, AT, RULES);
    expect(poTotals(out).totalInr).toBe(200000);
    expect(out.status).toBe("sent");
    expect(out.revision).toBe(1);
  });

  it("upward past the second threshold needs both levels", () => {
    const l = (d: number) => line({ qty: 1000, rate: 1200, taxPct: 0, discountPct: d });
    const sent = po({ lines: [l(50)], approvedTotalInr: 600000 });
    const out = amendOrder(sent, { lines: [l(10)] }, founder, AT, RULES);
    expect(out.status).toBe("pending-approval");
    expect(out.approval?.levels.map((x) => x.role)).toEqual(["founder", "finance"]);
  });

  it("foreign currency: a discount cut decided in rupees at the order's rate", () => {
    const l = (d?: number) => line({ qty: 1000, rate: 3, taxPct: 0, ...(d === undefined ? {} : { discountPct: d }) });
    // $3,000 × 83 = ₹2,49,000 → at 25% off ₹1,86,750
    const sent = po({ currency: "USD", fxRate: 83, lines: [l(25)], approvedTotalInr: 186750 });
    expect(amendOrder(sent, { lines: [l()] }, founder, AT, RULES).status).toBe("pending-approval");
    expect(amendOrder(sent, { lines: [l(30)] }, founder, AT, RULES).status).toBe("sent");
  });

  it("confirmed: a discount change bumps the revision only, never approval", () => {
    const conf = po({ status: "confirmed", lines: [big({ discountPct: 30 })], approvedTotalInr: 175000 });
    const out = amendOrder(conf, { lines: [big()] }, founder, AT, RULES);
    expect(out.status).toBe("confirmed");
    expect(out.revision).toBe(1);
    expect(out.amendments?.[0].field).toBe("Line 1 discount %");
  });

  it("draft: a discount change is a plain change, no revision or amendment", () => {
    const out = amendOrder(po({ status: "draft" }), { lines: [line({ discountPct: 5 })] }, founder, AT, RULES);
    expect(out.revision).toBeUndefined();
    expect(out.amendments).toBeUndefined();
    expect(out.history[0].text).toBe("Changed the order");
  });

  it("missing → 0 is not a change: no amendment and no revision", () => {
    const out = amendOrder(po(), { lines: [line({ discountPct: 0 })] }, founder, AT, RULES);
    expect(out.amendments).toBeUndefined();
    expect(out.revision).toBeUndefined();
  });

  it("the second line's discount is logged as Line 2, with rate and discount as separate amendments", () => {
    const sent = po({ lines: [line(), line({ id: "l2" })] });
    const out = amendOrder(sent, { lines: [line(), line({ id: "l2", rate: 11, discountPct: 12.5 })] }, founder, AT, RULES);
    expect(out.amendments?.map((a) => [a.field, a.from, a.to])).toEqual([
      ["Line 2 rate", "10", "11"],
      ["Line 2 discount %", "0", "12.5"],
    ]);
  });
});

describe("edge: net rate values shortfalls and overs", () => {
  it("credit-note short value on a discounted line uses the net rate", () => {
    const l = line({ qty: 1200, rate: 312, receivedQty: 1080, discountPct: 10 });
    expect(round2(lineRemaining(l) * netRate(l))).toBe(33696);
    expect(lineDifferenceValue(l)).toBe(-33696);
  });
  it("33.33% net rate values a 3-unit short to the paisa", () => {
    const l = line({ qty: 10, rate: 100, receivedQty: 7, discountPct: 33.33 });
    expect(round2(lineRemaining(l) * netRate(l))).toBe(200.01);
  });
  it("a cancelled remainder leaves nothing to claim", () => {
    const l = line({ qty: 100, receivedQty: 40, cancelledQty: 60, discountPct: 10 });
    expect(lineRemaining(l) * netRate(l)).toBe(0);
  });
});

describe("edge: cancelling at every status", () => {
  const cancelsWhole: PoStatus[] = ["draft", "pending-approval", "sent", "confirmed"];
  // A goods order never reaches materials-issued, and its table gives it no way out: cancelling there is refused.
  const refused: PoStatus[] = ["materials-issued", "in-production", "shipped", "received", "closed", "cancelled"];

  it("every status is covered by one of the lists", () => {
    expect([...cancelsWhole, "partly-received", ...refused].sort()).toEqual([...PO_STATUSES].sort());
  });

  it.each(cancelsWhole)("%s → cancelled with the reason stored", (status) => {
    const out = cancelOrder(po({ status }), { reason: "duplicate" }, founder, AT);
    expect(out.status).toBe("cancelled");
    expect(out.cancellation).toEqual({ reason: "duplicate", by: "founder", at: AT });
    expect(out.history[0]).toEqual({ at: AT, by: "founder", text: "Cancelled the order: Duplicate" });
    expect(parses(out)).toBe(true);
  });

  it("partly-received → closed, with pending cancelled per line", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 40 })] }), { reason: "price-changed" }, founder, AT);
    expect(out.status).toBe("closed");
    expect(out.lines[0].cancelledQty).toBe(60);
    expect(out.history[0].text).toBe("Cancelled the rest of the order: Price changed");
  });

  it.each(refused)("%s is refused and nothing is stored", (status) => {
    const before = po({ status });
    expect(() => cancelOrder(before, { reason: "duplicate" }, founder, AT)).toThrow(/Cannot move/);
    expect(before.cancellation).toBeUndefined();
  });

  it("a double cancel is refused and keeps the first reason", () => {
    const once = cancelOrder(po(), { reason: "price-changed" }, founder, AT);
    expect(() => cancelOrder(once, { reason: "duplicate" }, founder, LATER)).toThrow();
    expect(once.cancellation?.reason).toBe("price-changed");
  });

  it("cancelling the remainder twice is refused: the order is closed", () => {
    const once = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 40 })] }), { reason: "duplicate" }, founder, AT);
    expect(() => cancelOrder(once, { reason: "duplicate" }, founder, LATER)).toThrow();
  });

  it("does not change the order it was given", () => {
    const before = po({ status: "partly-received", lines: [line({ receivedQty: 40 })] });
    const snapshot = JSON.stringify(before);
    cancelOrder(before, { reason: "duplicate" }, founder, AT);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it.each(["designer", "qc", "finance", "warehouse", "store", "auditor"] as const)("%s cannot cancel", (role) => {
    expect(() => cancelOrder(po(), { reason: "duplicate" }, who(role), AT)).toThrow();
  });

  it("sourcing can cancel", () => {
    expect(cancelOrder(po(), { reason: "duplicate" }, who("sourcing"), AT).status).toBe("cancelled");
  });

  it("a cancelled pending-approval order is not committed and not late", () => {
    const out = cancelOrder(po({ status: "pending-approval", lines: [line({ dueDate: "2026-01-01" })] }), { reason: "placed-by-mistake" }, founder, AT);
    expect(isCommitted(out)).toBe(false);
    expect(isLate(out, "2026-12-10")).toBe(false);
  });
});

describe("edge: cancellation reasons and notes", () => {
  it.each(CANCEL_REASONS)("%s: history uses the label and the record parses", (reason) => {
    const out = cancelOrder(po(), { reason, note: "n" }, founder, AT);
    expect(out.history[0].text).toBe(`Cancelled the order: ${CANCEL_REASON_LABELS[reason]} (n)`);
    expect(parses(out)).toBe(true);
  });

  it("labels are the five the spec names", () => {
    expect(CANCEL_REASONS.map((r) => CANCEL_REASON_LABELS[r])).toEqual(["Supplier can't deliver", "Price changed", "Order placed by mistake", "Duplicate", "Other"]);
  });

  it("a whitespace note on a non-Other reason is dropped: no '()' and no note stored", () => {
    const out = cancelOrder(po(), { reason: "duplicate", note: "   " }, founder, AT);
    expect(out.history[0].text).toBe("Cancelled the order: Duplicate");
    expect(out.cancellation).not.toHaveProperty("note");
  });

  it("Other with an empty, missing or blank note is refused; a padded note is trimmed", () => {
    expect(cancelProblem({ reason: "other" })).toBe("Add a note when the reason is Other");
    expect(cancelProblem({ reason: "other", note: "" })).toBe("Add a note when the reason is Other");
    expect(cancelProblem({ reason: "other", note: "\n\t " })).toBe("Add a note when the reason is Other");
    expect(() => cancelOrder(po(), { reason: "other", note: " " }, founder, AT)).toThrow("Add a note when the reason is Other");
    const out = cancelOrder(po(), { reason: "other", note: "  Style dropped \n" }, founder, AT);
    expect(out.cancellation?.note).toBe("Style dropped");
    expect(out.history[0].text).toBe("Cancelled the order: Other (Style dropped)");
  });

  it("the remainder history carries the note too", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 1 })] }), { reason: "other", note: "Mill closed" }, founder, AT);
    expect(out.history[0].text).toBe("Cancelled the rest of the order: Other (Mill closed)");
  });

  it("a cancellation with an unknown reason does not parse", () => {
    expect(parses(po({ cancellation: { reason: "bored" as never, by: "x", at: AT } }))).toBe(false);
    expect(parses(po({ cancellation: { reason: "duplicate", by: "x", at: AT } }))).toBe(true);
  });
});

describe("edge: cancelling the remainder, quantities", () => {
  it("fractional quantities round to 2 decimals", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ qty: 10.5, receivedQty: 3.33 })] }), { reason: "duplicate" }, founder, AT);
    expect(out.lines[0].cancelledQty).toBe(7.17);
    expect(lineRemaining(out.lines[0])).toBe(0);
  });

  it("an over-received line gets 0 cancelled, never a negative quantity", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 104 }), line({ id: "l2", receivedQty: 10 })] }), { reason: "duplicate" }, founder, AT);
    expect(out.lines.map((l) => l.cancelledQty)).toEqual([0, 90]);
    expect(parses(out)).toBe(true);
  });

  it("an earlier cancelled quantity is kept and added to", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 30, cancelledQty: 20 })] }), { reason: "duplicate" }, founder, AT);
    expect(out.lines[0].cancelledQty).toBe(70);
    expect(out.lines[0].receivedQty).toBe(30);
  });

  it("nothing pending: every line gets 0 cancelled and the order still closes", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 100 }), line({ id: "l2", receivedQty: 50, cancelledQty: 50 })] }), { reason: "duplicate" }, founder, AT);
    expect(out.status).toBe("closed");
    expect(out.lines.map((l) => l.cancelledQty)).toEqual([0, 50]);
  });

  it("the remainder is no longer short, over or late", () => {
    const out = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 40, dueDate: "2026-01-01" })] }), { reason: "duplicate" }, founder, AT);
    expect(attentionKind(out, "2026-12-10")).toBeNull();
    expect(isLate(out, "2026-12-10")).toBe(false);
  });

  it("pending ignores a negative-looking cancelled quantity: schema refuses it", () => {
    expect(parses(po({ lines: [line({ cancelledQty: -1 })] }))).toBe(false);
    expect(parses(po({ lines: [line({ cancelledQty: 0 })] }))).toBe(true);
  });
});

describe("edge: difference and received % count the cancelled quantity", () => {
  const closed = () => cancelOrder(po({ status: "partly-received", lines: [line({ qty: 1200, rate: 312, receivedQty: 1080 })] }), { reason: "duplicate" }, founder, AT);

  it("PO-IN-000212 shape after Cancel the remainder: difference 0, value 0, 100% received", () => {
    const out = closed();
    expect(lineDifference(out.lines[0])).toBe(0);
    expect(lineDifferenceValue(out.lines[0])).toBe(0);
    expect(receivedPct(out)).toBe(100);
  });

  it("before the cancel the shortfall still shows: −120 and 90%", () => {
    const l = line({ qty: 1200, rate: 312, receivedQty: 1080 });
    expect(lineDifference(l)).toBe(-120);
    expect(lineDifferenceValue(l)).toBe(-37440);
    expect(receivedPct({ lines: [l] })).toBe(90);
  });

  it("an over-receipt with a cancelled part is still an over, and % is capped at 100", () => {
    const l = line({ qty: 100, receivedQty: 50, cancelledQty: 40 });
    expect(lineDifference(l)).toBe(-10);
    const over = line({ qty: 100, receivedQty: 70, cancelledQty: 40 });
    expect(lineDifference(over)).toBe(10);
    expect(receivedPct({ lines: [over] })).toBe(100);
  });

  it("all cancelled, nothing received: 0%, never NaN; an old line without cancelledQty is unchanged", () => {
    expect(receivedPct({ lines: [line({ cancelledQty: 100 })] })).toBe(0);
    expect(receivedPct({ lines: [line({ receivedQty: 25 })] })).toBe(25);
    expect(lineDifference(line({ receivedQty: 25 }))).toBe(-75);
  });

  it("two lines: % is weighted by what is still owed after cancelling", () => {
    // 3,000 of 6,000 in + 3,000 cancelled; 0 of 3,000 in → (3000 + 0) / (3000 + 3000) = 50%
    expect(receivedPct({ lines: [line({ qty: 6000, receivedQty: 3000, cancelledQty: 3000 }), line({ id: "l2", qty: 3000 })] })).toBe(50);
  });
});

describe("edge: a receipt after a cancellation", () => {
  const warehouse = who("warehouse");
  const rc = (poLineId: string, qty: number): Receipt => ({
    id: "r1", createdAt: "t", updatedAt: "t", number: "GRN-1", status: "draft", poId: "p", locationId: "loc", receivedOn: "2026-12-10", receivedBy: "w", notes: "",
    lines: [{ poLineId, materialId: "m", uom: "m", qty, qc: "awaiting-inspection" }], history: [],
  });

  it("a remainder-cancelled order offers no receipt lines and refuses a delivery", () => {
    const closed = cancelOrder(po({ status: "partly-received", lines: [line({ receivedQty: 40 })] }), { reason: "duplicate" }, founder, AT);
    expect(receiptLinesFromPo(closed)).toEqual([]);
    expect(receiptProblems(rc("l1", 60), closed, warehouse)).toEqual(["PO-1 is closed, so it cannot take a delivery."]);
    expect(() => postReceipt(rc("l1", 60), closed, warehouse, LATER)).toThrow(/closed/);
  });

  it("a receipt drafted before the cancel cannot be posted after it", () => {
    const open = po({ status: "partly-received", lines: [line({ receivedQty: 40 })] });
    const draft = rc("l1", receiptLinesFromPo(open)[0].qty);
    expect(draft.lines[0].qty).toBe(60);
    const closed = cancelOrder(open, { reason: "duplicate" }, founder, AT);
    expect(() => postReceipt(draft, closed, warehouse, LATER)).toThrow();
  });

  it("a fully cancelled order refuses a delivery", () => {
    const out = cancelOrder(po({ status: "confirmed" }), { reason: "duplicate" }, founder, AT);
    expect(receiptProblems(rc("l1", 1), out, warehouse)[0]).toMatch(/cancelled, so it cannot take a delivery/);
  });

  it("receipt lines prefill the pending quantity net of what is cancelled", () => {
    expect(receiptLinesFromPo(po({ lines: [line({ receivedQty: 30, cancelledQty: 20 }), line({ id: "l2", receivedQty: 50, cancelledQty: 50 })] })).map((l) => [l.poLineId, l.qty])).toEqual([["l1", 50]]);
  });
});

describe("edge: attachments", () => {
  const att = (over: Partial<Attachment> = {}): Attachment => ({ id: "a1", name: "po.pdf", sizeBytes: 10, type: "application/pdf", addedBy: "Aditi", addedAt: AT, ...over });

  it("the limit is 300 KB = 307,200 bytes, inclusive", () => {
    expect(ATTACHMENT_MAX_BYTES).toBe(307200);
    expect(keepsFile({ sizeBytes: 307200, type: "application/pdf" })).toBe(true);
    expect(keepsFile({ sizeBytes: 307201, type: "application/pdf" })).toBe(false);
    expect(keepsFile({ sizeBytes: 307199, type: "image/jpeg" })).toBe(true);
  });

  it.each([
    ["image/svg+xml", false],
    ["image/webp", true],
    ["application/pdf", true],
    ["", false],
    ["application/x-pdf", false],
    ["application/pdfx", false],
    ["text/html", false],
    ["application/zip", false],
    ["imagex/png", false],
  ])("type %j keeps the file = %s", (type, ok) => {
    expect(keepsFile({ sizeBytes: 100, type })).toBe(ok);
  });

  it("a 0-byte image keeps a (tiny) file; a 0-byte text file keeps details only", () => {
    expect(keepsFile({ sizeBytes: 0, type: "image/png" })).toBe(true);
    expect(keepsFile({ sizeBytes: 0, type: "text/plain" })).toBe(false);
  });

  it("schema: whole non-negative bytes, a name and an id; data URL and type may be empty", () => {
    const ok = (a: Attachment) => AttachmentSchema.safeParse(a).success;
    expect(ok(att())).toBe(true);
    expect(ok(att({ sizeBytes: 0, type: "" }))).toBe(true);
    expect(ok(att({ dataUrl: "data:application/pdf;base64,QQ==" }))).toBe(true);
    expect(ok(att({ sizeBytes: -1 }))).toBe(false);
    expect(ok(att({ sizeBytes: 1.5 }))).toBe(false);
    expect(ok(att({ name: "" }))).toBe(false);
    expect(ok(att({ id: "" }))).toBe(false);
  });

  it("duplicate names and many files are fine on a PO, a receipt and an invoice", () => {
    const many = Array.from({ length: 50 }, (_, i) => att({ id: `a${i}`, name: i < 2 ? "same.pdf" : `f${i}.pdf` }));
    expect(parses(po({ attachments: many }))).toBe(true);
    const receipt: Receipt = {
      id: "r1", createdAt: "t", updatedAt: "t", number: "GRN-1", status: "draft", poId: "p", locationId: "loc", receivedOn: "2026-12-10", receivedBy: "w", notes: "",
      lines: [{ poLineId: "l1", materialId: "m", uom: "m", qty: 1, qc: "awaiting-inspection" }], history: [],
    };
    expect(ReceiptSchema.safeParse(receipt).success).toBe(true);
    expect(ReceiptSchema.safeParse({ ...receipt, attachments: many }).success).toBe(true);
    expect(ReceiptSchema.safeParse({ ...receipt, attachments: [att({ sizeBytes: -5 })] }).success).toBe(false);
    const invoice: SupplierInvoice = {
      id: "i1", createdAt: "t", updatedAt: "t", number: "INV-1", supplierRef: "S-1", poId: "p", supplierId: "s", invoiceDate: "2026-12-04", dueDate: "2027-01-18", status: "draft",
      lines: [{ poLineId: "l1", materialId: "m", uom: "m", qty: 1, rate: 1 }], history: [],
    };
    expect(SupplierInvoiceSchema.safeParse(invoice).success).toBe(true);
    expect(SupplierInvoiceSchema.safeParse({ ...invoice, attachments: many }).success).toBe(true);
  });
});

describe("edge: an old record without the new fields", () => {
  it("parses, totals as before, has nothing pending cancelled and can be cancelled", () => {
    const old = po({ status: "partly-received", lines: [line({ receivedQty: 25 })] });
    expect(old.lines[0]).not.toHaveProperty("discountPct");
    expect(old.lines[0]).not.toHaveProperty("cancelledQty");
    expect(parses(old)).toBe(true);
    expect(poTotals(old).subtotal).toBe(1000);
    expect(lineRemaining(old.lines[0])).toBe(75);
    expect(cancelOrder(old, { reason: "duplicate" }, founder, AT).lines[0].cancelledQty).toBe(75);
  });
});
