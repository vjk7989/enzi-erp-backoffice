import { describe, expect, it } from "vitest";

import { defectReport, defectTotals } from "./defect-report";

/** Noon keeps the local day the same as the written one in any zone used. */
const at = (day: string) => `${day}T12:00:00.000Z`;
type Move = Parameters<typeof defectReport>[0]["movements"][number];
const change = (day: string, from: string, to: string, qty: number, typeId?: string, skuId = "sku-1", refId = "rc-1"): Move[] =>
  [
    { state: from, qty: -qty },
    { state: to, qty },
  ].map((r) => ({ ...r, kind: "state-change", at: at(day), skuId, refType: "receipt", refId, defectTypeId: typeId }) as Move);
const inspection = (id: string, day: string, typeId: string | undefined, qty: number) => ({
  id,
  status: "failed" as const,
  plannedOn: "2026-01-01",
  productionOrderId: "prd-1",
  history: [{ at: at(day), by: "Meera", text: "Meera recorded the result: failed, rework." }],
  defects: [{ typeId, class: "minor" as const, description: "x", qty }],
});
const report = (over: Partial<Parameters<typeof defectReport>[0]>) =>
  defectReport({
    inspections: [],
    movements: [],
    productionOrders: [{ id: "prd-1", poId: "po-1" }],
    receipts: [{ id: "rc-1", poId: "po-1", lines: [{ materialId: "fab-1", uom: "m" }] }] as never,
    pos: [{ id: "po-1", supplierId: "sup-1" }],
    suppliers: [{ id: "sup-1", name: "Kavya" }],
    types: [
      { id: "stain", name: "Stain" },
      { id: "hole", name: "Hole" },
    ],
    from: "2026-12-10",
    to: "2026-12-20",
    ...over,
  });

describe("defect report", () => {
  it("counts both period ends, by the day the result was recorded", () => {
    const rows = report({ inspections: ["2026-12-09", "2026-12-10", "2026-12-20", "2026-12-21"].map((d, n) => inspection(`i${n}`, d, "hole", 1)) });
    expect(rows).toEqual([{ typeId: "hole", supplierId: "sup-1", found: 2, held: {}, rejected: {}, inspectionIds: ["i1", "i2"] }]);
  });

  it("counts a hold that is later rejected once, as rejected, taking the oldest hold first", () => {
    const rows = report({
      movements: [
        ...change("2026-12-11", "awaiting-inspection", "held", 10, "stain"),
        ...change("2026-12-12", "awaiting-inspection", "held", 4, "hole"),
        ...change("2026-12-13", "held", "rejected", 12, "hole"),
        // after the period: not looked at
        ...change("2026-12-25", "held", "rejected", 2, "hole"),
      ],
    });
    expect(rows.map((r) => [r.typeId, r.held, r.rejected])).toEqual([["hole", { pcs: 2 }, { pcs: 12 }]]);
  });

  it("keeps passed pieces as held, and rejects a hold from before the period", () => {
    const movements = [
      ...change("2026-12-01", "awaiting-inspection", "held", 5, "stain"),
      ...change("2026-12-11", "awaiting-inspection", "held", 3, "stain", "sku-2"),
      ...change("2026-12-12", "held", "ready", 3, undefined, "sku-2"),
      ...change("2026-12-13", "held", "rejected", 5, "stain"),
    ];
    expect(report({ movements }).map((r) => [r.held, r.rejected])).toEqual([[{ pcs: 3 }, { pcs: 5 }]]);
  });

  it("keeps units apart, names goods without a receipt 'No supplier', orders by found then quantity, and totals the rows", () => {
    const rows = report({
      inspections: [inspection("i1", "2026-12-15", undefined, 2)],
      movements: [
        ...change("2026-12-11", "awaiting-inspection", "rejected", 7.5, "stain", "fab-1"),
        ...change("2026-12-11", "awaiting-inspection", "held", 6, "hole", "sku-1", "tr-9").map((m) => ({ ...m, refType: "transfer" })),
      ],
    });
    expect(rows.map((r) => [r.typeId, r.supplierId, r.found, r.held, r.rejected])).toEqual([
      [undefined, "sup-1", 2, {}, {}],
      ["hole", undefined, 0, { pcs: 6 }, {}],
      ["stain", "sup-1", 0, {}, { m: 7.5 }],
    ]);
    expect(defectTotals(rows)).toEqual({ found: 2, held: { pcs: 6 }, rejected: { m: 7.5 } });
  });
});
