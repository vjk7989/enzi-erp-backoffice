// E40.1 edges, from docs/bmad/epics/e40-stock-units.md (Rules R1-R5). Figures worked by hand at 4.6 m per kg.
import { describe, expect, it } from "vitest";
import type { Material } from "../masters";
import { receiptMovements } from "../stock/receipt-stock";
import { convertExact, convertQty } from "./purchase-order";
import { ReceiptLineSchema, stockQtyOf, stockUomOf, withStockQty, type ReceiptLine } from "./receipt";

const jersey = { id: "m1", name: "Ember", kind: "fabric", uom: "kg", mPerKg: 4.6 } as const;
const twill = { id: "m2", name: "Twill", kind: "fabric", uom: "m", mPerRoll: 60 } as const;
const zip = { id: "m3", name: "Zip", kind: "trim", uom: "pcs" } as const;
const tee = { id: "m4", name: "Tee", kind: "garment", uom: "pcs", styleCode: "PACE-TEE", colourCode: "EMBER" } as const;
const line = (p: Partial<ReceiptLine> = {}): ReceiptLine => ({ poLineId: "l1", materialId: "m1", uom: "m", qty: 300, qc: "awaiting-inspection", ...p });
const roll = (qty: number) => ({ qty, dyeLot: "A" });
const stocked = (lines: ReceiptLine[], materials: Parameters<typeof withStockQty>[1] = [jersey, twill, zip, tee]) => {
  const out = withStockQty(lines, materials);
  if (!out.ok) throw new Error(out.error);
  return out.patch;
};
const moves = (lines: ReceiptLine[]) =>
  receiptMovements({ id: "r1", number: "GRN-1", lines, locationId: "loc" }, "co-in", [jersey, twill, zip] as unknown as Material[], "x", "2026-12-20T00:00:00.000Z", () => true);

describe("rolls, line and ledger agree", () => {
  it("the line is the sum of its rounded rolls, even where converting the whole line gives another thousandth", () => {
    // 100.5 -> 21.848, 99.5 -> 21.630, 33.333 -> 7.246: 50.724. The line alone: 233.333 / 4.6 = 50.7246 -> 50.725.
    const [l] = stocked([line({ qty: 233.333, rolls: [roll(100.5), roll(99.5), roll(33.333)] })]);
    expect(l!.rolls!.map((r) => r.stockQty)).toEqual([21.848, 21.63, 7.246]);
    expect(l!.stock).toEqual({ qty: 50.724, uom: "kg" });
    expect(l!.qty).toBe(233.333);
    expect(moves([l!]).map((m) => [m.lotId, m.qty])).toEqual([["GRN-1-01", 21.848], ["GRN-1-02", 21.63], ["GRN-1-03", 7.246]]);
  });

  it("the same fabric on a metre line and a kilo line goes in as one kilo figure", () => {
    const lines = stocked([line({ qty: 460 }), line({ poLineId: "l2", uom: "kg", qty: 20.5 })]);
    expect(moves(lines).map((m) => [m.skuId, m.state, m.qty])).toEqual([["m1", "ready", 120.5]]); // 100 + 20.5
  });

  it("an empty list of rolls counts as none, and rolls of cloth convert to metres", () => {
    expect(stocked([line({ qty: 460, rolls: [] })])[0]!.stock).toEqual({ qty: 100, uom: "kg" });
    expect(stocked([line({ materialId: "m2", uom: "roll", qty: 2.5 })])[0]!.stock).toEqual({ qty: 150, uom: "m" });
  });
});

describe("what comes back unchanged", () => {
  it("same unit, garment, nothing received: no stock figure and no roll figure", () => {
    const lines = [
      line({ uom: "kg", rolls: [roll(300)] }),
      line({ materialId: "m3", uom: "pcs", qty: 40 }),
      line({ materialId: "m4", uom: "pcs", qty: 3, sizes: [{ size: "M", qty: 3 }] }),
      line({ qty: 0 }),
    ];
    const out = stocked(lines);
    expect(out).toEqual(lines);
    for (const l of out) expect(l).not.toHaveProperty("stock");
    expect(out[0]!.rolls![0]).not.toHaveProperty("stockQty");
  });

  it("an empty line never refuses, even when its material cannot convert", () => {
    expect(withStockQty([line({ qty: 0 })], [{ ...jersey, mPerKg: undefined }]).ok).toBe(true);
    expect(withStockQty([], [])).toEqual({ ok: true, patch: [] });
  });

  it("the lines passed in are not changed", () => {
    const before = line({ rolls: [roll(100), roll(200)] });
    const copy = structuredClone(before);
    stocked([before]);
    expect(before).toEqual(copy);
  });
});

describe("refusals (R3)", () => {
  it.each([
    ["a rate of 0", line(), { ...jersey, mPerKg: 0 }, "Ember is kept in kg. Add its metres in one kilo on the material before you receive it in m."],
    ["kilos of a metre fabric", line({ materialId: "m2", uom: "kg" }), twill, "Twill is kept in m. Add its metres in one kilo on the material before you receive it in kg."],
    ["rolls with no roll length", line({ materialId: "m2", uom: "roll" }), { ...twill, mPerRoll: undefined }, "Twill is kept in m. Add its metres in one roll on the material before you receive it in roll."],
    ["metres of a piece", line({ materialId: "m3" }), zip, "Zip is kept in pcs and cannot be received in m."],
  ] as const)("%s", (_, l, m, error) => {
    expect(withStockQty([l], [m])).toEqual({ ok: false, error });
  });

  it("one line that cannot convert refuses the whole receipt", () => {
    expect(withStockQty([line(), line({ poLineId: "l2", uom: "pcs" })], [jersey])).toEqual({ ok: false, error: "Ember is kept in kg and cannot be received in pcs." });
  });

  it("too little: 0.002 m (0.0004 kg) is refused, 0.003 m (0.0007 kg) counts as 0.001 kg; one tiny roll refuses the line", () => {
    const error = "0.002 m of Ember is too little to count in kg.";
    expect(withStockQty([line({ qty: 0.002 })], [jersey])).toEqual({ ok: false, error });
    expect(stocked([line({ qty: 0.003 })])[0]!.stock).toEqual({ qty: 0.001, uom: "kg" });
    expect(withStockQty([line({ qty: 100.002, rolls: [roll(100), roll(0.002)] })], [jersey])).toEqual({ ok: false, error });
  });
});

describe("stored receipts (R5)", () => {
  it("a line without a stock figure still parses, and counts as it did", () => {
    const old = ReceiptLineSchema.parse(line({ rolls: [roll(100), roll(200)] }));
    expect(old).not.toHaveProperty("stock");
    expect([stockQtyOf(old), stockUomOf(old)]).toEqual([300, "m"]);
    expect(moves([old]).map((m) => m.qty)).toEqual([100, 200]);
  });

  it("a converted line survives the schema; a stock figure of 0 does not parse", () => {
    const [l] = stocked([line({ rolls: [roll(100), roll(200)] })]);
    expect(ReceiptLineSchema.parse(l)).toEqual(l);
    expect([stockQtyOf(l!), stockUomOf(l!)]).toEqual([65.217, "kg"]); // 21.739 + 43.478
    expect(ReceiptLineSchema.safeParse({ ...l, stock: { qty: 0, uom: "kg" } }).success).toBe(false);
  });
});

describe("convertQty keeps its answers", () => {
  it("2 decimals across units, untouched within one; convertExact does not round", () => {
    expect(convertQty(jersey, 1080, "m", "kg")).toBe(234.78);
    expect(convertQty(jersey, 26.0125, "kg", "m")).toBe(119.66);
    expect(convertQty(jersey, 7.12345, "m", "m")).toBe(7.12345);
    expect(convertQty(jersey, 1, "m", "roll")).toBeUndefined();
    expect(convertExact(jersey, 1080, "m", "kg")).toBeCloseTo(234.782609, 6);
  });
});
