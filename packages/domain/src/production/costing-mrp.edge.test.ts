// E19.4 edges: suggestMrp - x99 price points in paise, the GST band threshold on both sides, landed % on the same base as overhead, input refusals at their limits.
import { describe, expect, it } from "vitest";

import type { RateRule } from "../product/hsn";
import { suggestMrp } from "./costing";

const BAND: RateRule = { kind: "band", low: 5, upTo: 2500, high: 18 };
const FLAT0: RateRule = { kind: "flat", rate: 0 };
/** No overhead, landed or margin, so net = full cost = perGarment + job work. */
const bare = { jobWork: 0, overheadPct: 0, landedPct: 0, marginPct: 0, rule: FLAT0, styleMrp: 2499 };
const ok = (r: ReturnType<typeof suggestMrp>) => {
  if ("problem" in r) throw new Error(r.problem);
  return r;
};
const problem = (r: ReturnType<typeof suggestMrp>) => ("problem" in r ? r.problem : null);

describe("suggestMrp price point ending in 99 (R19, paise)", () => {
  it("p exactly 1,199.00 stays; 1,198.99 rises to 1,199; 1,199.01 goes to 1,299", () => {
    expect(ok(suggestMrp({ ...bare, perGarment: 1199 })).mrp).toBe(1199);
    expect(ok(suggestMrp({ ...bare, perGarment: 1198.99 })).mrp).toBe(1199);
    expect(ok(suggestMrp({ ...bare, perGarment: 1199.01 })).mrp).toBe(1299);
  });

  it("a float sum that lands on 1,199.00 is treated as exactly 1,199", () => {
    // 1099.1 + 99.9 is not exactly 1199 in binary floating point
    expect(ok(suggestMrp({ ...bare, perGarment: 1099.1, jobWork: 99.9 })).mrp).toBe(1199);
  });

  it("p just above 99 (99.99) goes to 199; a zero cost gives 99 at 100 % margin", () => {
    expect(ok(suggestMrp({ ...bare, perGarment: 99.99 })).mrp).toBe(199);
    const zero = ok(suggestMrp({ ...bare, perGarment: 0 }));
    expect([zero.fullCost, zero.mrp, zero.marginPct]).toEqual([0, 99, 100]);
  });
});

describe("suggestMrp GST band at the 2,500 threshold (R19)", () => {
  it("below: net 2,475 → p 2,598.75 → MRP 2,599 stays at the low 5 %", () => {
    const r = ok(suggestMrp({ ...bare, rule: BAND, perGarment: 2475 }));
    expect([r.mrp, r.gstPct, r.netAtMrp, r.gstInMrp, r.marginPct]).toEqual([2599, 5, 2475.24, 123.76, 0]);
  });

  it("above: net 2,480 → 5 % pass 2,699 is past the band, so the 18 % pass gives 2,999", () => {
    const r = ok(suggestMrp({ ...bare, rule: BAND, perGarment: 2480 }));
    expect([r.mrp, r.gstPct, r.netAtMrp, r.gstInMrp, r.marginPct]).toEqual([2999, 18, 2541.53, 457.47, 2.4]);
  });

  it("net exactly 2,500 → p 2,625 → 2,699 crosses; 18 % pass 2,950 → 2,999", () => {
    const r = ok(suggestMrp({ ...bare, rule: BAND, perGarment: 2500 }));
    expect([r.mrp, r.gstPct]).toEqual([2999, 18]);
  });

  it("current margin takes the rate at the style MRP: 2,625 is still 5 %, 2,625.01 is 18 %", () => {
    const at = (styleMrp: number) => ok(suggestMrp({ ...bare, rule: BAND, perGarment: 1000, marginPct: 75, styleMrp })).currentMarginPct;
    expect(at(2625)).toBe(60); // 2,625 / 1.05 = 2,500.00; (2,500 - 1,000) / 2,500
    expect(at(2625.01)).toBe(55); // 2,625.01 / 1.18 = 2,224.58; 1,224.58 / 2,224.58 = 55.0 %
  });

  it("a flat 18 % rule takes one pass even under 2,500, and the current margin uses 18 % too", () => {
    const r = ok(suggestMrp({ ...bare, rule: { kind: "flat", rate: 18 }, perGarment: 100 }));
    expect([r.mrp, r.gstPct, r.netAtMrp, r.gstInMrp, r.currentMarginPct]).toEqual([199, 18, 168.64, 30.36, 95.3]);
  });

  it("a flat 0 % rule has no GST in the MRP", () => {
    const r = ok(suggestMrp({ ...bare, perGarment: 150 }));
    expect([r.mrp, r.gstPct, r.gstInMrp, r.netAtMrp]).toEqual([199, 0, 0, 199]);
  });
});

describe("suggestMrp full cost (R18)", () => {
  it("landed % is taken on the same base as overhead, not on base + overhead", () => {
    expect(ok(suggestMrp({ ...bare, perGarment: 100, overheadPct: 10, landedPct: 10 })).fullCost).toBe(120);
    expect(ok(suggestMrp({ ...bare, perGarment: 200, jobWork: 50, overheadPct: 10, landedPct: 4 })).fullCost).toBe(285);
    // 33.33: overhead 3.33, landed 3.33 → 39.99 (landed on base + overhead would give 3.67 → 40.00)
    expect(ok(suggestMrp({ ...bare, perGarment: 33.33, overheadPct: 10, landedPct: 10 })).fullCost).toBe(39.99);
  });

  it("margin 0: the MRP covers cost + GST only, with a small non-negative margin", () => {
    const r = ok(suggestMrp({ ...bare, rule: BAND, perGarment: 253.56, overheadPct: 10 }));
    expect([r.fullCost, r.mrp, r.netAtMrp, r.gstInMrp, r.marginPct]).toEqual([278.92, 299, 284.76, 14.24, 2.1]);
  });
});

describe("suggestMrp refusals at their limits (R20)", () => {
  const p = { ...bare, rule: BAND, perGarment: 100 };
  const OVER = "Enter overhead as a percent, 0 to 100.";
  const LANDED = "Enter landed cost as a percent, 0 to 100.";
  const MARGIN = "Enter a margin of 0 to 99 percent.";
  const JOB = "Enter job work in rupees, zero or more.";

  it("overhead: 0 and 100 accepted; -0.01, 100.01 and not-a-number refused", () => {
    expect(problem(suggestMrp({ ...p, overheadPct: 0 }))).toBeNull();
    expect(problem(suggestMrp({ ...p, overheadPct: 100 }))).toBeNull();
    for (const v of [-0.01, 100.01, Number.NaN]) expect(problem(suggestMrp({ ...p, overheadPct: v }))).toBe(OVER);
  });

  it("landed: 0 and 100 accepted; -0.01, 101 and not-a-number refused", () => {
    expect(problem(suggestMrp({ ...p, landedPct: 100 }))).toBeNull();
    for (const v of [-0.01, 101, Number.NaN]) expect(problem(suggestMrp({ ...p, landedPct: v }))).toBe(LANDED);
  });

  it("margin: 0 and 99 accepted; 99.01, -1 and not-a-number refused", () => {
    expect(problem(suggestMrp({ ...p, marginPct: 99 }))).toBeNull();
    for (const v of [99.01, -1, Number.NaN]) expect(problem(suggestMrp({ ...p, marginPct: v }))).toBe(MARGIN);
  });

  it("job work: 0 accepted; -0.01, infinity and not-a-number refused", () => {
    expect(problem(suggestMrp({ ...p, jobWork: 0 }))).toBeNull();
    for (const v of [-0.01, Number.POSITIVE_INFINITY, Number.NaN]) expect(problem(suggestMrp({ ...p, jobWork: v }))).toBe(JOB);
  });
});
