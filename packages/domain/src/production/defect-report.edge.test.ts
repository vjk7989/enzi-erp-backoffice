// E32.7 edges: local-day period ends, holds followed to a pass or a reject, sources kept apart, units, row order.
// Times are built with the local Date constructor, so "local day" holds in any time zone.
import { describe, expect, it } from "vitest";

import type { Movement } from "../stock/ledger";
import { reasonsFor } from "../stock/receipt-stock";
import { defectReport, defectTotals } from "./defect-report";

type Input = Parameters<typeof defectReport>[0];
type Move = Input["movements"][number];
type Insp = Input["inspections"][number];

/** A local time in December 2026. */
const dec = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
/** One state change: the row that leaves and the row that arrives, as the ledger writes them. */
const change = (at: string, from: Move["state"], to: Move["state"], qty: number, over: Partial<Move> = {}): Move[] =>
  [
    { state: from, qty: -qty },
    { state: to, qty },
  ].map((r) => ({ kind: "state-change", at, skuId: "sku-1", refType: "receipt", refId: "rc-1", ...over, ...r }));
const hold = (at: string, qty: number, defectTypeId?: string, over: Partial<Move> = {}) => change(at, "awaiting-inspection", "held", qty, { defectTypeId, ...over });
const rejectHeld = (at: string, qty: number, defectTypeId?: string, over: Partial<Move> = {}) => change(at, "held", "rejected", qty, { defectTypeId, ...over });
const rejectNew = (at: string, qty: number, defectTypeId?: string, over: Partial<Move> = {}) => change(at, "awaiting-inspection", "rejected", qty, { defectTypeId, ...over });
const defect = (typeId: string | undefined, qty: number) => ({ typeId, class: "minor" as const, description: "x", qty });
const insp = (id: string, at: string, defects: Insp["defects"], over: Partial<Insp> = {}): Insp => ({
  id,
  status: "failed",
  plannedOn: "2026-01-01",
  productionOrderId: "prd-1",
  history: [
    { at: dec(1), by: "Meera", text: "Meera planned the inspection." },
    { at, by: "Meera", text: "Meera recorded the result: failed, rework." },
  ],
  defects,
  ...over,
});
const report = (over: Partial<Input>) =>
  defectReport({
    inspections: [],
    movements: [],
    productionOrders: [{ id: "prd-1", poId: "po-1" }],
    receipts: [
      { id: "rc-1", poId: "po-1", lines: [{ materialId: "fab-m", uom: "m" }, { materialId: "fab-kg", uom: "kg" }] },
      { id: "rc-2", poId: "po-2", lines: [] },
    ] as unknown as Input["receipts"],
    pos: [
      { id: "po-1", supplierId: "sup-1" },
      { id: "po-2", supplierId: "sup-2" },
    ],
    suppliers: [
      { id: "sup-1", name: "Kavya" },
      { id: "sup-2", name: "Anand" },
    ],
    types: [
      { id: "stain", name: "Stain" },
      { id: "hole", name: "Hole" },
      { id: "tear", name: "Tear" },
    ],
    from: "2026-12-10",
    to: "2026-12-20",
    ...over,
  });
/** Type, supplier, held and rejected of each row, in report order. */
const stock = (movements: Move[], over: Partial<Input> = {}) => report({ movements, ...over }).map((r) => [r.typeId, r.supplierId, r.held, r.rejected]);

describe("the period, in local days (AC 1)", () => {
  it("counts 00:01 on the first day and 23:59 on the last, not the minutes just outside", () => {
    const times = [dec(9, 23, 59), dec(10, 0, 1), dec(20, 23, 59), dec(21, 0, 1)];
    const rows = report({
      inspections: times.map((t, n) => insp(`i${n}`, t, [defect("hole", 10 ** n)])),
      movements: times.flatMap((t, n) => [...rejectNew(t, 10 ** n, "hole"), ...hold(t, 10 ** n, "hole", { skuId: "sku-2" })]),
    });
    expect(rows).toEqual([{ typeId: "hole", supplierId: "sup-1", found: 110, held: { pcs: 110 }, rejected: { pcs: 110 }, inspectionIds: ["i1", "i2"] }]);
  });

  it("an empty period gives no rows and zero totals; an open end leaves that side unlimited", () => {
    const inspections = [insp("i1", dec(5), [defect("hole", 1)]), insp("i2", dec(25), [defect("hole", 2)])];
    const found = (from: string, to: string) => report({ inspections, from, to }).map((r) => r.found);
    expect(found("2026-12-10", "2026-12-20")).toEqual([]);
    expect(defectTotals([])).toEqual({ found: 0, held: {}, rejected: {} });
    expect([found("", "2026-12-20"), found("2026-12-10", ""), found("", "")]).toEqual([[1], [2], [3]]);
  });
});

describe("held, then rejected or passed (AC 2)", () => {
  it("a hold in one period and its reject in the next: held seen from the first, rejected from the second, once over both", () => {
    const movements = [...hold(dec(10), 10, "stain"), ...rejectHeld(dec(11), 10, "hole")];
    expect(stock(movements, { from: "2026-12-10", to: "2026-12-10" })).toEqual([["stain", "sup-1", { pcs: 10 }, {}]]);
    expect(stock(movements, { from: "2026-12-11", to: "2026-12-11" })).toEqual([["hole", "sup-1", {}, { pcs: 10 }]]);
    expect(stock(movements)).toEqual([["hole", "sup-1", {}, { pcs: 10 }]]);
  });

  it("part passed and part rejected, in either order: only the rejected part leaves the held count", () => {
    const pass = (day: number) => change(dec(day), "held", "ready", 4);
    for (const rest of [[...pass(12), ...rejectHeld(dec(13), 3, "stain")], [...rejectHeld(dec(12), 3, "stain"), ...pass(13)]]) {
      expect(stock([...hold(dec(11), 10, "stain"), ...rest])).toEqual([["stain", "sup-1", { pcs: 7 }, { pcs: 3 }]]);
    }
  });

  it("two holds of different types, then a partial reject: the oldest hold empties first, the reject keeps its own type", () => {
    const movements = [...hold(dec(11), 5, "stain"), ...hold(dec(12), 4, "hole"), ...rejectHeld(dec(13), 7, "tear")];
    expect(stock(movements)).toEqual([
      ["tear", "sup-1", {}, { pcs: 7 }],
      ["hole", "sup-1", { pcs: 2 }, {}],
    ]);
  });

  it("a hold, a reject and another SKU's pass in one millisecond are still told apart", () => {
    const other = { skuId: "sku-2" };
    const movements = [
      ...hold(dec(11), 6, "stain"),
      ...hold(dec(11), 5, "hole", other),
      ...rejectHeld(dec(11), 6, "stain"),
      ...change(dec(11), "held", "ready", 5, other),
    ];
    expect(stock(movements)).toEqual([
      ["stain", "sup-1", {}, { pcs: 6 }],
      ["hole", "sup-1", { pcs: 5 }, {}],
    ]);
  });
});

describe("where the goods came from", () => {
  it("a reject never takes from the hold of another receipt or another roll", () => {
    const roll = (lotId: string) => ({ skuId: "fab-m", lotId });
    const movements = [
      ...hold(dec(11), 8, "stain"),
      ...hold(dec(12), 8, "stain", { refId: "rc-2" }),
      ...rejectHeld(dec(13), 8, "stain", { refId: "rc-2" }),
      ...hold(dec(11), 50, "hole", roll("R1")),
      ...hold(dec(12), 40, "hole", roll("R2")),
      ...rejectHeld(dec(13), 40, "hole", roll("R2")),
    ];
    const rows = stock(movements);
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        ["stain", "sup-1", { pcs: 8 }, {}],
        ["stain", "sup-2", {}, { pcs: 8 }],
        ["hole", "sup-1", { m: 50 }, { m: 40 }],
      ]),
    );
  });

  it("a transfer or customer return is 'No supplier' even under a receipt's id, and without a type 'Not typed'", () => {
    const transfer = { refType: "transfer", refId: "rc-1" };
    const movements = [...hold(dec(11), 9, undefined, transfer), ...rejectHeld(dec(12), 4, undefined, transfer), ...rejectNew(dec(12), 1, undefined, { refType: "return", refId: "rc-1" })];
    expect(stock(movements)).toEqual([[undefined, undefined, { pcs: 5 }, { pcs: 5 }]]);
  });

  it("inspections: planned ones are left out, a type listed twice adds up under one link, the order may be direct or through production", () => {
    const rows = report({
      inspections: [
        insp("i1", dec(11), [defect("hole", 2), defect("hole", 3), defect(undefined, 1)]),
        insp("i2", dec(12), [defect("hole", 4)], { productionOrderId: undefined, poId: "po-2" }),
        insp("i3", dec(12), [defect("hole", 100)], { status: "planned", plannedOn: "2026-12-12" }),
      ],
    });
    expect(rows.map((r) => [r.typeId, r.supplierId, r.found, r.inspectionIds])).toEqual([
      ["hole", "sup-1", 5, ["i1"]],
      ["hole", "sup-2", 4, ["i2"]],
      [undefined, "sup-1", 1, ["i1"]],
    ]);
  });
});

describe("units, order and totals (AC 4)", () => {
  it("decimal metres and kilograms stay beside pieces, without rounding residue, in rows and totals", () => {
    const m = { skuId: "fab-m" };
    const movements = [
      ...rejectNew(dec(11), 0.1, "stain", m),
      ...rejectNew(dec(12), 0.2, "stain", m),
      ...rejectNew(dec(12), 1.125, "stain", { skuId: "fab-kg" }),
      ...rejectNew(dec(13), 3, "stain"),
      ...rejectNew(dec(13), 0.7, "hole", m),
    ];
    const rows = report({ movements });
    expect(rows.map((r) => [r.typeId, r.rejected])).toEqual([
      ["stain", { pcs: 3, m: 0.3, kg: 1.125 }],
      ["hole", { m: 0.7 }],
    ]);
    expect(defectTotals(rows)).toEqual({ found: 0, held: {}, rejected: { pcs: 3, m: 1, kg: 1.125 } });
  });

  it("counts a converted receipt in kilos, an old one in metres and garments in pieces, never added up (E40.2)", () => {
    const receipts = [
      { id: "rc-1", poId: "po-1", lines: [{ materialId: "fab", uom: "m", qty: 300, stock: { qty: 65.217, uom: "kg" } }, { materialId: "mat-gar", uom: "pcs", qty: 10 }] },
      { id: "rc-old", poId: "po-1", lines: [{ materialId: "fab", uom: "m", qty: 300 }] },
    ] as unknown as Input["receipts"];
    const movements = [
      ...hold(dec(11), 21.739, "stain", { skuId: "fab", lotId: "R-01" }),
      ...rejectHeld(dec(12), 21.739, "stain", { skuId: "fab", lotId: "R-01" }),
      ...hold(dec(12), 21.739, "stain", { skuId: "fab", lotId: "R-02" }),
      ...rejectNew(dec(12), 100, "stain", { skuId: "fab", lotId: "OLD-01", refId: "rc-old" }),
      ...rejectNew(dec(13), 2, "stain"),
    ];
    const rows = report({ receipts, movements });
    expect(rows.map((r) => [r.held, r.rejected])).toEqual([[{ kg: 21.739 }, { pcs: 2, m: 100, kg: 21.739 }]]);
    expect(defectTotals(rows)).toEqual({ found: 0, held: { kg: 21.739 }, rejected: { pcs: 2, m: 100, kg: 21.739 } });
  });

  it("orders rows by found, then pieces, then metres, then type name, then supplier name", () => {
    const rows = report({
      inspections: [insp("i1", dec(11), [defect("tear", 1)])],
      movements: [
        ...rejectNew(dec(11), 2, "stain"),
        ...rejectNew(dec(11), 2, "stain", { refId: "rc-2" }),
        ...hold(dec(11), 2, "hole"),
        ...rejectNew(dec(11), 900, undefined, { skuId: "fab-m" }),
        ...rejectNew(dec(11), 3, "tear", { refId: "rc-2" }),
      ],
    });
    expect(rows.map((r) => [r.typeId, r.supplierId])).toEqual([
      ["tear", "sup-1"],
      ["tear", "sup-2"],
      ["hole", "sup-1"],
      ["stain", "sup-2"], // Anand before Kavya
      ["stain", "sup-1"],
      [undefined, "sup-1"], // 900 m do not beat 2 pieces
    ]);
  });
});

describe("the reasons on the screens agree with the report (E38.11)", () => {
  it.each([1, 2, 3, 4])("%i of 4 held pieces rejected: both take them from the oldest hold", (qty) => {
    const moves = [...hold(dec(12), 2, "stain"), ...hold(dec(13), 2, "tear"), ...rejectHeld(dec(14), qty, "hole")];
    const rows = moves.map((m, i) => ({ ...m, id: `m${i}`, by: "Meera", locationId: "l", ownerId: "co-in", createdAt: m.at, updatedAt: m.at })) as Movement[];
    const reasons = reasonsFor(rows, { source: { type: "receipt", id: "rc-1" }, skuId: "sku-1", state: "held" });
    const reported = report({ movements: moves }).flatMap((r) => (r.held.pcs ? [[r.typeId, r.held.pcs]] : []));
    expect(reasons.map((r) => [r.defectTypeId, r.qty]).sort()).toEqual(reported.sort());
    expect(reasons.reduce((n, r) => n + r.qty, 0)).toBe(4 - qty);
  });
});
