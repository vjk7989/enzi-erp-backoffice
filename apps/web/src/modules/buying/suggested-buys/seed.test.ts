import { ReorderLevelSchema, reorderLevelProblems, suggestBuys } from "@enzi/domain/procurement/suggested-buy";
import { describe, expect, it } from "vitest";
import levels from "@/src/data/seed/buying/reorder-levels.json";
import pl from "@/src/data/seed/buying/price-lists.json";
import pos from "@/src/data/seed/buying/purchase-orders.json";
import materials from "@/src/data/seed/materials.json";
import a from "@/src/data/seed/selling/order-movements.json";
import orders from "@/src/data/seed/selling/orders.json";
import shipped from "@/src/data/seed/selling/orders-shipped.json";
import b from "@/src/data/seed/selling/shipped-movements.json";
import c from "@/src/data/seed/selling/pos-movements.json";
import d from "@/src/data/seed/selling/return-movements.json";
import suppliers from "@/src/data/seed/suppliers.json";
import customs from "@/src/data/seed/stock/customs-movements.json";
import material from "@/src/data/seed/stock/material-movements.json";
import opening from "@/src/data/seed/stock/movements.json";
import receipts from "@/src/data/seed/stock/receipt-movements.json";
import history from "@/src/data/seed/stock/sales-history-movements.json";
import transfers from "@/src/data/seed/stock/transfer-movements.json";
import putaway from "@/src/data/seed/warehouse/putaway-movements.json";
import { ownerOf, companyOf } from "./data";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const ledger = [...opening, ...transfers, ...receipts, ...a, ...b, ...c, ...d, ...putaway, ...history, ...material, ...customs];

const lines = suggestBuys({
  levels: levels as never,
  materials: materials as never,
  suppliers,
  ledger: ledger as never,
  pos: pos as never,
  orders: [...orders, ...shipped] as never,
  priceLists: pl as never,
  today: "2026-12-18",
  ownerOf,
});

describe("reorder level seed", () => {
  it("is valid, unique and passes the level checks", () => {
    for (const l of levels) {
      expect(ReorderLevelSchema.safeParse({ ...l, ...stamp }).success, l.id).toBe(true);
      expect(reorderLevelProblems(l, levels), l.id).toEqual([]);
    }
    expect(new Set(levels.map((l) => l.id)).size).toBe(levels.length);
  });

  it("names the Bhiwandi warehouse owner", () => {
    expect(ownerOf("loc-bhiwandi")).toBe("co-in");
    expect(companyOf("loc-bhiwandi")).toBe("co-in");
  });

  it("gives these suggested buys", () => {
    expect(lines.map((x) => [x.id, x.source, x.qty, x.supplierId, x.supplierFrom])).toEqual([
      ["loc-bhiwandi|mat-jer-ember", "reorder-level", 1887, "sup-shree", "preferred"],
      ["loc-bhiwandi|mat-try-charcoal", "reorder-level", 670, "sup-douro", "preferred"],
      ["loc-bhiwandi|mat-lbl-wov-main", "reorder-level", 3500, "sup-metro", "preferred"],
      ["loc-bhiwandi|mat-pkg-polymailer", "reorder-level", 3000, "sup-packcraft", "preferred"],
      ["loc-bhiwandi|mat-gar-pace-tee", "reorder-level", 1563, "sup-kavya", "last-po"],
    ]);
    const levelIds = new Set(lines.map((x) => x.materialId));
    expect(levels.filter((l) => !levelIds.has(l.materialId)).map((l) => l.materialId)).toEqual(["mat-drw-cot-140", "mat-pkg-carton", "mat-twl-sage"]);
  });
});
