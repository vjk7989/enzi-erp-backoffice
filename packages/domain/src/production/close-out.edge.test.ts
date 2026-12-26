import { describe, expect, it } from "vitest";

import { USER_ROLES } from "../masters";
import type { Actor, Ctx } from "../procurement/requisition";
import { MovementSchema } from "../stock/ledger";
import { closeOut, consumptionPlan, type CloseOutInput, type ConsumptionPlanInput, type FactoryStock } from "./close-out";
import { defaultPlan, ProductionOrderSchema, type ProductionOrder } from "./order";

/** Loose stock at the factory, from a quantity per material. */
const stock = (qtys: Record<string, number>): FactoryStock[] => Object.entries(qtys).map(([materialId, qty]) => ({ materialId, qty }));
const AT = "2026-12-10T10:00:00.000Z";
const ctx = (role: Actor["role"] = "sourcing", status?: "active" | "inactive"): Ctx => ({
  user: { id: `u-${role}`, name: role, role, ...(status ? { status } : {}) } as Actor,
  at: AT,
});

const order = (over: Partial<ProductionOrder> = {}): ProductionOrder => ({
  id: "prd1",
  createdAt: "t",
  updatedAt: "t",
  number: "PRD-000001",
  poId: "po1",
  poLineId: "l1",
  styleId: "st1",
  colourCode: "ember",
  techPackId: "tp1",
  techPackVersion: 2,
  fabricBy: "enzi",
  sizeRatio: [{ size: "M", qty: 100 }],
  plan: defaultPlan("2026-12-20"),
  reports: [],
  lateReasons: {},
  status: "in-production",
  history: [{ at: "t0", by: "x", text: "raised" }],
  ...over,
});

const techPack = {
  bom: [
    { materialId: "fab", qtyPerGarment: 1.2, uom: "m" },
    { materialId: "lin", qtyPerGarment: 0.35, uom: "m" },
    { materialId: "btn", qtyPerGarment: 4, uom: "pcs", colourCode: "ember" },
    { materialId: "zip", qtyPerGarment: 1, uom: "pcs", colourCode: "sky" },
  ],
};

const planIn = (over: Partial<ConsumptionPlanInput> = {}): ConsumptionPlanInput => ({
  order: order(),
  techPack,
  receivedGood: 100,
  issuedByMaterial: { fab: 125, lin: 40, btn: 400 },
  fabricBy: "enzi",
  ...over,
});
const row = (rows: ReturnType<typeof consumptionPlan>, id: string) => {
  const r = rows.find((x) => x.materialId === id);
  if (!r) throw new Error(`no row ${id}`);
  return r;
};

describe("consumptionPlan edges (AC1)", () => {
  it("keeps only lines for the order's colour plus uncoloured lines, in BOM order", () => {
    expect(consumptionPlan(planIn()).map((r) => r.materialId)).toEqual(["fab", "lin", "btn"]);
    expect(consumptionPlan(planIn({ order: order({ colourCode: "sky" }) })).map((r) => r.materialId)).toEqual(["fab", "lin", "zip"]);
    expect(consumptionPlan(planIn({ order: order({ colourCode: "none" }) })).map((r) => r.materialId)).toEqual(["fab", "lin"]);
  });

  it("returns no rows for an empty BOM", () => {
    expect(consumptionPlan(planIn({ techPack: { bom: [] } }))).toEqual([]);
  });

  it("rounds planned to 3 decimals (0.35 m x 333 = 116.55)", () => {
    const r = row(consumptionPlan(planIn({ receivedGood: 333, issuedByMaterial: { lin: 200 } })), "lin");
    expect(r.planned).toBe(116.55);
    expect(r.consumed).toBe(116.55);
    expect(r.leftover).toBe(83.45);
  });

  it("handles a fractional and a huge receivedGood without losing the 3-decimal rounding", () => {
    expect(row(consumptionPlan(planIn({ receivedGood: 0.3333 })), "lin").planned).toBe(0.117);
    const huge = row(consumptionPlan(planIn({ receivedGood: 1e9 })), "fab");
    expect(huge.planned).toBe(1.2e9);
    expect(huge.consumed).toBe(125);
  });

  it("rounds issued to 3 decimals and treats a missing issued key as 0", () => {
    const rows = consumptionPlan(planIn({ issuedByMaterial: { fab: 10.0004 } }));
    expect(row(rows, "fab").issued).toBe(10);
    expect(row(rows, "lin")).toMatchObject({ issued: 0, consumed: 0, leftover: 0, variancePct: -100 });
  });

  it("defaults consumed to planned when issued exceeds it, and to issued when issued is short", () => {
    const rows = consumptionPlan(planIn());
    expect(row(rows, "fab")).toMatchObject({ planned: 120, issued: 125, consumed: 120, leftover: 5, variancePct: 0 });
    expect(row(rows, "lin")).toMatchObject({ planned: 35, issued: 40, consumed: 35, leftover: 5 });
    const short = row(consumptionPlan(planIn({ issuedByMaterial: { btn: 399.999 } })), "btn");
    expect(short).toMatchObject({ planned: 400, consumed: 399.999, leftover: 0, variancePct: -0 });
  });

  it("uses an entered 0 rather than the default (0 is not 'missing')", () => {
    const r = row(consumptionPlan(planIn({ consumedByMaterial: { fab: 0 } })), "fab");
    expect(r).toMatchObject({ consumed: 0, leftover: 125, variancePct: -100 });
  });

  it("entered above issued gives a negative leftover and positive variance, 1 decimal", () => {
    const r = row(consumptionPlan(planIn({ consumedByMaterial: { fab: 130.12345 } })), "fab");
    expect(r.consumed).toBe(130.123);
    expect(r.leftover).toBe(-5.123);
    expect(r.variancePct).toBe(8.4);
  });

  it("gives null variance when planned is 0, even with something consumed", () => {
    const rows = consumptionPlan(planIn({ receivedGood: 0, consumedByMaterial: { fab: 3 } }));
    expect(row(rows, "fab")).toMatchObject({ planned: 0, consumed: 3, variancePct: null, leftover: 122 });
    expect(row(rows, "lin")).toMatchObject({ planned: 0, consumed: 0, variancePct: null });
  });

  it("factory fabric: supplier factory, issued 0 even if ENZI issued some, leftover 0; other rows stay enzi", () => {
    const rows = consumptionPlan(planIn({ fabricBy: "factory", fabricIds: ["fab", "lin"], consumedByMaterial: { fab: 1 } }));
    expect(row(rows, "fab")).toMatchObject({ supplier: "factory", issued: 0, leftover: 0 });
    expect(row(rows, "lin")).toMatchObject({ supplier: "factory", issued: 0, leftover: 0 });
    expect(row(rows, "btn")).toMatchObject({ supplier: "enzi", issued: 400 });
  });

  it("fabricBy factory with fabricIds empty or omitted marks nothing as factory", () => {
    for (const fabricIds of [undefined, [] as string[]]) {
      const rows = consumptionPlan(planIn({ fabricBy: "factory", ...(fabricIds ? { fabricIds } : {}) }));
      expect(rows.every((r) => r.supplier === "enzi")).toBe(true);
    }
  });

  it("fabricIds are ignored when fabricBy is enzi", () => {
    const rows = consumptionPlan(planIn({ fabricBy: "enzi", fabricIds: ["fab"] }));
    expect(row(rows, "fab")).toMatchObject({ supplier: "enzi", issued: 125 });
  });

  it("a fabricId of another colour's line has no effect", () => {
    const rows = consumptionPlan(planIn({ fabricBy: "factory", fabricIds: ["zip"] }));
    expect(rows.map((r) => r.materialId)).not.toContain("zip");
    expect(rows.every((r) => r.supplier === "enzi")).toBe(true);
  });

  it("does not mutate its inputs", () => {
    const input = planIn({ consumedByMaterial: { fab: 1 } });
    const snap = structuredClone(input);
    Object.freeze(input.issuedByMaterial);
    consumptionPlan(input);
    expect(input).toEqual(snap);
  });
});

describe("closeOut edges (AC2)", () => {
  const plan = consumptionPlan(planIn());
  type Row = { materialId: string; consumed: number };
  /** One row per ENZI plan material (fab, lin, btn), 0 unless overridden, plus any extra rows. */
  const full = (over: Record<string, number> = {}, extra: Row[] = []): Row[] => [
    ...["fab", "lin", "btn"].map((materialId) => ({ materialId, consumed: over[materialId] ?? 0 })),
    ...extra,
  ];
  const input = (over: Partial<CloseOutInput> = {}): CloseOutInput => ({
    order: order(),
    plan,
    rows: full({ fab: 120, lin: 35 }),
    finalPassedQty: 100,
    receivedGood: 100,
    onHandAtFactory: stock({ fab: 125, lin: 40, btn: 400 }),
    factoryLocationId: "loc-f",
    ownerId: "enzi",
    ctx: ctx(),
    ...over,
  });
  const ok = (i: CloseOutInput) => {
    const r = closeOut(i);
    if (!r.ok) throw new Error(r.error);
    return r.patch;
  };
  const error = (i: CloseOutInput) => {
    const r = closeOut(i);
    return r.ok ? null : r.error;
  };

  it("emits one consumption movement per row with consumed > 0, at the factory, for the owner, ref production-order", () => {
    const { movements } = ok(input());
    expect(movements).toHaveLength(2);
    for (const m of movements) {
      expect(m).toMatchObject({ kind: "consumption", state: "ready", locationId: "loc-f", ownerId: "enzi", refType: "production-order", refId: "prd1", at: AT, by: "sourcing" });
    }
    expect(movements.map((m) => [m.skuId, m.qty])).toEqual([
      ["fab", -120],
      ["lin", -35],
    ]);
  });

  it("every movement passes MovementSchema once stamped", () => {
    const { movements } = ok(input({ rows: full({ fab: 116.5499999, lin: 0.001 }) }));
    for (const m of movements) {
      expect(MovementSchema.safeParse({ ...m, id: "m1", createdAt: AT, updatedAt: AT }).success).toBe(true);
    }
    expect(movements.map((m) => m.qty)).toEqual([-116.55, -0.001]);
  });

  it("records consumed 0 rows in closeOut but emits no movement; all-zero closes with no movements", () => {
    const r = ok(input({ rows: full() }));
    expect(r.movements).toEqual([]);
    expect(r.patch.closeOut?.rows).toEqual([
      { materialId: "fab", consumed: 0 },
      { materialId: "lin", consumed: 0 },
      { materialId: "btn", consumed: 0 },
    ]);
  });

  it("a consumed value that rounds to 0 (0.0004) is recorded as 0 with no movement, even with nothing on hand", () => {
    const r = ok(input({ rows: full({ fab: 0.0004 }), onHandAtFactory: stock({}) }));
    expect(r.movements).toEqual([]);
    expect(r.patch.closeOut?.rows[0]).toEqual({ materialId: "fab", consumed: 0 });
  });

  it("partial rows: refused when any ENZI plan material has no row; empty rows refused", () => {
    expect(error(input({ rows: [{ materialId: "fab", consumed: 10 }, { materialId: "lin", consumed: 1 }] }))).toMatch(/every material/);
    expect(error(input({ rows: [] }))).toMatch(/every material/);
  });

  it("factory-supplied plan materials need no row; an all-factory or empty plan closes with empty rows", () => {
    const fPlan = consumptionPlan(planIn({ fabricBy: "factory", fabricIds: ["fab"] }));
    expect(error(input({ plan: fPlan, rows: [{ materialId: "lin", consumed: 1 }, { materialId: "btn", consumed: 0 }] }))).toBeNull();
    const allFactory = consumptionPlan(planIn({ techPack: { bom: [techPack.bom[0]] }, fabricBy: "factory", fabricIds: ["fab"] }));
    expect(ok(input({ plan: allFactory, rows: [] })).movements).toEqual([]);
    expect(ok(input({ plan: [], rows: [] })).patch.closeOut?.rows).toEqual([]);
  });

  it("patch sets status closed, closeOut stamp and appends one history line without mutating the order", () => {
    const o = order();
    const before = structuredClone(o);
    const rowsIn = full({ fab: 1.23456 });
    const rowsSnap = structuredClone(rowsIn);
    const r = ok(input({ order: o, rows: rowsIn }));
    expect(r.patch.status).toBe("closed");
    expect(r.patch.closeOut).toEqual({ rows: full({ fab: 1.235 }), pieces: 100, closedBy: "sourcing", closedAt: AT });
    expect(r.patch.history).toHaveLength(2);
    expect(r.patch.history[0]).toEqual(before.history[0]);
    expect(r.patch.history[1]).toMatchObject({ at: AT, by: "sourcing" });
    expect(r.patch.history[1].text).toContain("PRD-000001");
    expect(o).toEqual(before);
    expect(rowsIn).toEqual(rowsSnap);
  });

  it("the patched order still parses as a ProductionOrder", () => {
    const r = ok(input());
    expect(ProductionOrderSchema.safeParse({ ...order(), ...r.patch }).success).toBe(true);
  });

  it("closing twice: applying the patch then closing again is refused", () => {
    const r = ok(input());
    const closed = { ...order(), ...r.patch };
    expect(error(input({ order: closed }))).toMatch(/already closed/);
  });

  it("a planned (not yet in-production) order is refused", () => {
    expect(error(input({ order: order({ status: "planned" }) }))).toMatch(/has not started/);
  });

  describe("roles", () => {
    for (const role of USER_ROLES) {
      const allowed = role === "sourcing" || role === "founder";
      it(`${role} ${allowed ? "may" : "may not"} close; inactive ${role} may not`, () => {
        expect(error(input({ ctx: ctx(role) })) === null).toBe(allowed);
        expect(error(input({ ctx: ctx(role, "inactive") }))).toMatch(/Only sourcing or the founder/);
      });
    }

    it("founder is the closer named in the patch", () => {
      expect(ok(input({ ctx: ctx("founder") })).patch.closeOut?.closedBy).toBe("founder");
    });

    it("permission is checked before status", () => {
      expect(error(input({ ctx: ctx("qc"), order: order({ status: "closed" }) }))).toMatch(/Only sourcing/);
    });
  });

  it("finalPassedQty and receivedGood: 0, negative, NaN refused; smallest positive accepted", () => {
    for (const v of [0, -1, NaN, -0]) {
      expect(error(input({ finalPassedQty: v }))).toMatch(/final inspection/);
      expect(error(input({ receivedGood: v }))).toMatch(/received/);
    }
    expect(error(input({ finalPassedQty: 1, receivedGood: 1 }))).toBeNull();
    expect(error(input({ finalPassedQty: 0.5, receivedGood: 0.5 }))).toBeNull();
  });

  it("refuses non-finite and negative consumed (Infinity, -Infinity, NaN, -0.001)", () => {
    for (const consumed of [Infinity, -Infinity, NaN, -0.001]) {
      expect(error(input({ rows: full({ fab: consumed }) }))).toMatch(/zero or more/);
    }
  });

  it("consumed exactly on hand is allowed; on hand + 0.001 is refused; +0.0004 rounds and is allowed", () => {
    expect(ok(input({ rows: full({ fab: 125 }) })).movements[0].qty).toBe(-125);
    expect(error(input({ rows: full({ fab: 125.001 }) }))).toMatch(/more than the 125 at the factory/);
    expect(ok(input({ rows: full({ fab: 125.0004 }) })).movements[0].qty).toBe(-125);
  });

  it("a missing on-hand key counts as 0", () => {
    expect(error(input({ rows: full({ lin: 0.001 }), onHandAtFactory: stock({ fab: 125 }) }))).toMatch(/more than the 0/);
  });

  it("refuses a material not in the plan, including another colour's BOM line", () => {
    expect(error(input({ rows: full({}, [{ materialId: "zip", consumed: 1 }]), onHandAtFactory: stock({ zip: 10 }) }))).toMatch(/zip is not a material/);
    expect(error(input({ rows: [{ materialId: "fab", consumed: 1 }], plan: [] }))).toMatch(/not a material/);
  });

  it("refuses a factory-supplied plan row, even with consumed 0", () => {
    const fPlan = consumptionPlan(planIn({ fabricBy: "factory", fabricIds: ["fab"] }));
    expect(error(input({ plan: fPlan, rows: full() }))).toMatch(/bought by the factory/);
  });

  it("refuses duplicate material rows, even when both are zero", () => {
    expect(error(input({ rows: full({}, [{ materialId: "fab", consumed: 0 }]) }))).toMatch(/fab appears twice/);
    expect(error(input({ rows: full({ fab: 60 }, [{ materialId: "fab", consumed: 60 }]) }))).toMatch(/appears twice/);
  });

  it("refuses when a later row breaks a rule", () => {
    expect(closeOut(input({ rows: full({ fab: 10, btn: -1 }) })).ok).toBe(false);
  });

  it("does not mutate frozen inputs", () => {
    const i = input();
    Object.freeze(i.rows);
    i.rows.forEach((x) => Object.freeze(x));
    Object.freeze(i.order.history);
    Object.freeze(i.onHandAtFactory);
    expect(() => closeOut(i)).not.toThrow();
  });
});
