import { describe, expect, it } from "vitest";
import { adjustmentMovements, adjustmentProblems, nextAdjustmentNumber, ownerAt, type AdjustmentLine } from "./adjustment";
import { validateMovementBatch, type Movement } from "./ledger";

const AT = "2026-12-10T09:00:00.000Z";
const mv = (over: Partial<Movement> = {}): Movement => ({
  id: "mv-1", at: AT, skuId: "sku-a", locationId: "loc-x", state: "ready", ownerId: "co-in", qty: 5, kind: "opening", by: "Seed", createdAt: AT, updatedAt: AT, ...over,
});
const line = (over: Partial<AdjustmentLine> = {}): AdjustmentLine => ({ skuId: "sku-a", locationId: "loc-x", state: "ready", ownerId: "co-in", qty: -2, ...over });

describe("adjustments", () => {
  it("numbers ADJ-000001 and counts on", () => {
    expect(nextAdjustmentNumber([])).toBe("ADJ-000001");
    expect(nextAdjustmentNumber(["ADJ-000007", "CNT-000020"])).toBe("ADJ-000008");
  });

  it("needs a note for a data correction, and lines with a quantity", () => {
    expect(adjustmentProblems({ reason: "data-correction", note: "  ", lines: [line()] })).toHaveLength(1);
    expect(adjustmentProblems({ reason: "data-correction", note: "Typo in opening", lines: [line()] })).toEqual([]);
    expect(adjustmentProblems({ reason: "damaged", note: "", lines: [line()] })).toEqual([]);
    expect(adjustmentProblems({ reason: "damaged", note: "", lines: [] })).toHaveLength(1);
    expect(adjustmentProblems({ reason: "damaged", note: "", lines: [line({ qty: 0 })] })).toHaveLength(1);
  });

  it("posts one adjustment movement per line, signed, with the reason", () => {
    const out = adjustmentMovements({ id: "adj-1", reason: "found", note: "Behind the rack", lines: [line({ qty: 3, binId: "A-01-01" })], by: "Sujith", at: AT });
    expect(out).toEqual([
      expect.objectContaining({ kind: "adjustment", qty: 3, binId: "A-01-01", reason: "Found: Behind the rack", refType: "adjustment", refId: "adj-1", by: "Sujith" }),
    ]);
  });

  it("applies the negative guard to a batch that takes more than is there", () => {
    const ledger = [mv({ qty: 5 })];
    const ok = adjustmentMovements({ id: "a", reason: "damaged", note: "", lines: [line({ qty: -5 })], by: "x", at: AT });
    const bad = adjustmentMovements({ id: "a", reason: "damaged", note: "", lines: [line({ qty: -6 })], by: "x", at: AT });
    expect(validateMovementBatch(ledger, ok)).toEqual([]);
    expect(validateMovementBatch(ledger, bad)).toHaveLength(1);
  });

  it("finds the owner of pieces already there, else the fallback", () => {
    const ledger = [mv({ ownerId: "co-sg", locationId: "loc-x" })];
    expect(ownerAt(ledger, { skuId: "sku-a", locationId: "loc-x", state: "ready" }, "co-in")).toBe("co-sg");
    expect(ownerAt(ledger, { skuId: "sku-a", locationId: "loc-y", state: "ready" }, "co-in")).toBe("co-in");
  });
});

import { catalogueProblems } from "./adjustment";

describe("catalogue checks", () => {
  const known = { places: [{ id: "w", kind: "warehouse" }, { id: "s", kind: "store" }, { id: "f", kind: "factory" }], skuIds: new Set(["sku-a"]) };
  it("accepts a warehouse or store and a known SKU", () => {
    expect(catalogueProblems([{ skuId: "sku-a", locationId: "w" }, { skuId: "sku-a", locationId: "s" }], known)).toEqual([]);
  });
  it("refuses a factory, an unknown place and an unknown SKU, each with a sentence", () => {
    expect(catalogueProblems([{ skuId: "sku-a", locationId: "f" }], known)).toEqual(["Stock can be adjusted only at a warehouse or a store."]);
    expect(catalogueProblems([{ skuId: "sku-a", locationId: "x" }], known)).toHaveLength(1);
    expect(catalogueProblems([{ skuId: "nope", locationId: "w" }], known)).toEqual(["nope is not a SKU in the style catalogue."]);
  });
});
