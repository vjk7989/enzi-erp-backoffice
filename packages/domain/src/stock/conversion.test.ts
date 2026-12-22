import { describe, expect, it } from "vitest";
import { ConversionSchema, conversionKind, conversionMovements, conversionProblems, nextConversionNumber, type Conversion } from "./conversion";
import { MOVEMENT_KINDS, MovementSchema, validateMovementBatch, type Movement } from "./ledger";

const AT = "2026-12-10T09:00:00.000Z";
const BONE = "sku-pace-tee-bone-m";
const EMBER = "sku-pace-tee-ember-m";
const mv = (over: Partial<Movement> = {}): Movement => ({
  id: "mv-1", at: AT, skuId: BONE, locationId: "loc-bhw", state: "ready", ownerId: "co-in", qty: 29, kind: "opening", by: "Seed", createdAt: AT, updatedAt: AT, ...over,
});
const draft = (over: Partial<Conversion> = {}): Conversion => ({
  id: "cnv-1", number: "CNV-000001", locationId: "loc-bhw", from: { skuId: BONE, qty: 2 }, outputs: [{ skuId: EMBER, qty: 2 }],
  extraCost: 50, note: "", by: "Tester", at: AT, createdAt: AT, updatedAt: AT, ...over,
});
const known = {
  places: [{ id: "loc-bhw", kind: "warehouse", name: "Bhiwandi warehouse" }, { id: "loc-fac", kind: "factory", name: "Factory" }],
  skus: new Map([[BONE, "Pace Tee · Bone · M"], [EMBER, "Pace Tee · Ember · M"]]),
  ledger: [mv()],
};
const problems = (over: Partial<Conversion>, ledger = known.ledger) => conversionProblems(draft(over), { ...known, ledger });

describe("conversion record", () => {
  it("numbers, names its kind and parses", () => {
    expect(nextConversionNumber([])).toBe("CNV-000001");
    expect(nextConversionNumber(["CNV-000004"])).toBe("CNV-000005");
    expect(conversionKind(draft())).toBe("Convert");
    expect(conversionKind(draft({ outputs: [{ skuId: EMBER, qty: 1 }, { skuId: "sku-b", qty: 1 }] }))).toBe("Split");
    expect(ConversionSchema.parse(draft())).toEqual(draft());
  });

  it("gives each sentence", () => {
    expect(problems({})).toEqual([]);
    expect(problems({ locationId: "loc-fac" })).toEqual(["Stock can be adjusted only at a warehouse or a store."]);
    expect(problems({ outputs: [{ skuId: "sku-x", qty: 1 }] })).toEqual(["sku-x is not a SKU in the style catalogue."]);
    for (const qty of [0, 1.5]) expect(problems({ from: { skuId: BONE, qty } })).toEqual(["Convert a whole number of pieces above zero."]);
    expect(problems({ outputs: [] })).toEqual(["Add at least one item to make."]);
    expect(problems({ outputs: Array(6).fill({ skuId: EMBER, qty: 1 }) })).toContain("Split into at most 5 items.");
    expect(problems({ outputs: [{ skuId: EMBER, qty: 0 }] })).toEqual(["Make a whole number of pieces above zero of Pace Tee · Ember · M."]);
    expect(problems({ outputs: [{ skuId: BONE, qty: 1 }] })).toEqual(["Pace Tee · Bone · M cannot be made from itself."]);
    expect(problems({ outputs: [{ skuId: EMBER, qty: 1 }, { skuId: EMBER, qty: 1 }] })).toEqual(["Pace Tee · Ember · M is listed twice. Raise its quantity instead."]);
    for (const extraCost of [-1, 0.001]) expect(problems({ extraCost })).toEqual(["Enter the extra cost in rupees and paise, zero or more."]);
  });

  it("counts ready co-in stock in all bins, not held stock", () => {
    const ledger = [mv({ qty: 20 }), mv({ qty: 9, binId: "A-01" }), mv({ qty: 5, state: "held" }), mv({ qty: 5, ownerId: "co-sg" })];
    expect(problems({ from: { skuId: BONE, qty: 29 } }, ledger)).toEqual([]);
    expect(problems({ from: { skuId: BONE, qty: 30 } }, ledger)).toEqual(["Only 29 Pace Tee · Bone · M are ready at Bhiwandi warehouse. Convert at most that."]);
  });
});

describe("conversion movements", () => {
  it("has the movement kind once", () => {
    expect(MOVEMENT_KINDS.filter((k) => k === "conversion")).toHaveLength(1);
    expect(MovementSchema.safeParse(mv({ kind: "conversion" })).success).toBe(true);
  });

  it("takes unbinned first, then bins in code order, and adds the output unbinned", () => {
    const ledger = [mv({ qty: 1, binId: "B-01" }), mv({ qty: 1, binId: "A-01" }), mv({ qty: 1 })];
    const out = conversionMovements(draft({ from: { skuId: BONE, qty: 2 } }), ledger);
    expect(out.map((m) => [m.skuId, m.binId, m.qty])).toEqual([[BONE, undefined, -1], [BONE, "A-01", -1], [EMBER, undefined, 2]]);
    for (const m of out) {
      expect(m).toMatchObject({ kind: "conversion", refType: "conversion", refId: "cnv-1", ownerId: "co-in", state: "ready", reason: "Conversion CNV-000001" });
    }
    expect(validateMovementBatch(ledger, out)).toEqual([]);
  });

  it("is refused by the ledger when stock ran short", () => {
    const ledger = [mv({ qty: 1 })];
    expect(validateMovementBatch(ledger, conversionMovements(draft(), ledger))).toHaveLength(1);
  });
});
