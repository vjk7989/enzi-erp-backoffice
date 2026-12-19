import { BudgetSchema, budgetUse, type Budget } from "@enzi/domain/procurement/budget";
import { PurchaseOrderSchema, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { describe, expect, it } from "vitest";

import budgetsSeed from "@/src/data/seed/buying/budgets.json";
import posSeed from "@/src/data/seed/buying/purchase-orders.json";
import { poRepo } from "@/src/modules/buying/purchase-orders/data";

import { budgetRepo } from "./data";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const budgets = budgetsSeed.map((b) => BudgetSchema.parse({ ...b, ...stamp })) as Budget[];
const pos = posSeed.map((p) => PurchaseOrderSchema.parse({ ...p, ...stamp })) as PurchaseOrder[];

describe("budget seed", () => {
  it("parses, 4 rows", () => {
    expect(budgets.map((b) => b.id)).toEqual(["bud-ss27-unisex-tops", "bud-ss27-unisex-layers", "bud-ss27-men-layers", "bud-ss27-women-tops"]);
  });

  it("committed per budget equals the table", () => {
    const committed = Object.fromEntries(budgets.map((b) => [b.id, budgetUse(b, pos).committedInr]));
    expect(committed).toEqual({ "bud-ss27-unisex-tops": 1072000, "bud-ss27-unisex-layers": 1646500, "bud-ss27-men-layers": 462000, "bud-ss27-women-tops": 0 });
  });

  it("only the 9 listed orders carry a budget", () => {
    expect(pos.filter((p) => p.budgetId).map((p) => p.number).sort()).toEqual(
      ["000204", "000206", "000208", "000212", "000214", "000218", "000220", "000222", "000224"].map((n) => `PO-IN-${n}`),
    );
  });

  it("stores keep their keys", async () => {
    await budgetRepo.update("bud-ss27-women-tops", { amountInr: 600000 });
    await poRepo.update("po-in-000212", { notes: "x" });
    expect(window.localStorage.getItem("enzi:v1:budgets")).not.toBeNull();
    expect(window.localStorage.getItem("enzi:v2:purchase-orders")).not.toBeNull();
  });
});
