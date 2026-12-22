import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import { inventoryTurns, turnsLines } from "./turns";

const line = (key: string, cogsMinor: number, openingMinor: number, closingMinor: number) => ({ key, label: key, cogsMinor, openingMinor, closingMinor });
const mv = (skuId: string, kind: Movement["kind"], qty: number, day: string) =>
  ({ id: `${skuId}-${kind}-${day}`, skuId, kind, qty, state: "ready", ownerId: "co-in", locationId: "s1", at: `${day}T12:00:00` }) as Movement;
const cost = { qty: 1, valueMinor: 100, avgMinor: 100, standard: false };

describe("inventoryTurns", () => {
  it("works the example and totals from summed inputs", () => {
    const r = inventoryTurns([line("a", 120_000, 50_000, 70_000), line("b", 0, 60_000, 60_000)], 30);
    expect(r.rows[0]).toMatchObject({ averageMinor: 60_000, turns: 2, daysOnHand: 15 });
    expect(r.rows[1]).toMatchObject({ turns: null, daysOnHand: null });
    expect(r.total).toMatchObject({ cogsMinor: 120_000, averageMinor: 120_000, turns: 1, daysOnHand: 30 });
  });
  it("gives nothing when the average is zero", () => {
    expect(inventoryTurns([line("a", 10, 0, 0)], 30).rows[0]).toMatchObject({ turns: null, daysOnHand: null });
  });
});

describe("turnsLines", () => {
  it("nets returns, leaves out materials and lists unvalued SKUs", () => {
    const r = turnsLines(
      [mv("sku-a", "opening", 10, "2026-05-31"), mv("sku-a", "sale", -4, "2026-06-10"), mv("sku-a", "sale-return", 1, "2026-06-11"), mv("mat-x", "opening", 5, "2026-05-31"), mv("sku-b", "opening", 2, "2026-06-02"), mv("sku-a", "sale", -1, "2026-07-01")],
      () => ({ "sku-a": cost }),
      "2026-06-01",
      "2026-06-30",
      (m) => ({ key: m.locationId, label: "Store" }),
    );
    expect(r).toEqual({ ok: true, patch: { lines: [{ key: "s1", label: "Store", cogsMinor: 300, openingMinor: 1000, closingMinor: 700 }], unvalued: ["sku-b"] } });
  });
});
