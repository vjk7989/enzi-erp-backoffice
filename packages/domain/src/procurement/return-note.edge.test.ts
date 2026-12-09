import { describe, expect, it } from "vitest";
import type { UserRole } from "../masters";
import type { PurchaseOrder } from "./purchase-order";
import type { Receipt } from "./receipt";
import type { Actor } from "./requisition";
import {
  ReturnLineSchema,
  ReturnNoteSchema,
  acknowledgeReturn,
  availableQty,
  canRaiseReturn,
  canSettleReturn,
  nextReturnNumber,
  prefillLines,
  raisedHistory,
  returnLineTax,
  returnProblems,
  returnTotals,
  settleReturn,
  type ReturnLine,
  type ReturnType,
} from "./return-note";

/* PO-IN-000212: 1,200 m ordered, 1,080 m in, 120 m short at ₹312 + 5%. */
const poLine = { id: "l1", materialId: "m1", qty: 1200, uom: "m", rate: 312, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-05", receivedQty: 1080, invoicedQty: 1200 };
const po = { lines: [poLine] } as unknown as PurchaseOrder;
const receipt = { lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 1080, qc: "passed" }] } as unknown as Receipt;
const line = (o: Partial<ReturnLine> = {}): ReturnLine => ({ poLineId: "l1", description: "Jersey", qty: 120, uom: "m", rate: 312, taxPct: 5, ...o });
const note = (type: ReturnType, qty: number, id = `n-${type}-${qty}`) => ({ id, type, lines: [line({ qty })] });
const actor = (role: UserRole): Actor => ({ id: `u-${role}`, name: role, role });
const ctx = (role: UserRole = "sourcing") => ({ user: actor(role), at: "2026-12-10T09:00:00.000Z" });
const ALL_ROLES: UserRole[] = ["founder", "sourcing", "designer", "qc", "finance", "warehouse"];

describe("AC types: numbering per prefix", () => {
  it("each type starts at 000001 when nothing of that prefix exists, even if other prefixes do", () => {
    const others = ["DN-000007", "CNR-000003", "GRT-000011"];
    expect(nextReturnNumber("debit-note", ["CNR-000003", "GRT-000011"])).toBe("DN-000001");
    expect(nextReturnNumber("debit-note", others)).toBe("DN-000008");
    expect(nextReturnNumber("credit-note-request", others)).toBe("CNR-000004");
    expect(nextReturnNumber("goods-return", others)).toBe("GRT-000012");
  });
  it("continues after the highest number, not the count (gaps)", () => {
    expect(nextReturnNumber("debit-note", ["DN-000001", "DN-000005"])).toBe("DN-000006");
  });
  it("does not confuse a CNR number with a DN-like suffix", () => {
    expect(nextReturnNumber("debit-note", ["CNR-000099"])).toBe("DN-000001");
  });
});

describe("AC status: raised -> acknowledged -> settled", () => {
  const raised = { status: "raised" as const, history: [] };
  it("refuses settling a raised note with no change", () => {
    const r = settleReturn(raised, ctx());
    expect(r.ok).toBe(false);
  });
  it("settled is final: no acknowledge, no settle, for every role that could otherwise act", () => {
    for (const role of ["founder", "sourcing", "finance"] as const) {
      expect(acknowledgeReturn({ status: "settled", history: [] }, ctx(role)).ok).toBe(false);
      expect(settleReturn({ status: "settled", history: [] }, ctx(role)).ok).toBe(false);
    }
  });
  it("acknowledging appends one history entry and does not mutate the input", () => {
    const h = [{ at: "2026-12-01T00:00:00.000Z", by: "A", text: "raised" }];
    const input = { status: "raised" as const, history: h };
    const r = acknowledgeReturn(input, ctx("finance"));
    expect(r.ok && r.patch.history).toHaveLength(2);
    expect(h).toHaveLength(1);
    expect(input.status).toBe("raised");
  });
  it("double acknowledge: the second call on the patched note is refused", () => {
    const a = acknowledgeReturn(raised, ctx());
    if (!a.ok) throw new Error("first acknowledge failed");
    expect(acknowledgeReturn({ ...raised, ...a.patch }, ctx()).ok).toBe(false);
  });
  it("double settle: the second call on the patched note is refused", () => {
    const s = settleReturn({ status: "acknowledged", history: [] }, ctx("founder"));
    if (!s.ok) throw new Error("first settle failed");
    expect(settleReturn(s.patch, ctx("founder")).ok).toBe(false);
  });
  it("raisedHistory names the type in lower case with the number", () => {
    expect(raisedHistory(ctx("warehouse"), { type: "goods-return", number: "GRT-000003" }).text).toBe("warehouse raised goods return GRT-000003.");
  });
});

describe("AC roles", () => {
  it.each(ALL_ROLES)("%s: raise and settle rights", (role) => {
    expect(canRaiseReturn({ role })).toBe(["sourcing", "founder", "finance", "warehouse"].includes(role));
    expect(canSettleReturn({ role })).toBe(["sourcing", "founder", "finance"].includes(role));
  });
  it.each(["designer", "qc", "warehouse"] as const)("%s cannot settle an acknowledged note", (role) => {
    expect(settleReturn({ status: "acknowledged", history: [] }, ctx(role)).ok).toBe(false);
  });
  it.each(["founder", "sourcing", "finance"] as const)("%s can acknowledge then settle", (role) => {
    expect(acknowledgeReturn({ status: "raised", history: [] }, ctx(role)).ok).toBe(true);
    expect(settleReturn({ status: "acknowledged", history: [] }, ctx(role)).ok).toBe(true);
  });
});

describe("AC amount: qty × rate + tax, in the note's currency and in ₹", () => {
  it("PO-IN-000212: 120 m × ₹312 + 5% = ₹39,312", () => {
    expect(returnTotals({ lines: [line()], fxRate: 1 })).toEqual({ subtotal: 37440, tax: 1872, total: 39312, totalInr: 39312 });
  });
  it("EUR: 200 kg × €31 + 5% = €6,510 = ₹5,88,504 at 90.4", () => {
    expect(returnTotals({ lines: [line({ qty: 200, rate: 31, uom: "kg" })], fxRate: 90.4 })).toEqual({ subtotal: 6200, tax: 310, total: 6510, totalInr: 588504 });
  });
  it("rounds tax to paise per line: 3 × 33.33 at 18% is 99.99 + 18.00", () => {
    const t = returnTotals({ lines: [line({ qty: 3, rate: 33.33, taxPct: 18 })], fxRate: 1 });
    expect(t).toMatchObject({ subtotal: 99.99, tax: 18, total: 117.99 });
  });
  it("tax under half a paisa rounds to zero, at half a paisa rounds up", () => {
    expect(returnLineTax({ qty: 1, rate: 0.04, taxPct: 5 })).toBe(0); // 0.002
    expect(returnLineTax({ qty: 1, rate: 0.5, taxPct: 5 })).toBe(0.03); // 0.025
  });
  it("tax at an exact half paisa rounds up even when float maths lands just below it (1.15 × 10%)", () => {
    // 0.115 should be 0.12 on half-up rounding.
    expect(returnLineTax({ qty: 1, rate: 1.15, taxPct: 10 })).toBe(0.12);
  });
  it("totals stay exact to the paisa over many fractional lines", () => {
    const lines = Array.from({ length: 10 }, () => line({ qty: 0.1, rate: 0.1, taxPct: 0 }));
    const t = returnTotals({ lines, fxRate: 1 });
    expect(t.subtotal).toBe(0.1); // ten lines of 0.01
    expect(t.total).toBe(t.subtotal + t.tax);
  });
  it("rupee value rounds to whole rupees", () => {
    expect(returnTotals({ lines: [line({ qty: 1, rate: 1, taxPct: 0 })], fxRate: 83.6 }).totalInr).toBe(84);
    expect(returnTotals({ lines: [line({ qty: 1, rate: 1, taxPct: 0 })], fxRate: 83.4 }).totalInr).toBe(83);
  });
  it("0% and 100% tax are both allowed", () => {
    expect(returnTotals({ lines: [line({ taxPct: 0 })], fxRate: 1 }).total).toBe(37440);
    expect(returnTotals({ lines: [line({ taxPct: 100 })], fxRate: 1 }).total).toBe(74880);
  });
});

describe("AC limits: shortfall and received qty", () => {
  it("exactly the shortfall is accepted, a hair above is refused", () => {
    expect(returnProblems(note("debit-note", 120), po, undefined, [])).toEqual([]);
    expect(returnProblems(note("debit-note", 120.01), po, undefined, [])).toHaveLength(1);
  });
  it("a goods return of exactly the received qty is accepted, one more is refused", () => {
    expect(returnProblems(note("goods-return", 1080), po, receipt, [])).toEqual([]);
    expect(returnProblems(note("goods-return", 1081), po, receipt, [])).toHaveLength(1);
  });
  it("an over-received line has no shortfall (never negative)", () => {
    const over = { ...poLine, receivedQty: 1260 };
    expect(availableQty("debit-note", over, undefined, [])).toBe(0);
    expect(availableQty("credit-note-request", over, undefined, [])).toBe(0);
  });
  it("a PO with no shortfall prefills nothing for DN or CNR and every qty is refused", () => {
    const full = { lines: [{ ...poLine, receivedQty: 1200 }] } as unknown as PurchaseOrder;
    expect(prefillLines("credit-note-request", full, undefined, [], () => "x")).toEqual([]);
    expect(returnProblems(note("credit-note-request", 1), full, undefined, [])[0]).toMatch(/Nothing is left/);
  });
  it("a cancelled PO with nothing received offers nothing of any type", () => {
    const cancelled = { status: "cancelled", lines: [{ ...poLine, receivedQty: 0 }] } as unknown as PurchaseOrder;
    for (const t of ["debit-note", "credit-note-request", "goods-return"] as const) {
      expect(prefillLines(t, cancelled, undefined, [], () => "x"), t).toEqual([]);
    }
  });
  it("partial claims leave the remainder, with decimals kept to two places", () => {
    expect(availableQty("debit-note", poLine, undefined, [note("debit-note", 119.99)])).toBe(0.01);
  });
  it("over-claimed others never make the available qty negative", () => {
    expect(availableQty("debit-note", poLine, undefined, [note("debit-note", 500)])).toBe(0);
  });
  it("a note does not count against itself when re-checked (selfId)", () => {
    const self = note("debit-note", 120, "self");
    expect(returnProblems(self, po, undefined, [self])).toEqual([]);
  });
});

describe("AC limits: one shortfall claim across DN and CNR combined (orchestrator rule)", () => {
  it("a debit note for the whole shortfall leaves nothing for a credit-note request", () => {
    expect(availableQty("credit-note-request", poLine, undefined, [note("debit-note", 120)])).toBe(0);
  });
  it("a credit-note request for the whole shortfall leaves nothing for a debit note", () => {
    expect(availableQty("debit-note", poLine, undefined, [note("credit-note-request", 120)])).toBe(0);
  });
  it("DN 70 + CNR 50 use up the 120 m shortfall together", () => {
    const others = [note("debit-note", 70), note("credit-note-request", 50)];
    expect(availableQty("debit-note", poLine, undefined, others)).toBe(0);
    expect(availableQty("credit-note-request", poLine, undefined, others)).toBe(0);
  });
  it("returnProblems refuses a CNR when a DN already claims the shortfall", () => {
    expect(returnProblems(note("credit-note-request", 120), po, undefined, [note("debit-note", 120)])[0]).toMatch(/Nothing is left/);
  });
  it("prefill offers no CNR line when a DN already covers the shortfall", () => {
    expect(prefillLines("credit-note-request", po, undefined, [note("debit-note", 120)], () => "x")).toEqual([]);
  });
  it("a goods return is not reduced by DN or CNR claims", () => {
    const others = [note("debit-note", 120), note("credit-note-request", 120)];
    expect(availableQty("goods-return", poLine, receipt, others)).toBe(1080);
  });
});

describe("AC limits: goods returns are received minus already returned", () => {
  it("takes off earlier goods returns", () => {
    expect(availableQty("goods-return", poLine, receipt, [note("goods-return", 40)])).toBe(1040);
    expect(returnProblems(note("goods-return", 1041), po, receipt, [note("goods-return", 40, "earlier")])).toHaveLength(1);
    expect(returnProblems(note("goods-return", 1040), po, receipt, [note("goods-return", 40, "earlier")])).toEqual([]);
  });
  it("is limited to the receipt's qty, not the PO's received total, when a receipt is given", () => {
    const partial = { lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 500, qc: "passed" }] } as unknown as Receipt;
    expect(availableQty("goods-return", poLine, partial, [])).toBe(500);
  });
  it("a receipt without that PO line has nothing to return", () => {
    const other = { lines: [{ poLineId: "zz", materialId: "m1", uom: "m", qty: 500, qc: "passed" }] } as unknown as Receipt;
    expect(availableQty("goods-return", poLine, other, [])).toBe(0);
  });
});

describe("AC qty and reason validation", () => {
  it.each([0, -1, -0.01])("qty %s is refused by the line schema", (qty) => {
    expect(ReturnLineSchema.safeParse(line({ qty })).success).toBe(false);
  });
  it("the smallest positive qty is accepted", () => {
    expect(ReturnLineSchema.safeParse(line({ qty: 0.01 })).success).toBe(true);
  });
  it("tax above 100% or below 0% is refused; a negative rate is refused", () => {
    expect(ReturnLineSchema.safeParse(line({ taxPct: 100.01 })).success).toBe(false);
    expect(ReturnLineSchema.safeParse(line({ taxPct: -1 })).success).toBe(false);
    expect(ReturnLineSchema.safeParse(line({ rate: -1 })).success).toBe(false);
  });
  const ok = { id: "r", createdAt: "", updatedAt: "", number: "DN-000001", type: "debit-note", supplierId: "s", poId: "p", lines: [line()], reason: "Short", currency: "INR", fxRate: 1, status: "raised", raisedOn: "2026-12-10", history: [] };
  it.each(["", " ", "\t\n", "      "])("reason %j is refused", (reason) => {
    expect(ReturnNoteSchema.safeParse({ ...ok, reason }).success).toBe(false);
  });
  it("reason is trimmed on parse", () => {
    const r = ReturnNoteSchema.safeParse({ ...ok, reason: "  Short  " });
    expect(r.success && r.data.reason).toBe("Short");
  });
  it("an unknown type or status is refused; fx must be positive; invoice is optional", () => {
    expect(ReturnNoteSchema.safeParse({ ...ok, type: "refund" }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ ...ok, status: "cancelled" }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ ...ok, fxRate: 0 }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ ...ok, currency: "eur" }).success).toBe(false);
    const withInv = ReturnNoteSchema.safeParse({ ...ok, invoiceId: "ST-2291" });
    expect(withInv.success && withInv.data.invoiceId).toBe("ST-2291");
  });
  it("a note with any zero-qty line is refused as a whole", () => {
    expect(ReturnNoteSchema.safeParse({ ...ok, lines: [line(), line({ qty: 0 })] }).success).toBe(false);
  });
});
