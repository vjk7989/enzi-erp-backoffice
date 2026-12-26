import { describe, expect, it } from "vitest";

import { factoryScorecard } from "./scorecard";

const rep = (stage: string, on: string, inn: number, rejected: number, done = false) => ({ stage, on, in: inn, good: inn - rejected, rejected, done, note: "", by: "u", at: "t" });
const plan = (exFactory: string) => ({ cut: "2026-11-01", stitch: "2026-11-05", finish: "2026-11-10", pack: "2026-11-12", final: "2026-11-13", exFactory });
const order = (id: string, poId: string, exFactory: string, reports: unknown[] = []) =>
  ({ id, poId, plan: plan(exFactory), reports, status: "in-production" }) as never;
const insp = (id: string, po: string, over: Record<string, unknown> = {}) =>
  ({ id, kind: "final", status: "passed", previousId: undefined, lotSize: 150, defects: [], productionOrderId: po, ...over }) as never;
const base = {
  suppliers: [{ id: "s1", name: "Bravo" }, { id: "s2", name: "Alpha" }, { id: "s3", name: "Idle" }],
  purchaseOrders: [{ id: "p1", supplierId: "s1" }, { id: "p2", supplierId: "s2" }],
  today: "2026-12-13",
};

describe("factoryScorecard", () => {
  it("skips suppliers without production orders and nulls empty metrics", () => {
    const rows = factoryScorecard({ ...base, productionOrders: [order("o1", "p1", "2027-01-01")], inspections: [] });
    expect(rows).toEqual([{ supplierId: "s1", orders: 1, onTimePct: null, firstPassPct: null, defectRate: null, reworkRate: null, rejectionPct: null, avgDaysLate: 0, lateActions: 0 }]);
  });

  it("computes delivery and stage metrics", () => {
    const rows = factoryScorecard({
      ...base,
      productionOrders: [
        order("o1", "p1", "2026-12-01", [rep("cut", "2026-11-01", 200, 5), rep("stitch", "2026-11-05", 195, 5), rep("pack", "2026-12-01", 190, 0, true)]),
        order("o2", "p1", "2026-12-03", [rep("pack", "2026-12-06", 100, 0, true)]),
        order("o3", "p1", "2026-12-08"),
      ],
      inspections: [],
    });
    expect(rows[0]).toMatchObject({ orders: 3, onTimePct: 33.3, rejectionPct: 5, avgDaysLate: 4 });
  });

  it("counts first pass by chain, defects against AQL samples, and rework", () => {
    const rows = factoryScorecard({
      ...base,
      productionOrders: [order("o1", "p1", "2027-01-01"), order("o2", "p1", "2027-01-01")],
      inspections: [
        insp("a", "o1", { status: "failed", outcome: "rework", defects: [{ class: "major", description: "", qty: 3 }] }),
        insp("b", "o1", { previousId: "a", status: "passed" }),
        insp("c", "o2", { status: "passed" }),
        insp("d", "o2", { id: "d", kind: "inline", status: "planned" }),
      ],
    });
    expect(rows[0]).toMatchObject({ firstPassPct: 50, defectRate: 5, reworkRate: 50 });
  });

  it("sorts by first pass ascending, nulls last, then name", () => {
    const rows = factoryScorecard({
      ...base,
      productionOrders: [order("o1", "p1", "2027-01-01"), order("o2", "p2", "2027-01-01")],
      inspections: [insp("c", "o1", { status: "failed" })],
    });
    expect(rows.map((r) => r.supplierId)).toEqual(["s1", "s2"]);
  });

  it("does not mutate its inputs", () => {
    const input = { ...base, productionOrders: [order("o1", "p1", "2026-12-01")], inspections: [insp("a", "o1")] };
    const copy = structuredClone(input);
    factoryScorecard(input);
    expect(input).toEqual(copy);
  });
});
