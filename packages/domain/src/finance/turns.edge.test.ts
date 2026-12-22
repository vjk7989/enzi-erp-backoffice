import { describe, expect, it, vi } from "vitest";
import type { Movement } from "../stock/ledger";
import { inventoryTurns, turnsLines, type TurnsInput } from "./turns";
import type { SkuCost } from "./valuation";

// E22.6 R8 / ADR-216 edge tests. Movement times are built with the local Date constructor so the "local day" rule holds in any TZ.

const line = (key: string, cogsMinor: number, openingMinor: number, closingMinor: number): TurnsInput => ({ key, label: key, cogsMinor, openingMinor, closingMinor });
let n = 0;
const at = (day: string, h = 12, min = 0) => {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(y!, mo! - 1, d!, h, min).toISOString();
};
const mv = (skuId: string, kind: Movement["kind"], qty: number, when: string, locationId = "s1") =>
  ({ id: `m${++n}`, skuId, kind, qty, state: "ready", ownerId: "co-in", locationId, at: when }) as Movement;
const cost = (avgMinor: number): SkuCost => ({ qty: 1, valueMinor: avgMinor, avgMinor, standard: false });
const byStore = (m: Movement) => ({ key: m.locationId, label: m.locationId });

describe("inventoryTurns (R8)", () => {
  it("worked example: COGS 120,000, opening 50,000, closing 70,000, 30 days -> turns 2.00, days on hand 15.0", () => {
    const { rows } = inventoryTurns([line("a", 120_000, 50_000, 70_000)], 30);
    expect(rows[0]).toEqual({ key: "a", label: "a", cogsMinor: 120_000, openingMinor: 50_000, closingMinor: 70_000, averageMinor: 60_000, turns: 2, daysOnHand: 15 });
  });

  it("COGS 0 gives null ratios; average 0 gives null ratios", () => {
    const { rows } = inventoryTurns([line("cogs0", 0, 10_000, 10_000), line("avg0", 5_000, 0, 0)], 30);
    expect(rows.map((r) => [r.turns, r.daysOnHand])).toEqual([[null, null], [null, null]]);
  });

  it("negative average or negative COGS (returns beat sales) gives null", () => {
    const { rows } = inventoryTurns([line("negavg", 10_000, -50_000, 20_000), line("negcogs", -1_000, 10_000, 10_000)], 30);
    expect(rows.map((r) => [r.turns, r.daysOnHand])).toEqual([[null, null], [null, null]]);
    expect(rows[0]!.averageMinor).toBe(-15_000);
  });

  it("the smallest positive average and COGS still give ratios (boundary just above 0)", () => {
    const { rows } = inventoryTurns([line("tiny", 1, 1, 1), line("half", 1, 0, 1)], 30);
    expect(rows[0]).toMatchObject({ turns: 1, daysOnHand: 30 });
    // average 0.5 is above 0: turns 2, days 15; averageMinor shows the rounded figure only
    expect(rows[1]).toMatchObject({ averageMinor: 1, turns: 2, daysOnHand: 15 });
  });

  it("rounds turns to 2 places and days on hand to 1 place", () => {
    const { rows } = inventoryTurns([line("r", 100, 150, 150), line("s", 1, 3, 3)], 30);
    expect(rows[0]).toMatchObject({ turns: 0.67, daysOnHand: 45 });
    expect(rows[1]).toMatchObject({ turns: 0.33, daysOnHand: 90 });
    expect(inventoryTurns([line("t", 3, 7, 7)], 31).rows[0]).toMatchObject({ turns: 0.43, daysOnHand: 72.3 });
  });

  it("the total row is worked from summed inputs, not summed or averaged ratios; null-ratio lines still add their inputs", () => {
    const { rows, total } = inventoryTurns([line("a", 120_000, 50_000, 70_000), line("b", 30_000, 10_000, 20_000), line("c", 0, 30_000, 30_000)], 30);
    expect(rows.map((r) => r.turns)).toEqual([2, 2, null]);
    expect(total).toEqual({ key: "", label: "Total", cogsMinor: 150_000, openingMinor: 90_000, closingMinor: 120_000, averageMinor: 105_000, turns: 1.43, daysOnHand: 21 });
  });

  it("no lines: no rows and an all-zero total with null ratios", () => {
    expect(inventoryTurns([], 30)).toEqual({ rows: [], total: { key: "", label: "Total", cogsMinor: 0, openingMinor: 0, closingMinor: 0, averageMinor: 0, turns: null, daysOnHand: null } });
  });
});

describe("turnsLines (R8 inputs)", () => {
  it("a sale-return in the range lowers COGS (net pieces x average at `to`)", () => {
    const base = [mv("sku-a", "opening", 10, at("2026-05-31")), mv("sku-a", "sale", -4, at("2026-06-10"))];
    const costs = () => ({ "sku-a": cost(100) });
    const without = turnsLines(base, costs, "2026-06-01", "2026-06-30", byStore);
    const withReturn = turnsLines([...base, mv("sku-a", "sale-return", 1, at("2026-06-12"))], costs, "2026-06-01", "2026-06-30", byStore);
    expect(without.ok && without.patch.lines[0]!.cogsMinor).toBe(400);
    expect(withReturn.ok && withReturn.patch.lines[0]!.cogsMinor).toBe(300);
  });

  it("opening is priced at the day before `from`, COGS and closing at `to`", () => {
    const costsAt = vi.fn((d: string) => ({ "sku-a": cost(d === "2026-05-31" ? 50 : 200) }));
    const r = turnsLines([mv("sku-a", "opening", 10, at("2026-05-01")), mv("sku-a", "sale", -2, at("2026-06-15"))], costsAt, "2026-06-01", "2026-06-30", byStore);
    expect(costsAt.mock.calls.map((c) => c[0]).sort()).toEqual(["2026-05-31", "2026-06-30"]);
    expect(r).toMatchObject({ ok: true, patch: { lines: [{ cogsMinor: 400, openingMinor: 500, closingMinor: 1600 }] } });
  });

  it.each([
    ["2026-03-01", "2026-02-28"],
    ["2028-03-01", "2028-02-29"],
    ["2027-01-01", "2026-12-31"],
  ])("the day before %s is %s (month, leap and year rollover)", (from, before) => {
    const costsAt = vi.fn((_date: string) => ({}));
    turnsLines([], costsAt, from, from, byStore);
    expect(costsAt.mock.calls.map((c) => c[0])).toContain(before);
  });

  it("range edges: a sale the day before `from` is opening, sales on `from` and `to` count, a sale after `to` is ignored everywhere", () => {
    const r = turnsLines(
      [
        mv("sku-a", "opening", 20, at("2026-05-01")),
        mv("sku-a", "sale", -1, at("2026-05-31", 23, 59)),
        mv("sku-a", "sale", -2, at("2026-06-01", 0, 0)),
        mv("sku-a", "sale", -3, at("2026-06-30", 23, 30)),
        mv("sku-a", "sale", -5, at("2026-07-01", 0, 0)),
      ],
      () => ({ "sku-a": cost(10) }),
      "2026-06-01",
      "2026-06-30",
      byStore,
    );
    expect(r).toMatchObject({ ok: true, patch: { lines: [{ cogsMinor: 50, openingMinor: 190, closingMinor: 140 }] } });
  });

  it("a one-day range (from = to) works", () => {
    const r = turnsLines([mv("sku-a", "opening", 4, at("2026-06-09")), mv("sku-a", "sale", -1, at("2026-06-10"))], () => ({ "sku-a": cost(10) }), "2026-06-10", "2026-06-10", byStore);
    expect(r).toMatchObject({ ok: true, patch: { lines: [{ cogsMinor: 10, openingMinor: 40, closingMinor: 30 }] } });
  });

  it("material (mat-) SKUs are left out even when they have a cost and are sold", () => {
    const r = turnsLines([mv("mat-x", "opening", 10, at("2026-05-01")), mv("mat-x", "sale", -3, at("2026-06-05"))], () => ({ "mat-x": cost(100) }), "2026-06-01", "2026-06-30", byStore);
    expect(r).toEqual({ ok: true, patch: { lines: [], unvalued: [] } });
  });

  it("unvalued SKUs are listed once, sorted, across groups", () => {
    const r = turnsLines(
      [mv("sku-z", "opening", 1, at("2026-05-01"), "s2"), mv("sku-b", "opening", 1, at("2026-05-01"), "s1"), mv("sku-z", "opening", 1, at("2026-05-01"), "s1"), mv("sku-a", "opening", 2, at("2026-05-01"), "s1")],
      () => ({ "sku-a": cost(10) }),
      "2026-06-01",
      "2026-06-30",
      byStore,
    );
    expect(r).toMatchObject({ ok: true, patch: { unvalued: ["sku-b", "sku-z"], lines: [{ key: "s1", openingMinor: 20, closingMinor: 20 }] } });
    // s2 holds only an unvalued SKU: every figure is 0, so it is not a line
    expect(r.ok && r.patch.lines).toHaveLength(1);
  });

  it("groups by keyOf, sorted by label; total across groups equals one group of everything", () => {
    const moves = [mv("sku-a", "opening", 10, at("2026-05-01"), "s-b"), mv("sku-a", "opening", 6, at("2026-05-01"), "s-a"), mv("sku-a", "sale", -4, at("2026-06-03"), "s-b"), mv("sku-a", "sale", -2, at("2026-06-04"), "s-a")];
    const costs = () => ({ "sku-a": cost(100) });
    const split = turnsLines(moves, costs, "2026-06-01", "2026-06-30", byStore);
    const one = turnsLines(moves, costs, "2026-06-01", "2026-06-30", () => ({ key: "all", label: "All" }));
    if (!split.ok || !one.ok) throw new Error("not ok");
    expect(split.patch.lines.map((l) => l.key)).toEqual(["s-a", "s-b"]);
    const { key: _k, label: _l, ...totalSplit } = inventoryTurns(split.patch.lines, 30).total;
    const { key: _k2, label: _l2, ...totalOne } = inventoryTurns(one.patch.lines, 30).total;
    expect(totalSplit).toEqual(totalOne);
  });

  it("no movements gives no lines", () => {
    expect(turnsLines([], () => ({}), "2026-06-01", "2026-06-30", byStore)).toEqual({ ok: true, patch: { lines: [], unvalued: [] } });
  });
});
