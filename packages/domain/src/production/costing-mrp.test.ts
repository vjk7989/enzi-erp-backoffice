import { describe, expect, it } from "vitest";

import type { RateRule } from "../product/hsn";
import { PRICE_DEFAULTS, suggestMrp } from "./costing";

const BAND: RateRule = { kind: "band", low: 5, upTo: 2500, high: 18 };
const base = { jobWork: 0, overheadPct: 10, landedPct: 0, marginPct: 75, rule: BAND, styleMrp: 2499 };
const ok = (r: ReturnType<typeof suggestMrp>) => {
  if ("problem" in r) throw new Error(r.problem);
  return r;
};

describe("suggestMrp", () => {
  it("defaults", () => {
    expect(PRICE_DEFAULTS).toEqual({ jobWork: 0, overheadPct: 10, landedPct: 0, marginPct: 75 });
    expect(ok(suggestMrp({ ...base, perGarment: 253.56 }))).toEqual({
      fullCost: 278.92, mrp: 1199, gstPct: 5, gstInMrp: 57.1, netAtMrp: 1141.9, marginPct: 75.6, currentMarginPct: 88.3,
    });
  });
  it("job work 6 gives 1,299", () => {
    const r = ok(suggestMrp({ ...base, perGarment: 253.56, jobWork: 6 }));
    expect([r.fullCost, r.mrp, r.gstInMrp, r.marginPct]).toEqual([285.52, 1299, 61.86, 76.9]);
  });
  it("band crossing goes to 18 %", () => {
    const r = ok(suggestMrp({ ...base, perGarment: 636.36, overheadPct: 10 }));
    expect(r.fullCost).toBe(700);
    expect([r.mrp, r.gstPct, r.gstInMrp, r.marginPct]).toEqual([3399, 18, 518.49, 75.7]);
  });
  it("margin 0 and 99; 100 refused", () => {
    expect(ok(suggestMrp({ ...base, perGarment: 100, marginPct: 0 })).mrp).toBe(199);
    expect(ok(suggestMrp({ ...base, perGarment: 100, marginPct: 99 })).mrp % 100).toBe(99);
    expect(suggestMrp({ ...base, perGarment: 100, marginPct: 100 })).toEqual({ problem: "Enter a margin of 0 to 99 percent." });
  });
  it("refuses bad inputs", () => {
    expect(suggestMrp({ ...base, perGarment: 100, overheadPct: 101 })).toEqual({ problem: "Enter overhead as a percent, 0 to 100." });
    expect(suggestMrp({ ...base, perGarment: 100, landedPct: -1 })).toEqual({ problem: "Enter landed cost as a percent, 0 to 100." });
    expect(suggestMrp({ ...base, perGarment: 100, jobWork: -1 })).toEqual({ problem: "Enter job work in rupees, zero or more." });
    expect(suggestMrp({ ...base, perGarment: 100, jobWork: Number.NaN })).toEqual({ problem: "Enter job work in rupees, zero or more." });
  });
  it("a price exactly at x99 stays; p = 50 gives 99", () => {
    // full 100, margin 0, flat 0 % tax: p = 99 exactly
    const flat0: RateRule = { kind: "flat", rate: 0 };
    expect(ok(suggestMrp({ ...base, rule: flat0, perGarment: 90, overheadPct: 0, marginPct: 0, jobWork: 9 })).mrp).toBe(99);
    expect(ok(suggestMrp({ ...base, rule: flat0, perGarment: 50, overheadPct: 0, marginPct: 0 })).mrp).toBe(99);
    expect(ok(suggestMrp({ ...base, rule: flat0, perGarment: 1199, overheadPct: 0, marginPct: 0 })).mrp).toBe(1199);
  });
  it("flat 5 % takes one pass", () => {
    const r = ok(suggestMrp({ ...base, rule: { kind: "flat", rate: 5 }, perGarment: 636.36 }));
    expect([r.mrp, r.gstPct]).toEqual([2999, 5]);
  });
  it("style MRP 0 gives no current margin", () => {
    expect(ok(suggestMrp({ ...base, perGarment: 253.56, styleMrp: 0 })).currentMarginPct).toBeNull();
  });
});
