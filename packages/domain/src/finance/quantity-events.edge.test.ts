// E31.12 edges (ADR-244, spec "E31.12" rules 1-6): what leaves stock takes its value with it. Figures by hand, in minor units.
import { describe, expect, it } from "vitest";

import { binMove, ownerChange, reverse, stateChange, transferIn, transferOut, type Movement, type NewMovement } from "../stock/ledger";
import { quantityEvents } from "./post-stock";
import { averageCosts, cogs, type CostEvent } from "./valuation";

const co = "co-in";
const sku = "mat-cotton";
/** A local time on a day of March 2026, so the tests hold in every time zone. */
const at = (day: number, h = 12, m = 0, s = 0) => new Date(2026, 2, day, h, m, s).toISOString();
const D = (day: number) => `2026-03-0${day}`;

let n = 0;
const row = (kind: Movement["kind"], qty: number, day: number, o: Partial<Movement> = {}): Movement =>
  ({ id: `mv-${++n}`, at: at(day), skuId: sku, locationId: "loc-a", state: "ready", ownerId: co, qty, kind, by: "usr-1", createdAt: "", updatedAt: "", ...o });
const stored = (m: NewMovement): Movement => ({ ...m, id: `mv-${++n}`, createdAt: "", updatedAt: "" });

const receipt = (day: number, qty: number, valueMinor: number): CostEvent => ({ kind: "receipt", companyId: co, skuId: sku, date: D(day), seq: 0, qty, valueMinor });
const landed = (day: number, valueMinor: number): CostEvent => ({ kind: "landed", companyId: co, skuId: sku, date: D(day), seq: 100_000, valueMinor });

const held = (events: readonly CostEvent[], asOf = "2026-03-31") => {
  const r = averageCosts(events, { companyId: co, asOf });
  if (!r.ok) throw new Error(r.error);
  const c = r.patch.costs[sku]!;
  return [c.qty, c.valueMinor, c.avgMinor];
};

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

describe("AC1: the examples of the spec, from ledger rows", () => {
  it.each<[string, Movement[], CostEvent[], number[]]>([
    ["part leaves before a dearer purchase", [row("sale", -5, 2)], [receipt(1, 10, 100_000), receipt(3, 10, 130_000)], [15, 180_000, 12_000]],
    ["all sold, two come back", [row("sale", -10, 2), row("sale-return", 2, 3)], [receipt(1, 10, 100_000), receipt(4, 10, 130_000)], [12, 150_000, 12_500]],
    ["uncosted opening stock leaves first", [row("opening", 50, 1), row("sale", -30, 3)], [receipt(2, 10, 100_000), receipt(4, 10, 130_000)], [20, 230_000, 11_500]],
    ["late freight after 30 of 100 left", [row("sale", -30, 2)], [receipt(1, 100, 1_000_000), landed(3, 100_000)], [70, 770_000, 11_000]],
  ])("%s", (_name, rows, costed, result) => {
    expect(held([...quantityEvents(rows), ...costed])).toEqual(result);
  });

  it("two sales of 5 on one day cost 500 rupees each, and the next day nothing is left", () => {
    const events = [...quantityEvents([row("sale", -5, 2), row("sale", -5, 2)]), receipt(1, 10, 100_000)];
    expect([1, 2].map(() => cogs(events, sku, 5, co, D(2)))).toEqual(Array(2).fill({ ok: true, patch: { valueMinor: 50_000, avgMinor: 10_000, standard: false } }));
    expect(held(events)).toEqual([0, 0, 10_000]);
  });
});

describe("AC2: which rows make an event", () => {
  const c = { at: at(2), skuId: sku, locationId: "loc-a", ownerId: co, refId: "ref-1", by: "usr-1" };

  it("moves inside one owner make none", () => {
    const rows = [
      ...stateChange({ ...c, from: "ready", to: "rejected", qty: 3 }),
      ...binMove({ ...c, toBin: "A", state: "ready", qty: 2 }),
      transferOut({ ...c, qty: 4 }), transferIn({ ...c, locationId: "loc-b", qty: 4 }),
    ].map(stored);
    expect(quantityEvents(rows)).toEqual([]);
    expect(quantityEvents([])).toEqual([]);
  });

  it("an owner change counts for the company that gives, and its reversal brings the pieces back", () => {
    const pair = ownerChange({ ...c, state: "ready", fromOwner: "co-sg", toOwner: co, qty: 4 }).map(stored);
    expect(quantityEvents(pair)).toMatchObject([{ companyId: "co-sg", kind: "issue", qty: 4 }]);
    const undone = pair.map((m) => stored(reverse(m, "usr-1", "Mistake", at(3))));
    expect(quantityEvents([...pair, ...undone])).toMatchObject([
      { companyId: "co-sg", kind: "issue", qty: 4, date: D(2) },
      { companyId: "co-sg", kind: "stock-in", qty: 4, date: D(3) },
      { companyId: co, kind: "issue", qty: 4, date: D(3) },
    ]);
  });

  it("the last second of a day and the first of the next are two events, each on its local day", () => {
    const rows = [row("sale", -2, 4, { at: at(4, 23, 59, 59) }), row("sale", -3, 5, { at: at(5, 0, 0, 0) })];
    expect(quantityEvents(rows)).toMatchObject([{ qty: 2, date: D(4) }, { qty: 3, date: D(5) }]);
  });

  it("nets fabric to three decimals without residue", () => {
    expect(quantityEvents([row("consumption", -0.1, 2), row("consumption", -0.2, 2), row("count-correction", 0.3, 2)])).toEqual([]);
    const used = quantityEvents([row("consumption", -0.125, 2), row("consumption", -3.375, 2), row("consumption", -0.001, 3)]);
    expect(used).toMatchObject([{ qty: 3.5 }, { qty: 0.001 }]);
    // 10.5 m at Rs 10: 7 m = 7000 paise stay, then one millimetre leaves and takes its 1 paisa
    expect(held([...used, receipt(1, 10.5, 10_500)], D(2))).toEqual([7, 7000, 1000]);
    expect(held([...used, receipt(1, 10.5, 10_500)])).toEqual([6.999, 6999, 1000]);
  });
});

describe("order, late cost and refusals", () => {
  it("on one day the purchase and the freight are in the average before the goods leave", () => {
    // 100000 + 130000 + 20000 = 250000 for 20; 10 leave with 125000
    const events = [...quantityEvents([row("sale", -10, 2)]), landed(2, 20_000), receipt(2, 10, 130_000), receipt(1, 10, 100_000)];
    expect(cogs(events, sku, 10, co, D(2))).toMatchObject({ ok: true, patch: { valueMinor: 125_000 } });
    expect(held(events)).toEqual([10, 125_000, 12_500]);
  });

  it("late freight: nothing held adds nothing, one piece held adds its share, more held than bought adds all of it once", () => {
    const after = (rows: Movement[]) => held([...quantityEvents(rows), receipt(1, 10, 100_000), landed(3, 3000)]);
    expect(after([row("sale", -10, 2)])).toEqual([0, 0, 10_000]);
    expect(after([row("sale", -9, 2)])).toEqual([1, 10_300, 10_300]);
    // 5 found join at 10000 each: 150000 + 3000 for 15
    expect(after([row("count-correction", 5, 2)])).toEqual([15, 153_000, 10_200]);
  });

  it("the first sale beyond the uncosted pieces is the first to take value", () => {
    const after = (sold: number) => held([...quantityEvents([row("opening", 5, 1), row("sale", -sold, 3)]), receipt(2, 10, 100_000)]);
    expect(after(5)).toEqual([10, 100_000, 10_000]);
    expect(after(6)).toEqual([9, 90_000, 10_000]);
  });

  it("refuses a stock-in with an invalid quantity", () => {
    for (const qty of [0, -1, 0.0001, Number.NaN]) {
      expect(averageCosts([{ kind: "stock-in", companyId: co, skuId: sku, date: D(1), seq: 0, qty }], { companyId: co, asOf: D(1) }).ok).toBe(false);
    }
  });

  it("AC5: without quantity events the figures are the old ones, and frozen inputs are not touched", () => {
    const old: CostEvent[] = [receipt(1, 10, 1000), landed(2, 250), { ...receipt(3, 5, 650), kind: "transferIn" } as CostEvent, landed(4, 100)];
    expect(quantityEvents(deepFreeze([row("receipt", 10, 1)]))).toEqual([]);
    expect(held(deepFreeze(old))).toEqual([15, 2000, 133]); // 1000 + 250 + 650 + 100
    expect(cogs(deepFreeze(old), sku, 3, co, D(4))).toMatchObject({ ok: true, patch: { valueMinor: 400 } });
  });
});
