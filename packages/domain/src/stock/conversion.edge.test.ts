import { describe, expect, it } from "vitest";
import { conversionMovements, conversionProblems, type Conversion } from "./conversion";
import { MOVEMENT_KINDS, MovementSchema, validateMovementBatch, type Movement } from "./ledger";

// E7.2 edge cases: R5 sentences and their order, R6 movements, ledger kind.
const AT = "2026-12-10T09:00:00.000Z";
const BONE = "sku-pace-tee-bone-m";
const EMBER = "sku-pace-tee-ember-m";
const CHAR = "sku-pace-tee-charcoal-m";
const CAP = "sku-arch-cap-charcoal-m";
const JOG = "sku-flex-jogger-sage-m";
const OLIVE = "sku-pace-tee-olive-m";
const SAND = "sku-pace-tee-sand-m";

let n = 0;
const mv = (over: Partial<Movement> = {}): Movement => ({
  id: `mv-${++n}`, at: AT, skuId: BONE, locationId: "loc-bhw", state: "ready", ownerId: "co-in", qty: 29, kind: "opening", by: "Seed", createdAt: AT, updatedAt: AT, ...over,
});
const draft = (over: Partial<Conversion> = {}): Conversion => ({
  id: "cnv-1", number: "CNV-000001", locationId: "loc-bhw", from: { skuId: BONE, qty: 2 }, outputs: [{ skuId: EMBER, qty: 2 }],
  extraCost: 50, note: "", by: "Tester", at: AT, createdAt: AT, updatedAt: AT, ...over,
});
const known = {
  places: [
    { id: "loc-bhw", kind: "warehouse", name: "Bhiwandi warehouse" },
    { id: "loc-bandra", kind: "store", name: "Bandra store" },
    { id: "loc-fac", kind: "factory", name: "Factory" },
  ],
  skus: new Map([
    [BONE, "Pace Tee · Bone · M"], [EMBER, "Pace Tee · Ember · M"], [CHAR, "Pace Tee · Charcoal · M"],
    [CAP, "Arch Cap · Charcoal · M"], [JOG, "Flex Jogger · Sage · M"], [OLIVE, "Pace Tee · Olive · M"], [SAND, "Pace Tee · Sand · M"],
  ]),
  ledger: [mv()],
};
const problems = (over: Partial<Conversion>, ledger: readonly Movement[] = known.ledger) => conversionProblems(draft(over), { ...known, ledger });

describe("E7.2 conversionProblems (R5)", () => {
  it("gives every sentence in R5 order when a draft is wrong in many ways", () => {
    const out = problems({
      from: { skuId: BONE, qty: 1.5 },
      outputs: [{ skuId: BONE, qty: 0 }, { skuId: EMBER, qty: 1 }, { skuId: EMBER, qty: 1 }, { skuId: "sku-x", qty: 1 }],
      extraCost: -1,
    });
    expect(out).toEqual([
      "sku-x is not a SKU in the style catalogue.",
      "Convert a whole number of pieces above zero.",
      "Make a whole number of pieces above zero of Pace Tee · Bone · M.",
      "Pace Tee · Bone · M cannot be made from itself.",
      "Pace Tee · Ember · M is listed twice. Raise its quantity instead.",
      "Enter the extra cost in rupees and paise, zero or more.",
    ]);
  });

  it("refuses a from quantity of 0, -1 or 1.5 and accepts 1", () => {
    for (const qty of [0, -1, 1.5]) expect(problems({ from: { skuId: BONE, qty } })).toEqual(["Convert a whole number of pieces above zero."]);
    expect(problems({ from: { skuId: BONE, qty: 1 } })).toEqual([]);
  });

  it("allows 1 and 5 outputs, refuses 0 and 6", () => {
    const six = [EMBER, CHAR, CAP, JOG, OLIVE, SAND].map((skuId) => ({ skuId, qty: 1 }));
    expect(problems({ outputs: [] })).toEqual(["Add at least one item to make."]);
    expect(problems({ outputs: six.slice(0, 1) })).toEqual([]);
    expect(problems({ outputs: six.slice(0, 5) })).toEqual([]);
    expect(problems({ outputs: six })).toEqual(["Split into at most 5 items."]);
  });

  it("refuses an output qty of 0 or 1.5 by label, and a listed-twice output once even when listed three times", () => {
    expect(problems({ outputs: [{ skuId: EMBER, qty: 1.5 }] })).toEqual(["Make a whole number of pieces above zero of Pace Tee · Ember · M."]);
    const thrice = [EMBER, EMBER, EMBER].map((skuId) => ({ skuId, qty: 1 }));
    expect(problems({ outputs: thrice })).toEqual(["Pace Tee · Ember · M is listed twice. Raise its quantity instead."]);
  });

  it("checks the extra cost to the paisa: 0, 0.01, 0.29 and 1234.56 pass; -0.01, 0.001, NaN and Infinity do not", () => {
    for (const extraCost of [0, 0.01, 0.29, 0.07, 1234.56]) expect(problems({ extraCost })).toEqual([]);
    for (const extraCost of [-0.01, -1, 0.001, 0.005, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(problems({ extraCost })).toEqual(["Enter the extra cost in rupees and paise, zero or more."]);
    }
  });

  it("counts ready co-in stock in every bin; held, other owners and other places do not count", () => {
    const ledger = [
      mv({ qty: 20 }),
      mv({ qty: 4, binId: "A-01" }),
      mv({ qty: 5, binId: "B-02" }),
      mv({ qty: 50, state: "held" }),
      mv({ qty: 50, state: "reserved" }),
      mv({ qty: 50, ownerId: "co-sg" }),
      mv({ qty: 50, locationId: "loc-bandra" }),
    ];
    expect(problems({ from: { skuId: BONE, qty: 29 } }, ledger)).toEqual([]);
    expect(problems({ from: { skuId: BONE, qty: 30 } }, ledger)).toEqual([
      "Only 29 Pace Tee · Bone · M are ready at Bhiwandi warehouse. Convert at most that.",
    ]);
  });

  it("names the store and says Only 0 when nothing is ready there; a factory gets only the place sentence", () => {
    expect(problems({ locationId: "loc-bandra", from: { skuId: BONE, qty: 1 } }, [mv({ qty: 3, state: "held", locationId: "loc-bandra" })])).toEqual([
      "Only 0 Pace Tee · Bone · M are ready at Bandra store. Convert at most that.",
    ]);
    expect(problems({ locationId: "loc-fac", from: { skuId: BONE, qty: 999 } })).toEqual(["Stock can be adjusted only at a warehouse or a store."]);
  });
});

describe("E7.2 conversionMovements (R6) and the ledger kind", () => {
  it("has conversion in MOVEMENT_KINDS once, after consumption, and MovementSchema accepts it", () => {
    expect(MOVEMENT_KINDS.filter((k) => k === "conversion")).toHaveLength(1);
    expect(MOVEMENT_KINDS.indexOf("conversion")).toBeGreaterThan(MOVEMENT_KINDS.indexOf("consumption"));
    expect(MovementSchema.safeParse(mv({ kind: "conversion", qty: -2 })).success).toBe(true);
    expect(MovementSchema.safeParse(mv({ kind: "conversions" as Movement["kind"] })).success).toBe(false);
  });

  it("draws unbinned first, then bins in code order, ignores held/other owner/empty bins, and adds each output unbinned", () => {
    const ledger = [
      mv({ qty: 3, binId: "B-02" }),
      mv({ qty: 2, binId: "A-10" }),
      mv({ qty: 4, binId: "A-05" }),
      mv({ qty: -4, binId: "A-05" }), // emptied bin
      mv({ qty: 1 }),
      mv({ qty: 10, state: "held" }),
      mv({ qty: 10, ownerId: "co-sg" }),
      mv({ qty: 10, locationId: "loc-bandra" }),
    ];
    const c = draft({ from: { skuId: BONE, qty: 4 }, outputs: [{ skuId: EMBER, qty: 3 }, { skuId: CAP, qty: 1 }] });
    const out = conversionMovements(c, ledger);
    expect(out.map((m) => [m.skuId, m.binId, m.qty])).toEqual([
      [BONE, undefined, -1],
      [BONE, "A-10", -2],
      [BONE, "B-02", -1],
      [EMBER, undefined, 3],
      [CAP, undefined, 1],
    ]);
    for (const m of out) {
      expect(m).toMatchObject({
        kind: "conversion", refType: "conversion", refId: "cnv-1", ownerId: "co-in", state: "ready",
        locationId: "loc-bhw", reason: "Conversion CNV-000001", at: AT, by: "Tester",
      });
      expect("binId" in m && m.binId === undefined).toBe(false);
      expect(MovementSchema.safeParse({ ...m, id: "x", createdAt: AT, updatedAt: AT }).success).toBe(true);
    }
    expect(validateMovementBatch(ledger, out)).toEqual([]);
  });

  it("R7 convert example on a seed-like ledger: Bone M 29 -> 27, Ember M 14 -> 16, and the ledger accepts it", () => {
    const ledger = [mv({ qty: 29 }), mv({ skuId: EMBER, qty: 14 }), mv({ skuId: EMBER, qty: 3, locationId: "loc-bandra" })];
    const out = conversionMovements(draft(), ledger);
    expect(out.map((m) => [m.skuId, m.qty])).toEqual([[BONE, -2], [EMBER, 2]]);
    expect(validateMovementBatch(ledger, out)).toEqual([]);
    const after = [...ledger, ...out.map((m, i) => ({ ...m, id: `c-${i}`, createdAt: AT, updatedAt: AT }))];
    const sum = (skuId: string) => after.filter((m) => m.skuId === skuId && m.locationId === "loc-bhw").reduce((s, m) => s + m.qty, 0);
    expect([sum(BONE), sum(EMBER)]).toEqual([27, 16]);
  });

  it("a shortfall still goes out unbinned so the ledger refuses the whole batch (conversion is not exempt)", () => {
    const ledger = [mv({ qty: 1 }), mv({ qty: 1, binId: "A-01" })];
    const out = conversionMovements(draft({ from: { skuId: BONE, qty: 5 } }), ledger);
    expect(out.filter((m) => m.skuId === BONE).reduce((s, m) => s + m.qty, 0)).toBe(-5);
    expect(validateMovementBatch(ledger, out)).toEqual([
      "Not enough stock: sku-pace-tee-bone-m at loc-bhw is ready, owner co-in; this would leave -3.",
    ]);
    // with nothing at all on hand
    expect(validateMovementBatch([], conversionMovements(draft(), []))).toHaveLength(1);
  });
});
