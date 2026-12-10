import { describe, expect, it } from "vitest";
import { ATTACHMENT_MAX_BYTES, keepsFile } from "./attachment";
import { amendOrder, cancelOrder, lineDifference, lineDifferenceValue, netRate, receivedPct, cancelProblem, lineRemaining, lineSubtotal, poTotals, PurchaseOrderSchema, statusAfterReceipt, type PoLine, type PurchaseOrder } from "./purchase-order";

const line = (over: Partial<PoLine> = {}): PoLine => ({ id: "l1", materialId: "m", qty: 100, uom: "m", rate: 10, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-05", receivedQty: 0, invoicedQty: 0, ...over });
const po = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: "p", createdAt: "t", updatedAt: "t", number: "PO-1", status: "sent", companyId: "co-in", supplierId: "s", deliverToId: "d", currency: "INR", fxRate: 1,
  paymentTerms: "", purpose: "", ownerId: "u", orderDate: "2026-11-14", lines: [line()], charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});
const founder = { id: "usr-sujith", name: "Sujith", role: "founder" as const };
const designer = { id: "usr-kabir", name: "Kabir", role: "designer" as const };
const charges0 = { freight: 0, insurance: 0, duty: 0, other: 0 };

describe("line discount", () => {
  it("applies before tax: qty × rate × (1 − d/100)", () => {
    expect(lineSubtotal(line({ discountPct: 10 }))).toBe(900);
    const t = poTotals({ lines: [line({ discountPct: 10 })], charges: charges0, fxRate: 1 });
    expect(t).toMatchObject({ subtotal: 900, tax: 45, total: 945 });
  });
  it("0 and a missing discount give the old totals; 100 gives nothing", () => {
    const base = poTotals({ lines: [line()], charges: charges0, fxRate: 1 });
    expect(poTotals({ lines: [line({ discountPct: 0 })], charges: charges0, fxRate: 1 })).toEqual(base);
    expect(base.subtotal).toBe(1000);
    expect(poTotals({ lines: [line({ discountPct: 100 })], charges: charges0, fxRate: 1 })).toMatchObject({ subtotal: 0, tax: 0, total: 0 });
  });
  it("rounds to the paisa", () => {
    expect(lineSubtotal(line({ qty: 3, rate: 3.33, discountPct: 12.5 }))).toBe(8.74);
  });
  it("schema accepts 0-100 with at most 2 decimals only", () => {
    const ok = (d: number) => PurchaseOrderSchema.safeParse(po({ lines: [line({ discountPct: d })] })).success;
    expect([ok(0), ok(100), ok(12.25)]).toEqual([true, true, true]);
    expect([ok(-1), ok(100.01), ok(1.005)]).toEqual([false, false, false]);
  });
  it("a discount change on a sent PO is an edit: revision, amendment, and a cut needs no approval", () => {
    const out = amendOrder(po(), { lines: [line({ discountPct: 20 })] }, founder, "t2", []);
    expect(out.revision).toBe(1);
    expect(out.amendments?.[0]).toMatchObject({ field: "Line 1 discount %", from: "0", to: "20" });
    expect(out.status).toBe("sent");
  });
});

describe("cancelOrder", () => {
  it("needs a reason, and a note for Other", () => {
    expect(cancelProblem({})).toBe("Choose a reason");
    expect(cancelProblem({ reason: "other", note: "  " })).toMatch(/note/);
    expect(cancelProblem({ reason: "other", note: "x" })).toBeNull();
    expect(cancelProblem({ reason: "duplicate" })).toBeNull();
    expect(() => cancelOrder(po(), { reason: "other" }, founder, "t")).toThrow();
  });
  it("before any receipt the whole order is cancelled, with reason and history", () => {
    const out = cancelOrder(po(), { reason: "price-changed", note: " too high " }, founder, "t2");
    expect(out.status).toBe("cancelled");
    expect(out.cancellation).toEqual({ reason: "price-changed", note: "too high", by: "Sujith", at: "t2" });
    expect(out.history[0].text).toBe("Cancelled the order: Price changed (too high)");
    expect(out.lines[0].cancelledQty).toBeUndefined();
  });
  it("a pending-approval order can be cancelled", () => {
    expect(cancelOrder(po({ status: "pending-approval" }), { reason: "duplicate" }, founder, "t").status).toBe("cancelled");
  });
  it("after a partial receipt the pending quantity is cancelled and the order closes", () => {
    const p = po({ status: "partly-received", lines: [line({ receivedQty: 40 }), line({ id: "l2", receivedQty: 100 })] });
    const out = cancelOrder(p, { reason: "supplier-cannot-deliver" }, founder, "t2");
    expect(out.status).toBe("closed");
    expect(out.lines.map((l) => [l.receivedQty, l.cancelledQty])).toEqual([[40, 60], [100, 0]]);
    expect(out.lines.every((l) => lineRemaining(l) === 0)).toBe(true);
    expect(out.history[0].text).toMatch(/^Cancelled the rest of the order/);
  });
  it("is refused without the permission or from a status that cannot cancel", () => {
    expect(() => cancelOrder(po(), { reason: "duplicate" }, designer, "t")).toThrow();
    expect(() => cancelOrder(po({ status: "shipped" }), { reason: "duplicate" }, founder, "t")).toThrow();
  });
});

describe("pending quantity", () => {
  it("is ordered − received − cancelled, never below 0", () => {
    expect(lineRemaining(line({ receivedQty: 30, cancelledQty: 20 }))).toBe(50);
    expect(lineRemaining(line({ receivedQty: 100, cancelledQty: 20 }))).toBe(0);
    expect(lineRemaining(line({ receivedQty: 105 }))).toBe(0);
  });
  it("a cancelled line counts as complete for the status after a receipt", () => {
    expect(statusAfterReceipt([line({ receivedQty: 60, cancelledQty: 40 })])).toBe("received");
    expect(statusAfterReceipt([line({ receivedQty: 60 })])).toBe("partly-received");
  });
});

describe("attachment rules", () => {
  it("keeps an image or PDF up to 300 KB", () => {
    expect(keepsFile({ sizeBytes: ATTACHMENT_MAX_BYTES, type: "image/png" })).toBe(true);
    expect(keepsFile({ sizeBytes: 1, type: "application/pdf" })).toBe(true);
  });
  it("keeps only metadata for a larger file or another type", () => {
    expect(keepsFile({ sizeBytes: ATTACHMENT_MAX_BYTES + 1, type: "image/png" })).toBe(false);
    expect(keepsFile({ sizeBytes: 10, type: "text/plain" })).toBe(false);
    expect(keepsFile({ sizeBytes: 10, type: "" })).toBe(false);
  });
});

describe("net rate", () => {
  it("is the rate after discount and values a short or over receipt", () => {
    expect(netRate(line({ discountPct: 10 }))).toBe(9);
    expect(netRate(line())).toBe(10);
    expect(lineRemaining(line({ receivedQty: 80 })) * netRate(line({ discountPct: 10 }))).toBe(180);
    expect(lineDifferenceValue(line({ receivedQty: 110, discountPct: 10 }))).toBe(90);
  });
});

describe("cancelled quantity in difference and received %", () => {
  it("a remainder-cancelled line has no open shortfall; an over-receipt is measured against the kept quantity", () => {
    expect(lineDifference(line({ receivedQty: 40, cancelledQty: 60 }))).toBe(0);
    expect(lineDifference(line({ receivedQty: 40 }))).toBe(-60);
    expect(lineDifference(line({ receivedQty: 90, cancelledQty: 20 }))).toBe(10);
    expect(lineDifferenceValue(line({ receivedQty: 40, cancelledQty: 60 }))).toBe(0);
  });
  it("received % is received over ordered minus cancelled, capped at 100", () => {
    expect(receivedPct({ lines: [line({ receivedQty: 40, cancelledQty: 60 })] })).toBe(100);
    expect(receivedPct({ lines: [line({ receivedQty: 40, cancelledQty: 20 })] })).toBe(50);
    expect(receivedPct({ lines: [line({ receivedQty: 150 })] })).toBe(100);
    expect(receivedPct({ lines: [line({ receivedQty: 0, cancelledQty: 100 })] })).toBe(0);
  });
  it("SVG is never kept as a data URL", () => {
    expect(keepsFile({ sizeBytes: 10, type: "image/svg+xml" })).toBe(false);
    expect(keepsFile({ sizeBytes: 10, type: "image/jpeg" })).toBe(true);
  });
});
