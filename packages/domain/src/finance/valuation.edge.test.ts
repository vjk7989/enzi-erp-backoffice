import { describe, expect, it } from "vitest";

import type { Style } from "../product/style";
import type { Movement } from "../stock/ledger";
import { averageCosts, cogs, standardVsActual, stockValue, type CostEvent, type SkuCost } from "./valuation";

const co = "co-in";
const other = "co-uk";
const D1 = "2026-03-01";
const D2 = "2026-03-02";
const D3 = "2026-03-03";
const D4 = "2026-03-04";

const receipt = (skuId: string, date: string, seq: number, qty: number, valueMinor: number, companyId = co): CostEvent => ({ kind: "receipt", companyId, skuId, date, seq, qty, valueMinor });
const transferIn = (skuId: string, date: string, seq: number, qty: number, valueMinor: number): CostEvent => ({ kind: "transferIn", companyId: co, skuId, date, seq, qty, valueMinor });
const landed = (skuId: string, date: string, seq: number, valueMinor: number): CostEvent => ({ kind: "landed", companyId: co, skuId, date, seq, valueMinor });
const capitalise = (skuId: string, date: string, seq: number, valueMinor: number): CostEvent => ({ kind: "capitalisation", companyId: co, skuId, date, seq, valueMinor });
const issue = (skuId: string, date: string, seq: number, qty: number, companyId = co): CostEvent => ({ kind: "issue", companyId, skuId, date, seq, qty });

const mkStyle = (code: string, cost: number, name = code): Style =>
  ({ id: code, createdAt: "", updatedAt: "", code, name, category: "tops", gender: "unisex", season: "ss", colours: [{ code: "EMBER", name: "Ember", hex: "#f00" }], sizes: ["S", "XL"], mrp: 999, cost, hsn: "6109", status: "active", launchOn: undefined }) as unknown as Style;

const tee = mkStyle("PACE-TEE", 250, "Pace Tee");
const gXL = "sku-pace-tee-ember-xl";
const gS = "sku-pace-tee-ember-s";
const mat = "mat-cotton";

const costsOf = (events: readonly CostEvent[], asOf: string, styles?: readonly Style[], skuIds?: readonly string[]) => {
  const r = averageCosts(events, { companyId: co, asOf, styles, skuIds });
  if (!r.ok) throw new Error(`setup: ${r.error}`);
  return r.patch;
};

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

describe("averageCosts edges (AC1)", () => {
  it("weights receipts at different rates: 100@10 + 50@13 -> 11", () => {
    const p = costsOf([receipt(mat, D1, 1, 100, 1000), receipt(mat, D2, 1, 50, 650)], D2);
    expect(p.costs[mat]).toEqual({ qty: 150, valueMinor: 1650, avgMinor: 11, standard: false });
  });

  it("transferIn behaves like a receipt", () => {
    const p = costsOf([receipt(mat, D1, 1, 100, 1000), transferIn(mat, D2, 1, 50, 650)], D2);
    expect(p.costs[mat]).toMatchObject({ qty: 150, valueMinor: 1650, avgMinor: 11 });
  });

  it("landed cost raises the average without changing qty", () => {
    const p = costsOf([receipt(mat, D1, 1, 10, 1000), landed(mat, D2, 1, 250)], D2);
    expect(p.costs[mat]).toMatchObject({ qty: 10, valueMinor: 1250, avgMinor: 125 });
  });

  it("landed before any receipt holds value at zero qty, then is absorbed by the next receipt", () => {
    const before = costsOf([landed(mat, D1, 1, 500), receipt(mat, D2, 1, 10, 1000)], D1);
    expect(before.costs[mat]).toEqual({ qty: 0, valueMinor: 500, avgMinor: 0, standard: false });
    const after = costsOf([landed(mat, D1, 1, 500), receipt(mat, D2, 1, 10, 1000)], D2);
    expect(after.costs[mat]).toMatchObject({ qty: 10, valueMinor: 1500, avgMinor: 150 });
  });

  it("zero-value landed and capitalisation are accepted", () => {
    const p = costsOf([receipt(mat, D1, 1, 4, 400), landed(mat, D2, 1, 0), capitalise(mat, D2, 2, 0)], D2);
    expect(p.costs[mat]).toMatchObject({ qty: 4, valueMinor: 400, avgMinor: 100 });
  });

  it("issue, receipt, issue moves at the running average", () => {
    const ev = [receipt(mat, D1, 1, 10, 10000), issue(mat, D2, 1, 4), receipt(mat, D3, 1, 6, 18000), issue(mat, D4, 1, 3)];
    expect(costsOf(ev, D2).costs[mat]).toMatchObject({ qty: 6, valueMinor: 6000, avgMinor: 1000 });
    expect(costsOf(ev, D3).costs[mat]).toMatchObject({ qty: 12, valueMinor: 24000, avgMinor: 2000 });
    expect(costsOf(ev, D4).costs[mat]).toMatchObject({ qty: 9, valueMinor: 18000, avgMinor: 2000 });
  });

  it("issue exactly equal to on-hand leaves value exactly 0 and keeps the last average", () => {
    const p = costsOf([receipt(mat, D1, 1, 3, 1000), issue(mat, D2, 1, 3)], D2);
    expect(p.costs[mat]).toEqual({ qty: 0, valueMinor: 0, avgMinor: 333, standard: false });
  });

  it("issue above on-hand floors at 0, then a later receipt starts fresh", () => {
    const ev = [receipt(mat, D1, 1, 2, 600), issue(mat, D2, 1, 5), receipt(mat, D3, 1, 4, 2000)];
    expect(costsOf(ev, D2).costs[mat]).toMatchObject({ qty: 0, valueMinor: 0, avgMinor: 300 });
    expect(costsOf(ev, D3).costs[mat]).toMatchObject({ qty: 4, valueMinor: 2000, avgMinor: 500 });
  });

  it("rounding residue across many issues: value never negative, issued values sum exactly", () => {
    const ev: CostEvent[] = [receipt(mat, D1, 0, 7, 1000)];
    for (let i = 1; i <= 7; i++) ev.push(issue(mat, D2, i, 1));
    let prev = 1000;
    let issued = 0;
    for (let i = 1; i <= 7; i++) {
      const p = costsOf(ev.slice(0, i + 1), D2).costs[mat]!;
      expect(p.valueMinor).toBeGreaterThanOrEqual(0);
      const step = prev - p.valueMinor;
      expect(step === 142 || step === 143).toBe(true);
      issued += step;
      prev = p.valueMinor;
    }
    expect(issued).toBe(1000);
    expect(prev).toBe(0);
  });

  it("fractional quantities to 3 decimals stay exact", () => {
    const p = costsOf([receipt(mat, D1, 1, 0.1, 100), receipt(mat, D1, 2, 0.2, 200), issue(mat, D2, 1, 0.3)], D2);
    expect(p.costs[mat]).toMatchObject({ qty: 0, valueMinor: 0, avgMinor: 1000 });
  });

  it("same date orders by seq, not array order", () => {
    // issue at seq 1 precedes the receipt at seq 2, so it finds nothing to cost
    const p = costsOf([receipt(mat, D1, 2, 10, 2000), issue(mat, D1, 1, 5)], D1);
    expect(p.costs[mat]).toMatchObject({ qty: 10, valueMinor: 2000 });
    const q = costsOf([issue(mat, D1, 2, 5), receipt(mat, D1, 1, 10, 2000)], D1);
    expect(q.costs[mat]).toMatchObject({ qty: 5, valueMinor: 1000 });
  });

  it("asOf is inclusive on the boundary and excludes the next day", () => {
    const ev = [receipt(mat, D1, 1, 10, 1000), receipt(mat, D2, 1, 10, 3000)];
    expect(costsOf(ev, D2).costs[mat]).toMatchObject({ qty: 20, valueMinor: 4000 });
    expect(costsOf(ev, D1).costs[mat]).toMatchObject({ qty: 10, valueMinor: 1000 });
  });

  it("asOf before every event: a material with only future events is missing, a garment falls back to standard", () => {
    const p = costsOf([receipt(mat, D2, 1, 1, 1), receipt(gXL, D2, 1, 1, 1)], D1, [tee]);
    expect(p.missing).toEqual([mat]);
    expect(p.costs[gXL]).toEqual({ qty: 0, valueMinor: 0, avgMinor: 25000, standard: true });
  });

  it("other companies' events neither cost nor list a SKU", () => {
    const p = costsOf([receipt("mat-uk", D1, 1, 5, 500, other), issue(mat, D1, 1, 1, other)], D1);
    expect(p).toEqual({ costs: {}, missing: [] });
  });

  it("empty events and no skuIds give an empty result", () => {
    expect(averageCosts([], { companyId: co, asOf: D1 })).toEqual({ ok: true, patch: { costs: {}, missing: [] } });
  });

  it("refuses invalid quantities on receipts and issues (even for uncosted SKUs)", () => {
    for (const q of [0, -1, 1.0005, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(averageCosts([receipt(mat, D1, 1, q, 100)], { companyId: co, asOf: D1 }).ok).toBe(false);
      expect(averageCosts([issue("mat-none", D1, 1, q)], { companyId: co, asOf: D1 }).ok).toBe(false);
    }
    expect(averageCosts([receipt(mat, D1, 1, 0.001, 1)], { companyId: co, asOf: D1 }).ok).toBe(true);
  });

  it("refuses negative, fractional or unsafe values", () => {
    for (const v of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
      expect(averageCosts([receipt(mat, D1, 1, 1, v)], { companyId: co, asOf: D1 }).ok).toBe(false);
      expect(averageCosts([landed(mat, D1, 1, v)], { companyId: co, asOf: D1 }).ok).toBe(false);
    }
  });

  it("invalid events outside the window or for other companies are ignored, not refused", () => {
    expect(averageCosts([receipt(mat, D2, 1, -1, -1), receipt(mat, D1, 1, -1, -1, other)], { companyId: co, asOf: D1 }).ok).toBe(true);
  });

  it("huge values: safe max is held, one more unit is refused", () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(costsOf([receipt(mat, D1, 1, 1000, max)], D1).costs[mat]).toMatchObject({ valueMinor: max, avgMinor: 9007199254741 });
    const r = averageCosts([receipt(mat, D1, 1, 1, max), landed(mat, D1, 2, 1)], { companyId: co, asOf: D1 });
    expect(r.ok).toBe(false);
  });

  it("does not mutate frozen inputs and is repeatable", () => {
    const ev = deepFreeze([issue(mat, D2, 1, 1), receipt(mat, D1, 1, 3, 1000)]);
    const styles = deepFreeze([tee]);
    const a = averageCosts(ev, { companyId: co, asOf: D2, styles, skuIds: deepFreeze([gXL]) });
    expect(a.ok).toBe(true);
    expect(ev[0]!.kind).toBe("issue");
    expect(averageCosts(ev, { companyId: co, asOf: D2, styles, skuIds: [gXL] })).toEqual(a);
  });
});

describe("standard fallback and missing (AC2)", () => {
  it("Style.cost with paise converts to minor exactly", () => {
    const p = costsOf([], D1, [mkStyle("PACE-TEE", 249.99)], [gXL]);
    expect(p.costs[gXL]).toEqual({ qty: 0, valueMinor: 0, avgMinor: 24999, standard: true });
  });

  it("matches the style code case-insensitively and does not confuse a prefix style", () => {
    const p = costsOf([], D1, [mkStyle("PACE", 100)], [gXL]);
    expect(p.missing).toEqual([gXL]);
  });

  it("materials, unknown styles and unparseable garment ids are missing, sorted and unique", () => {
    const p = costsOf([], D1, [tee], ["sku-zed-tee-ember-xl", mat, "sku-pace-tee-ember-xxxl", mat, "mat-a"]);
    expect(p.missing).toEqual(["mat-a", mat, "sku-pace-tee-ember-xxxl", "sku-zed-tee-ember-xl"]);
    expect(p.costs).toEqual({});
  });

  it("a material is missing even if a style shares its code", () => {
    const p = costsOf([], D1, [mkStyle("COTTON", 10)], [mat]);
    expect(p.missing).toEqual([mat]);
  });

  it("a costed-in garment is not standard even when a style exists", () => {
    const p = costsOf([receipt(gXL, D1, 1, 2, 54000)], D1, [tee]);
    expect(p.costs[gXL]).toMatchObject({ avgMinor: 27000, standard: false });
  });
});

describe("cogs edges (AC3)", () => {
  const ev = [receipt(mat, D1, 1, 3, 1000)];

  it("full on-hand qty costs the exact value, no rounding residue", () => {
    expect(cogs(ev, mat, 3, co, D1)).toEqual({ ok: true, patch: { valueMinor: 1000, avgMinor: 333, standard: false } });
  });

  it("partial qty takes an exact share of the value", () => {
    expect(cogs(ev, mat, 1.5, co, D1)).toMatchObject({ ok: true, patch: { valueMinor: 500 } });
  });

  it("above the costed qty costs the full qty at the average", () => {
    expect(cogs(ev, mat, 5, co, D1)).toMatchObject({ ok: true, patch: { valueMinor: 1665, avgMinor: 333 } });
  });

  it("leaves out the issue of the costed day itself: an exact share of the full stock", () => {
    // 2/3 of 1000 = 666.67
    expect(cogs([...ev, issue(mat, D2, 1, 3)], mat, 2, co, D2)).toMatchObject({ ok: true, patch: { valueMinor: 667, avgMinor: 333, standard: false } });
  });

  it("on a later day, after stock is emptied, costs at the kept last average", () => {
    // nothing held, so 2 x 333
    expect(cogs([...ev, issue(mat, D2, 1, 3)], mat, 2, co, D3)).toMatchObject({ ok: true, patch: { valueMinor: 666, avgMinor: 333, standard: false } });
  });

  it("is deterministic: events on later dates never change the result", () => {
    const a = cogs(ev, mat, 2, co, D1);
    const b = cogs([...ev, receipt(mat, D2, 1, 1, 99999), issue(mat, D3, 1, 2), landed(mat, D4, 1, 5000)], mat, 2, co, D1);
    expect(b).toEqual(a);
  });

  it("standard with paise for an uncosted garment", () => {
    expect(cogs([], gXL, 3, co, D1, [mkStyle("PACE-TEE", 249.99)])).toEqual({ ok: true, patch: { valueMinor: 74997, avgMinor: 24999, standard: true } });
  });

  it("a garment with only landed cost (no qty yet) costs at standard, not zero", () => {
    // decision: costed at the current average, or standard when none
    const r = cogs([landed(gXL, D1, 1, 500)], gXL, 1, co, D1, [tee]);
    expect(r.ok && r.patch.valueMinor).toBeGreaterThan(0);
  });

  it("refuses invalid qty and a missing material; other companies' costs are not used", () => {
    for (const q of [0, -2, 0.0001, Number.NaN]) expect(cogs(ev, mat, q, co, D1).ok).toBe(false);
    expect(cogs(ev, mat, 1, other, D1).ok).toBe(false);
    expect(cogs(ev, mat, 1, co, "2026-02-28").ok).toBe(false);
  });

  it("refuses when standard × qty exceeds the safe limit instead of throwing", () => {
    const r = cogs([], gXL, 1000, co, D1, [mkStyle("PACE-TEE", 9007199254740.99)]);
    expect(r.ok).toBe(false);
  });
});

type Mv = Pick<Movement, "skuId" | "state" | "ownerId" | "qty">;
const mv = (skuId: string, state: Movement["state"], qty: number, ownerId = co): Mv => ({ skuId, state, ownerId, qty });
const cost = (avgMinor: number, standard = false): SkuCost => ({ qty: 1, valueMinor: avgMinor, avgMinor, standard });

describe("stockValue edges (AC4)", () => {
  it("counts all four states including awaiting-inspection; ignores on-the-way, held, rejected and other owners", () => {
    const r = stockValue(
      [mv(mat, "ready", 1), mv(mat, "reserved", 1), mv(mat, "awaiting-inspection", 1), mv(mat, "rework", 1), mv(mat, "on-the-way", 50), mv(mat, "held", 50), mv(mat, "rejected", 50), mv(mat, "ready", 50, other)],
      { [mat]: cost(100) },
      co,
    );
    expect(r).toEqual({ ok: true, patch: { perSku: { [mat]: { qty: 4, valueMinor: 400 } }, totalMinor: 400, unvalued: [] } });
  });

  it("garments without averages are listed as unvalued (sorted) and add nothing", () => {
    const r = stockValue([mv("sku-z-a-xl", "ready", 1), mv(gXL, "ready", 2), mv(mat, "ready", 1)], { [mat]: cost(100) }, co);
    expect(r).toEqual({ ok: true, patch: { perSku: { [mat]: { qty: 1, valueMinor: 100 } }, totalMinor: 100, unvalued: [gXL, "sku-z-a-xl"] } });
  });

  it("values stock with a standard average", () => {
    const r = stockValue([mv(gXL, "ready", 3)], { [gXL]: cost(24999, true) }, co);
    expect(r.ok && r.patch.totalMinor).toBe(74997);
  });

  it("net zero qty is skipped (not unvalued); 0.1 + 0.2 nets cleanly", () => {
    const r = stockValue([mv(mat, "ready", 2), mv(mat, "ready", -2), mv("mat-b", "ready", 0.1), mv("mat-b", "reserved", 0.2), mv("mat-c", "ready", 1), mv("mat-c", "ready", -1)], { "mat-b": cost(1000) }, co);
    expect(r).toEqual({ ok: true, patch: { perSku: { "mat-b": { qty: 0.3, valueMinor: 300 } }, totalMinor: 300, unvalued: [] } });
  });

  it("fractional qty rounds half up per SKU", () => {
    const r = stockValue([mv(mat, "ready", 1.5)], { [mat]: cost(1001) }, co);
    expect(r.ok && r.patch.perSku[mat]).toEqual({ qty: 1.5, valueMinor: 1502 });
  });

  it("empty movements give zero", () => {
    expect(stockValue([], {}, co)).toEqual({ ok: true, patch: { perSku: {}, totalMinor: 0, unvalued: [] } });
  });

  it("refuses instead of throwing when qty × average exceeds the safe limit", () => {
    expect(stockValue([mv(mat, "ready", 10)], { [mat]: cost(Number.MAX_SAFE_INTEGER) }, co).ok).toBe(false);
    expect(stockValue([mv(mat, "ready", 1), mv("mat-b", "ready", 1)], { [mat]: cost(Number.MAX_SAFE_INTEGER), "mat-b": cost(Number.MAX_SAFE_INTEGER) }, co).ok).toBe(false);
  });

  it("does not mutate frozen inputs", () => {
    const ms = deepFreeze([mv(mat, "ready", 2)]);
    const av = deepFreeze({ [mat]: cost(100) });
    expect(stockValue(ms, av, co)).toMatchObject({ ok: true, patch: { totalMinor: 200 } });
  });
});

describe("standardVsActual edges (AC5)", () => {
  it("weights the actual by quantity across SKUs of a style", () => {
    const p = costsOf([receipt(gXL, D1, 1, 10, 270000), receipt(gS, D1, 2, 30, 780000)], D1);
    // simple mean of averages would be 26500; qty-weighted is 1050000 / 40 = 26250
    expect(standardVsActual([tee], p.costs)).toEqual([{ styleCode: "PACE-TEE", name: "Pace Tee", standardMinor: 25000, actualMinor: 26250, variancePct: 5 }]);
  });

  it("negative variance below standard", () => {
    const p = costsOf([receipt(gXL, D1, 1, 1, 24000)], D1);
    expect(standardVsActual([tee], p.costs)[0]).toMatchObject({ actualMinor: 24000, variancePct: -4 });
  });

  it("rounds to one decimal half away from zero, symmetric by sign", () => {
    const s = mkStyle("PACE-TEE", 200);
    expect(standardVsActual([s], { [gXL]: { qty: 1, valueMinor: 20030, avgMinor: 20030, standard: false } })[0]!.variancePct).toBe(0.2);
    expect(standardVsActual([s], { [gXL]: { qty: 1, valueMinor: 19970, avgMinor: 19970, standard: false } })[0]!.variancePct).toBe(-0.2);
    expect(standardVsActual([s], { [gXL]: { qty: 1, valueMinor: 20029, avgMinor: 20029, standard: false } })[0]!.variancePct).toBe(0.1);
  });

  it("zero and tiny negative variance are +0, never -0", () => {
    const s = mkStyle("PACE-TEE", 200);
    expect(Object.is(standardVsActual([s], { [gXL]: { qty: 1, valueMinor: 20000, avgMinor: 20000, standard: false } })[0]!.variancePct, 0)).toBe(true);
    expect(Object.is(standardVsActual([s], { [gXL]: { qty: 1, valueMinor: 19995, avgMinor: 19995, standard: false } })[0]!.variancePct, 0)).toBe(true);
  });

  it("actual null when only standard entries, zero-qty entries, materials or other styles exist", () => {
    const av: Record<string, SkuCost> = {
      [gXL]: { qty: 0, valueMinor: 0, avgMinor: 30000, standard: false },
      [gS]: { qty: 0, valueMinor: 0, avgMinor: 25000, standard: true },
      [mat]: { qty: 5, valueMinor: 500, avgMinor: 100, standard: false },
      "sku-pace-ember-xl": { qty: 5, valueMinor: 500, avgMinor: 100, standard: false },
    };
    expect(standardVsActual([tee], av)).toEqual([{ styleCode: "PACE-TEE", name: "Pace Tee", standardMinor: 25000, actualMinor: null, variancePct: null }]);
  });

  it("one row per style, in input order; empty styles give no rows", () => {
    expect(standardVsActual([], { [gXL]: cost(1) })).toEqual([]);
    expect(standardVsActual([mkStyle("B", 1), mkStyle("A", 2)], {}).map((r) => r.styleCode)).toEqual(["B", "A"]);
  });

  it("standard with paise is used exactly", () => {
    expect(standardVsActual([mkStyle("PACE-TEE", 249.99)], {})[0]!.standardMinor).toBe(24999);
  });

  it("does not throw when a tiny positive Style.cost rounds to 0 minor", () => {
    expect(() => standardVsActual([mkStyle("PACE-TEE", 0.004)], { [gXL]: cost(100) })).not.toThrow();
  });

  it("huge values: weighted sum beyond safe range still averages exactly", () => {
    const big = 9007199254740000;
    const av: Record<string, SkuCost> = {
      [gXL]: { qty: 1000, valueMinor: big, avgMinor: big / 1000, standard: false },
      [gS]: { qty: 1000, valueMinor: big, avgMinor: big / 1000, standard: false },
    };
    expect(standardVsActual([tee], av)[0]!.actualMinor).toBe(big / 1000);
  });
});
