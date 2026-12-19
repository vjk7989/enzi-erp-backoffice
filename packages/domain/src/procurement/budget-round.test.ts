import { describe, expect, it } from "vitest";

import { budgetUse } from "./budget";
import type { PurchaseOrder } from "./purchase-order";

const sent = (id: string, inr: number) =>
  ({
    id, status: "sent", budgetId: "b1", fxRate: 1,
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 },
    lines: [{ id: "l1", materialId: "m", qty: 1, uom: "m", rate: inr, taxPct: 0, tolerancePct: 0, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0 }],
  }) as unknown as PurchaseOrder;

const budget = { id: "b1", amountInr: 1000 };

describe("budgetUse percentage rounding", () => {
  it("rounds 14.5 % up to 15, not down to 14 (145 / 1000 * 100 is 14.499999999999998)", () => {
    expect(budgetUse(budget, [sent("p1", 145)]).committedPct).toBe(15);
  });
  it("pins the sign and value of leftPct when over budget", () => {
    const use = budgetUse(budget, [sent("p1", 1145)]);
    expect(use.over).toBe(true);
    expect(use.leftInr).toBe(-145);
    expect(use.committedPct).toBe(115);
    expect(use.leftPct).toBe(-14);
  });
});
