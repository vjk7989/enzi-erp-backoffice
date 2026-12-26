import { describe, expect, it } from "vitest";

import type { Style } from "../product/style";
import { averageCosts, cogs, standardVsActual, stockValue, type CostEvent } from "./valuation";

const co = "co-in";
const ev = (e: Record<string, unknown>): CostEvent => ({ companyId: co, ...e }) as CostEvent;
const style = { id: "1", createdAt: "", updatedAt: "", code: "PACE-TEE", name: "Pace Tee", category: "tops", gender: "unisex", season: "ss", colours: [{ code: "EMBER", name: "Ember", hex: "#f00" }], sizes: ["XL"], mrp: 999, cost: 250, hsn: "6109", status: "active", launchOn: undefined } as unknown as Style;
const g = "sku-pace-tee-ember-xl";
const events: CostEvent[] = [
  ev({ kind: "receipt", skuId: "mat-a", date: "2026-01-01", seq: 1, qty: 10, valueMinor: 10000 }),
  ev({ kind: "landed", skuId: "mat-a", date: "2026-01-02", seq: 1, valueMinor: 1000 }),
  ev({ kind: "issue", skuId: "mat-a", date: "2026-01-03", seq: 1, qty: 4 }),
  ev({ kind: "receipt", skuId: "mat-a", date: "2026-01-04", seq: 1, qty: 6, valueMinor: 9000 }),
];

describe("averageCosts", () => {
  it("moves the average with receipts, landed cost and issues", () => {
    const r = averageCosts(events, { companyId: co, asOf: "2026-01-03" });
    expect(r).toMatchObject({ ok: true, patch: { costs: { "mat-a": { qty: 6, valueMinor: 6600, avgMinor: 1100, standard: false } } } });
    const later = averageCosts(events, { companyId: co, asOf: "2026-01-04" });
    expect(later.ok && later.patch.costs["mat-a"]).toMatchObject({ qty: 12, valueMinor: 15600, avgMinor: 1300 });
  });
  it("orders by date then seq, not array order, and ignores other companies", () => {
    const r = averageCosts([...events].reverse().concat(ev({ kind: "receipt", skuId: "mat-a", date: "2026-01-01", seq: 0, qty: 1, valueMinor: 5, companyId: "other" })), { companyId: co, asOf: "2026-01-03" });
    expect(r.ok && r.patch.costs["mat-a"]?.valueMinor).toBe(6600);
  });
  it("uses style cost for an uncosted garment and lists an uncosted material", () => {
    const r = averageCosts([], { companyId: co, asOf: "2026-01-01", styles: [style], skuIds: [g, "mat-z", "sku-nope-x-xl"] });
    expect(r).toMatchObject({ ok: true, patch: { costs: { [g]: { avgMinor: 25000, standard: true } }, missing: ["mat-z", "sku-nope-x-xl"] } });
  });
  it("an issue above the costed stock empties it, never negative, and keeps the last average", () => {
    const r = averageCosts([...events, ev({ kind: "issue", skuId: "mat-a", date: "2026-01-05", seq: 1, qty: 99 })], { companyId: co, asOf: "2026-02-01" });
    expect(r.ok && r.patch.costs["mat-a"]).toMatchObject({ qty: 0, valueMinor: 0, avgMinor: 1300 });
  });
  it("capitalisation adds value without quantity", () => {
    const r = averageCosts([events[0]!, ev({ kind: "capitalisation", skuId: "mat-a", date: "2026-01-02", seq: 1, valueMinor: 500 })], { companyId: co, asOf: "2026-01-09" });
    expect(r.ok && r.patch.costs["mat-a"]).toMatchObject({ qty: 10, valueMinor: 10500, avgMinor: 1050 });
  });
});

describe("cogs", () => {
  it("is fixed by the date and not changed by later events", () => {
    const a = cogs(events, "mat-a", 3, co, "2026-01-03");
    const b = cogs([...events, ev({ kind: "receipt", skuId: "mat-a", date: "2026-02-01", seq: 1, qty: 1, valueMinor: 99999 })], "mat-a", 3, co, "2026-01-03");
    expect(a).toEqual({ ok: true, patch: { valueMinor: 3300, avgMinor: 1100, standard: false } });
    expect(b).toEqual(a);
  });
  it("costs a sale above the costed qty at the average for the full qty", () => {
    expect(cogs(events, "mat-a", 20, co, "2026-01-03")).toMatchObject({ ok: true, patch: { valueMinor: 22000, avgMinor: 1100 } });
  });
  it("uses standard for an uncosted garment and refuses a missing material", () => {
    expect(cogs([], g, 2, co, "2026-01-01", [style])).toMatchObject({ ok: true, patch: { valueMinor: 50000, standard: true } });
    expect(cogs([], "mat-q", 1, co, "2026-01-01").ok).toBe(false);
    expect(cogs(events, "mat-a", 0, co, "2026-01-03").ok).toBe(false);
  });
});

describe("stockValue", () => {
  it("counts only the four states of this owner", () => {
    const c = averageCosts(events, { companyId: co, asOf: "2026-01-03" });
    if (!c.ok) throw new Error("setup");
    const m = (state: string, qty: number, ownerId = co) => ({ skuId: "mat-a", state, ownerId, qty }) as never;
    const r = stockValue([m("ready", 2), m("reserved", 1), m("rework", 1), m("held", 50), m("rejected", 5), m("on-the-way", 7), m("ready", 9, "x"), { skuId: "mat-u", state: "ready", ownerId: co, qty: 1 } as never], c.patch.costs, co);
    expect(r).toEqual({ ok: true, patch: { perSku: { "mat-a": { qty: 4, valueMinor: 4400 } }, totalMinor: 4400, unvalued: ["mat-u"] } });
  });
});

describe("standardVsActual", () => {
  it("shows variance to one decimal, and null without an actual", () => {
    const c = averageCosts([ev({ kind: "receipt", skuId: g, date: "2026-01-01", seq: 1, qty: 10, valueMinor: 270000 })], { companyId: co, asOf: "2026-01-01" });
    if (!c.ok) throw new Error("setup");
    expect(standardVsActual([style], c.patch.costs)).toEqual([{ styleCode: "PACE-TEE", name: "Pace Tee", standardMinor: 25000, actualMinor: 27000, variancePct: 8 }]);
    expect(standardVsActual([style], {})[0]).toMatchObject({ actualMinor: null, variancePct: null });
  });
});

describe("goods that leave take their value with them (E31.12)", () => {
  const e = (kind: "receipt" | "landed" | "issue" | "stock-in", day: number, seq: number, qty: number, valueMinor = 0) =>
    ev({ kind, skuId: "mat-a", date: `2026-03-0${day}`, seq, qty, valueMinor });
  const held = (list: CostEvent[]) => {
    const r = averageCosts(list, { companyId: co, asOf: "2026-03-31" });
    if (!r.ok) throw new Error(r.error);
    const c = r.patch.costs["mat-a"]!;
    return [c.qty, c.valueMinor, c.avgMinor];
  };

  it("averages the next purchase with what is still held", () => {
    expect(held([e("receipt", 1, 0, 10, 100_000), e("issue", 2, 1, 5), e("receipt", 3, 2, 10, 130_000)])).toEqual([15, 180_000, 12_000]);
  });

  it("takes goods coming back at the average", () => {
    expect(held([e("receipt", 1, 0, 10, 100_000), e("issue", 2, 1, 10), e("stock-in", 3, 2, 2), e("receipt", 4, 3, 10, 130_000)])).toEqual([12, 150_000, 12_500]);
  });

  it("lets uncosted stock leave first", () => {
    expect(held([e("stock-in", 1, 0, 50), e("receipt", 2, 1, 10, 100_000), e("issue", 3, 2, 30), e("receipt", 4, 3, 10, 130_000)])).toEqual([20, 230_000, 11_500]);
  });

  it("adds only the held share of a late landed cost", () => {
    expect(held([e("receipt", 1, 0, 100, 1_000_000), e("issue", 2, 1, 30), e("landed", 3, 2, 0, 100_000)])).toEqual([70, 770_000, 11_000]);
  });

  it("does not let a sale lower itself or another sale of the same day", () => {
    const list = [e("receipt", 1, 0, 10, 100_000), e("issue", 2, 1, 10)];
    for (const qty of [5, 5]) expect(cogs(list, "mat-a", qty, co, "2026-03-02")).toMatchObject({ ok: true, patch: { valueMinor: 50_000 } });
  });
});
