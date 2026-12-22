import { describe, expect, it } from "vitest";
import type { Style } from "../product/style";
import type { Conversion } from "../stock/conversion";
import { conversionCostEvents, postConversion } from "./post-conversion";
import type { CostEvent } from "./valuation";

// E7.2 edge cases: R7 money correctness (balance to the paisa, exact split, chain, same-day reverse, local day).
const style = (code: string, mrp: number, cost: number) => ({ code, mrp, cost }) as Style;
const styles = [style("PACE-TEE", 2499, 820), style("ARCH-CAP", 1299, 380)];
const BONE = "sku-pace-tee-bone-m";
const EMBER = "sku-pace-tee-ember-m";
const CHAR = "sku-pace-tee-charcoal-m";
const CAP = "sku-arch-cap-charcoal-m";

/** Local wall-clock time as an ISO instant, so dayOf gives the local calendar day whatever the runner's zone. */
const local = (y: number, m: number, d: number, hh: number, mm: number) => new Date(y, m - 1, d, hh, mm).toISOString();
const DAY10 = local(2026, 12, 10, 9, 0);

const conv = (over: Partial<Conversion> = {}): Conversion => ({
  id: "cnv-1", number: "CNV-000001", locationId: "loc-bhw", from: { skuId: BONE, qty: 2 }, outputs: [{ skuId: EMBER, qty: 2 }],
  extraCost: 50, note: "", by: "Tester", at: DAY10, createdAt: DAY10, updatedAt: DAY10, ...over,
});
const receipt = (skuId: string, date: string, qty: number, valueMinor: number, seq = 0): CostEvent => ({
  kind: "receipt", companyId: "co-in", skuId, date, seq, qty, valueMinor,
});
const lines = (j: ReturnType<typeof postConversion>) => (typeof j === "string" ? j : j.lines.map((l) => [l.account, l.debit, l.credit]));
const values = (evs: readonly CostEvent[]) => evs.map((e) => ("valueMinor" in e ? e.valueMinor : NaN));
const balanced = (j: ReturnType<typeof postConversion>) => {
  if (typeof j === "string") throw new Error(j);
  return j.lines.reduce((s, l) => s + l.debit, 0) === j.lines.reduce((s, l) => s + l.credit, 0);
};

describe("E7.2 postConversion journal (R7)", () => {
  it("balances to the paisa for awkward extra costs, Cr 1330 = the extra in paise", () => {
    for (const [extraCost, paise] of [[0.01, 1], [0.07, 7], [0.29, 29], [33.33, 3_333], [1234.56, 123_456]] as const) {
      const j = postConversion(conv({ extraCost }), [], styles);
      expect(lines(j)).toEqual([["1300", 164_000 + paise, 0], ["1300", 0, 164_000], ["1330", 0, paise]]);
      expect(balanced(j)).toBe(true);
    }
  });

  it("values a part of an odd-valued stock exactly and the cost event equals the debit", () => {
    // 3 Bone received for 100,001 paise: 2 of them are worth 66,667 (largest remainder gives the odd paisa to the 1 left).
    const base = [receipt(BONE, "2026-12-01", 3, 100_001)];
    const c = conv({ extraCost: 0.29 });
    expect(lines(postConversion(c, base, styles))).toEqual([["1300", 66_696, 0], ["1300", 0, 66_667], ["1330", 0, 29]]);
    expect(values(conversionCostEvents([c], base, styles))).toEqual([66_696]);
  });

  it("posts the R7 split example and a zero-extra split as two lines", () => {
    const split = conv({ id: "cnv-2", number: "CNV-000002", outputs: [{ skuId: EMBER, qty: 1 }, { skuId: CAP, qty: 1 }], extraCost: 30 });
    expect(lines(postConversion(split, [], styles))).toEqual([["1300", 167_000, 0], ["1300", 0, 164_000], ["1330", 0, 3_000]]);
    expect(values(conversionCostEvents([split], [], styles))).toEqual([109_882, 57_118]);
    expect(lines(postConversion({ ...split, extraCost: 0 }, [], styles))).toEqual([["1300", 164_000, 0], ["1300", 0, 164_000]]);
  });

  it("refuses with the exact sentence when the input has no cost, and emits no event for it", () => {
    const c = conv({ from: { skuId: "sku-gone-x-m", qty: 1 } });
    expect(postConversion(c, [], styles)).toBe("Conversion CNV-000001: No cost for sku-gone-x-m on 2026-12-10");
    expect(postConversion(conv(), [], [])).toBe(`Conversion CNV-000001: No cost for ${BONE} on 2026-12-10`);
    expect(conversionCostEvents([c], [], styles)).toEqual([]);
  });
});

describe("E7.2 conversionCostEvents split (R7)", () => {
  it("gives a tie to the earlier output, in the order the outputs are listed", () => {
    // 1 Bone (82,000) + 0.01 = 82,001 over two outputs of equal MRP x qty
    const a = conv({ from: { skuId: BONE, qty: 1 }, outputs: [{ skuId: EMBER, qty: 1 }, { skuId: CHAR, qty: 1 }], extraCost: 0.01 });
    expect(conversionCostEvents([a], [], styles).map((e) => [e.skuId, "valueMinor" in e && e.valueMinor])).toEqual([[EMBER, 41_001], [CHAR, 41_000]]);
    const b = { ...a, outputs: [...a.outputs].reverse() };
    expect(conversionCostEvents([b], [], styles).map((e) => [e.skuId, "valueMinor" in e && e.valueMinor])).toEqual([[CHAR, 41_001], [EMBER, 41_000]]);
  });

  it("weights by MRP x qty, sums exactly to the journal debit, and carries qty, day and transferIn", () => {
    const c = conv({ from: { skuId: BONE, qty: 3 }, outputs: [{ skuId: EMBER, qty: 2 }, { skuId: CAP, qty: 1 }, { skuId: CHAR, qty: 1 }], extraCost: 0.05 });
    const evs = conversionCostEvents([c], [], styles);
    const total = 246_005;
    expect(values(evs).reduce((s, v) => s + v, 0)).toBe(total);
    expect(lines(postConversion(c, evs, styles))).toEqual([["1300", total, 0], ["1300", 0, 246_000], ["1330", 0, 5]]);
    expect(evs.map((e) => [e.kind, e.companyId, e.skuId, e.date, "qty" in e && e.qty])).toEqual([
      ["transferIn", "co-in", EMBER, "2026-12-10", 2],
      ["transferIn", "co-in", CAP, "2026-12-10", 1],
      ["transferIn", "co-in", CHAR, "2026-12-10", 1],
    ]);
    // Ember 2 x 2,499 outweighs Charcoal 1 x 2,499 two to one
    const [ember, , char] = values(evs);
    expect(Math.abs(ember! - 2 * char!)).toBeLessThanOrEqual(2);
  });
});

describe("E7.2 order: chain, same-day reverse, local day", () => {
  it("values the second link of a chain at the first link's new average", () => {
    const base = [receipt(EMBER, "2026-12-01", 2, 180_000)];
    const first = conv();
    const second = conv({ id: "cnv-2", number: "CNV-000002", at: local(2026, 12, 11, 9, 0), from: { skuId: EMBER, qty: 1 }, outputs: [{ skuId: CAP, qty: 1 }], extraCost: 0 });
    // given out of order on purpose
    const evs = conversionCostEvents([second, first], base, styles);
    // Ember: 180,000 + 169,000 over 4 pieces = 87,250 each, not the 90,000 of the receipt alone
    expect(evs.map((e) => [e.skuId, "valueMinor" in e && e.valueMinor])).toEqual([[EMBER, 169_000], [CAP, 87_250]]);
    expect(lines(postConversion(second, [...base, ...evs], styles))).toEqual([["1300", 87_250, 0], ["1300", 0, 87_250]]);
  });

  it("a same-day reverse values consistently and does not change the first journal", () => {
    const there = conv();
    const back = conv({ id: "cnv-2", number: "CNV-000002", at: local(2026, 12, 10, 15, 0), from: { skuId: EMBER, qty: 2 }, outputs: [{ skuId: BONE, qty: 2 }], extraCost: 0 });
    const evs = conversionCostEvents([back, there], [], styles);
    expect(evs.map((e) => [e.skuId, "valueMinor" in e && e.valueMinor])).toEqual([[EMBER, 169_000], [BONE, 169_000]]);
    expect(lines(postConversion(back, evs, styles))).toEqual([["1300", 169_000, 0], ["1300", 0, 169_000]]);
    expect(lines(postConversion(there, evs, styles))).toEqual([["1300", 169_000, 0], ["1300", 0, 164_000], ["1330", 0, 5_000]]);
    // same instant: the number decides the order
    const tie = { ...back, at: there.at };
    expect(values(conversionCostEvents([tie, there], [], styles))).toEqual([169_000, 169_000]);
    expect(lines(postConversion(tie, conversionCostEvents([tie, there], [], styles), styles))).toEqual([["1300", 169_000, 0], ["1300", 0, 169_000]]);
  });

  it("uses the local day near midnight for the journal date, the event date and which costs count", () => {
    const base = [receipt(BONE, "2026-12-10", 2, 150_000), receipt(BONE, "2026-12-11", 2, 250_000)];
    const late = conv({ at: local(2026, 12, 10, 23, 30), extraCost: 0 });
    const j = postConversion(late, base, styles);
    expect(typeof j !== "string" && j.date).toBe("2026-12-10");
    expect(lines(j)).toEqual([["1300", 150_000, 0], ["1300", 0, 150_000]]);
    expect(conversionCostEvents([late], base, styles)[0]).toMatchObject({ date: "2026-12-10", valueMinor: 150_000 });

    const early = conv({ at: local(2026, 12, 11, 0, 15), extraCost: 0 });
    const k = postConversion(early, base, styles);
    expect(typeof k !== "string" && k.date).toBe("2026-12-11");
    // 4 pieces worth 400,000 by then: 2 are worth 200,000
    expect(lines(k)).toEqual([["1300", 200_000, 0], ["1300", 0, 200_000]]);
    expect(postConversion(conv({ at: local(2026, 12, 10, 23, 59), from: { skuId: "sku-gone-x-m", qty: 1 } }), [], styles)).toBe(
      "Conversion CNV-000001: No cost for sku-gone-x-m on 2026-12-10",
    );
  });
});
