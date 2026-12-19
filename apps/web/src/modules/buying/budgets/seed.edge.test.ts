import { BudgetSchema, budgetMeterText, budgetUse, budgetValueInr, overBudgetReason, type Budget } from "@enzi/domain/procurement/budget";
import { poTotals, PurchaseOrderSchema, type PoLine, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import budgetsSeed from "@/src/data/seed/buying/budgets.json";
import posSeed from "@/src/data/seed/buying/purchase-orders.json";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const budgets = budgetsSeed.map((b) => BudgetSchema.parse({ ...b, ...stamp })) as Budget[];
const pos = posSeed.map((p) => PurchaseOrderSchema.parse({ ...p, ...stamp })) as PurchaseOrder[];
const byNumber = (n: string) => pos.find((p) => p.number === n)!;
const bud = (id: string) => budgets.find((b) => b.id === id)!;
const draftLine = (qty: number): PoLine => ({ id: "n1", materialId: "m", qty, uom: "m", rate: 500, taxPct: 5, tolerancePct: 5, dueDate: "2027-01-30", receivedQty: 0, invoicedQty: 0 });
const draftOf = (lines: PoLine[]) => ({ lines, charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, fxRate: 1 });

describe("R1 against the seed", () => {
  it("PO-SG-000001 is ₹14,50,016 and PO-IN-000212 is ₹3,74,400, not its total with tax", () => {
    expect(budgetValueInr(byNumber("PO-SG-000001"))).toBe(1450016);
    const p212 = byNumber("PO-IN-000212");
    expect(budgetValueInr(p212)).toBe(374400);
    expect(poTotals(p212).totalInr).toBe(393120);
  });
});

describe("R3 against the seed SS27 · Unisex tops", () => {
  const tops = bud("bud-ss27-unisex-tops");
  const meter = (qty?: number) => budgetMeterText("SS27 · Unisex tops", budgetUse(tops, pos, qty === undefined ? undefined : draftOf([draftLine(qty)])));
  it("the four worked sentences and the reason", () => {
    expect(meter(300)).toBe("SS27 · Unisex tops: 89 % committed, this order +13 %, over by ₹22,000");
    expect(meter(200)).toBe("SS27 · Unisex tops: 89 % committed, this order +8 %, 2 % left");
    expect(meter(256)).toBe("SS27 · Unisex tops: 89 % committed, this order +11 %, 0 % left"); // ₹1,28,000
    expect(budgetMeterText("SS27 · Unisex tops", budgetUse(tops, pos, draftOf([draftLine(256), { ...draftLine(1), id: "n2", rate: 1 }])))).toBe(
      "SS27 · Unisex tops: 89 % committed, this order +11 %, over by ₹1",
    ); // ₹1,28,001
    expect(overBudgetReason("SS27 · Unisex tops", budgetUse(tops, pos, draftOf([draftLine(300)])))).toBe(
      "Over budget: SS27 · Unisex tops is over by ₹22,000 with this order, so the founder decides.",
    );
  });
  it("editing a counted seed order leaves it out of committed and keeps left the same", () => {
    const p218 = byNumber("PO-IN-000218");
    const use = budgetUse(tops, pos, p218);
    expect(use.committedInr + use.thisInr).toBe(1072000);
    expect(use.leftInr).toBe(128000);
  });
});

describe("§3.2 Shown column", () => {
  it("each seed budget reads the table sentence with no current order", () => {
    const shown = (id: string, label: string) => budgetMeterText(label, budgetUse(bud(id), pos));
    expect(shown("bud-ss27-unisex-tops", "SS27 · Unisex tops")).toBe("SS27 · Unisex tops: 89 % committed, 11 % left");
    expect(shown("bud-ss27-unisex-layers", "SS27 · Unisex layers")).toBe("SS27 · Unisex layers: 110 % committed, over by ₹1,46,500");
    expect(shown("bud-ss27-men-layers", "SS27 · Men layers")).toBe("SS27 · Men layers: 58 % committed, 42 % left");
    expect(shown("bud-ss27-women-tops", "SS27 · Women tops")).toBe("SS27 · Women tops: 0 % committed, 100 % left");
  });
  it("the pending PO-IN-000220 counts toward Unisex layers", () => {
    const p220 = byNumber("PO-IN-000220");
    expect(p220.status).toBe("pending-approval");
    expect(budgetValueInr(p220)).toBeGreaterThan(0);
    const without = budgetUse(bud("bud-ss27-unisex-layers"), pos.filter((p) => p.id !== p220.id));
    expect(without.committedInr).toBeLessThan(1646500);
  });
});
