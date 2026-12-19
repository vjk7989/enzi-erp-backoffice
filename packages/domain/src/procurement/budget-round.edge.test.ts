import { describe, expect, it } from "vitest";

import { budgetMeterText, budgetUse } from "./budget";
import type { PurchaseOrder } from "./purchase-order";

// Old formula Math.round(x / b * 100) lands just under .5 for these (e.g. 285 / 1000 * 100 = 28.499999999999996).
const order = (inr: number, over: Partial<PurchaseOrder> = {}) =>
  ({
    id: "cur", status: "sent", budgetId: "b1", fxRate: 1,
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    lines: [{ id: "l1", materialId: "m", qty: 1, uom: "m", rate: inr, taxPct: 0, tolerancePct: 0, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0 }],
    ...over,
  }) as unknown as PurchaseOrder;
const sent = (id: string, inr: number) => order(inr, { id });
const B1000 = { id: "b1", amountInr: 1000 };
const LABEL = "SS27 · Unisex tops";

describe("budget percentage rounding edges", () => {
  it("AC1 committedPct: 28.5, 56.5, 57.5 and 100.5 all round up", () => {
    expect([285, 565, 575, 1005].map((v) => budgetUse(B1000, [sent("p", v)]).committedPct)).toEqual([29, 57, 58, 101]);
  });

  it("AC1 thisPct: a this-order value on a float-trap .5 rounds up", () => {
    const use = budgetUse(B1000, [], order(565));
    expect(use.thisInr).toBe(565);
    expect(use.thisPct).toBe(57);
    expect(use.committedPct).toBe(0);
    expect(use.leftPct).toBe(44); // 43.5
  });

  it("AC1 leftPct: rupees left on a float-trap .5 round up", () => {
    const use = budgetUse(B1000, [sent("p", 715)], order(0)); // left 285 → 28.5 %
    expect(use.leftInr).toBe(285);
    expect(use.leftPct).toBe(29);
    expect(use.committedPct).toBe(72); // 71.5, not a trap either way
  });

  it("AC1 large budget ₹12,00,00,000: exact .5 values round up", () => {
    const big = { id: "b1", amountInr: 120000000 };
    expect(budgetUse(big, [sent("p", 17400000)]).committedPct).toBe(15); // 14.5
    const use = budgetUse(big, [sent("p", 34200000)], order(67800000)); // 28.5 and 56.5
    expect(use.committedPct).toBe(29);
    expect(use.thisPct).toBe(57);
    expect(use.leftPct).toBe(15); // 18,000,000 → 15.0
  });

  it("zero use: nothing committed gives 0 / 0 / 100", () => {
    const use = budgetUse(B1000, []);
    expect(use).toMatchObject({ committedInr: 0, thisInr: 0, leftInr: 1000, over: false, committedPct: 0, thisPct: 0, leftPct: 100 });
    expect(budgetMeterText(LABEL, use)).toBe(`${LABEL}: 0 % committed, 100 % left`);
  });

  it("AC2 values just below and just above .5 keep their old results", () => {
    const b = { id: "b1", amountInr: 10000 };
    expect(budgetUse(b, [sent("p", 1449)]).committedPct).toBe(14); // 14.49
    expect(budgetUse(b, [sent("p", 1451)]).committedPct).toBe(15); // 14.51
    expect(budgetUse(B1000, [sent("p", 144)]).committedPct).toBe(14); // 14.4
    expect(budgetUse(B1000, [sent("p", 146)]).committedPct).toBe(15); // 14.6
  });

  it("AC2 whole percentages and exact non-trap .5 are unchanged", () => {
    expect(budgetUse(B1000, [sent("p", 250)]).committedPct).toBe(25);
    expect(budgetUse(B1000, [sent("p", 435)]).committedPct).toBe(44); // 43.5, exact in float
    expect(budgetUse(B1000, [sent("p", 1000)])).toMatchObject({ committedPct: 100, leftPct: 0, over: false });
  });

  it("AC3 budgetMeterText with a this-order part shows the corrected numbers", () => {
    const use = budgetUse(B1000, [sent("p", 285)], order(565)); // 28.5, 56.5, left 150
    expect(budgetMeterText(LABEL, use)).toBe(`${LABEL}: 29 % committed, this order +57 %, 15 % left`);
  });

  it("AC3 budgetMeterText over budget shows the corrected committed share and the rupees over", () => {
    const use = budgetUse(B1000, [sent("p", 1005)]);
    expect(use.over).toBe(true);
    expect(budgetMeterText(LABEL, use)).toBe(`${LABEL}: 101 % committed, over by ₹5`);
    const withThis = budgetUse(B1000, [sent("p", 575)], order(565)); // 57.5 + 56.5, over by 140
    expect(budgetMeterText(LABEL, withThis)).toBe(`${LABEL}: 58 % committed, this order +57 %, over by ₹140`);
  });
});
