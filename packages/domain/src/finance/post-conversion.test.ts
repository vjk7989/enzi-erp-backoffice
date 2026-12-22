import { describe, expect, it } from "vitest";
import type { Style } from "../product/style";
import type { Conversion } from "../stock/conversion";
import { conversionCostEvents, postConversion } from "./post-conversion";

const style = (code: string, mrp: number, cost: number) => ({ code, mrp, cost }) as Style;
const styles = [style("PACE-TEE", 2499, 820), style("ARCH-CAP", 1299, 380)];
const BONE = "sku-pace-tee-bone-m";
const EMBER = "sku-pace-tee-ember-m";
const CAP = "sku-arch-cap-charcoal-m";
const conv = (n: number, over: Partial<Conversion> = {}): Conversion => {
  const at = `2026-12-${9 + n}T09:00:00.000Z`;
  return {
    id: `cnv-${n}`, number: `CNV-00000${n}`, locationId: "loc-bhw", from: { skuId: BONE, qty: 2 }, outputs: [{ skuId: EMBER, qty: 2 }],
    extraCost: 50, note: "", by: "Tester", at, createdAt: at, updatedAt: at, ...over,
  };
};
const lines = (j: ReturnType<typeof postConversion>) => (typeof j === "string" ? j : j.lines.map((l) => [l.account, l.debit, l.credit]));

describe("conversion posting", () => {
  it("posts the convert example, with or without its own cost events", () => {
    const c = conv(1);
    const events = conversionCostEvents([c], [], styles);
    expect(events).toMatchObject([{ kind: "transferIn", companyId: "co-in", skuId: EMBER, qty: 2, valueMinor: 169_000 }]);
    const expected = [["1300", 169_000, 0], ["1300", 0, 164_000], ["1330", 0, 5_000]];
    expect(lines(postConversion(c, [], styles))).toEqual(expected);
    expect(lines(postConversion(c, events, styles))).toEqual(expected);
    expect(postConversion(c, [], styles)).toMatchObject({ companyId: "co-in", memo: "Conversion CNV-000001", source: { type: "stock-conversion", id: "cnv-1" } });
  });

  it("drops a zero extra cost", () => {
    expect(lines(postConversion(conv(1, { extraCost: 0 }), [], styles))).toEqual([["1300", 164_000, 0], ["1300", 0, 164_000]]);
  });

  it("refuses an input with no cost and leaves it out of the events", () => {
    const c = conv(1, { from: { skuId: "sku-gone-x-m", qty: 1 } });
    expect(postConversion(c, [], styles)).toMatch(/^Conversion CNV-000001: No cost for sku-gone-x-m on 2026-12-10$/);
    expect(conversionCostEvents([c], [], styles)).toEqual([]);
  });

  it("refuses an output with no MRP, naming the first, and leaves it out of the events", () => {
    const c = conv(1, { outputs: [{ skuId: EMBER, qty: 1 }, { skuId: "sku-gone-x-m", qty: 1 }, { skuId: "sku-gone-y-m", qty: 1 }] });
    expect(postConversion(c, [], styles)).toBe("Conversion CNV-000001: No MRP for sku-gone-x-m");
    expect(conversionCostEvents([c], [], styles)).toEqual([]);
  });

  it("splits by MRP x qty, exact", () => {
    const c = conv(2, { outputs: [{ skuId: EMBER, qty: 1 }, { skuId: CAP, qty: 1 }], extraCost: 30 });
    expect(conversionCostEvents([c], [], styles).map((e) => "valueMinor" in e && e.valueMinor)).toEqual([109_882, 57_118]);
  });

  it("uses the new average down a chain, and a later reverse does not change an earlier value", () => {
    const first = conv(1);
    const second = conv(2, { from: { skuId: EMBER, qty: 1 }, outputs: [{ skuId: CAP, qty: 1 }], extraCost: 0 });
    const back = conv(3, { from: { skuId: CAP, qty: 1 }, outputs: [{ skuId: BONE, qty: 1 }] });
    const sameDay = { ...back, at: first.at, number: "CNV-000003" };
    const events = conversionCostEvents([sameDay, second, first], [], styles);
    expect(events.find((e) => e.skuId === CAP)).toMatchObject({ valueMinor: 84_500 });
    expect(lines(postConversion(second, events, styles))).toEqual([["1300", 84_500, 0], ["1300", 0, 84_500]]);
    expect(lines(postConversion(first, events, styles))).toEqual([["1300", 169_000, 0], ["1300", 0, 164_000], ["1330", 0, 5_000]]);
  });
});
