// E34.5 edges: close-out and write-off per roll, every stock move through the ledger's own check (R8-R10, ADR-252, ADR-258).
import { describe, expect, it } from "vitest";

import { postCapitalisation } from "../finance/post-stock";
import type { CostEvent } from "../finance/valuation";
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { Actor, Ctx } from "../procurement/requisition";
import { issueMovements } from "../procurement/work-order";
import { balances, MovementSchema, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import { closeOut, consumptionPlan, materialUse, orderStock, takeFrom, type CloseOutInput, type FactoryStock } from "./close-out";
import { defaultPlan, ProductionOrderSchema, type ProductionOrder } from "./order";
import { writeOffOrder } from "./write-off";

const AT = "2026-12-10T10:00:00.000Z";
const FACTORY = "loc-f";
const HOME = "loc-home";
const ctx: Ctx = { user: { id: "u", name: "Sujith", role: "founder" } as Actor, at: AT };

type Line = { materialId: string; qty: number; lotId?: string };
type Po = Pick<PurchaseOrder, "id" | "companyId" | "issues" | "components">;
const fab = (qty: number, lotId?: string): Line => ({ materialId: "fab", qty, ...(lotId ? { lotId } : {}) });

/** `batches` in the order they were issued; a PO keeps its issues newest first. */
const po = (id: string, ...batches: Line[][]): Po => ({
  id,
  companyId: "co-in",
  components: [{ materialId: "fab", qtyPerUnit: 1, uom: "m" }],
  issues: batches.map((lines, i) => ({ id: `${id}-${i}`, lines, by: "R", at: `2026-12-0${i + 1}T09:00:00.000Z` })).reverse(),
});

const order = (id = "prd1", over: Partial<ProductionOrder> = {}): ProductionOrder => ({
  id, createdAt: "t", updatedAt: "t", number: id.toUpperCase(), poId: "po", poLineId: "l", styleId: "s", colourCode: "c", techPackId: "tp", techPackVersion: 1,
  fabricBy: "enzi", sizeRatio: [{ size: "M", qty: 300 }], plan: defaultPlan("2026-12-20"), reports: [], lateReasons: {}, status: "in-production", history: [], ...over,
});

/** A ledger that refuses what the real one refuses. */
class Ledger {
  rows: Movement[] = [];
  append(batch: readonly NewMovement[]) {
    const stamped = batch.map((m, i) => MovementSchema.parse({ ...m, id: `m${this.rows.length + i}`, createdAt: AT, updatedAt: AT }));
    expect(validateMovementBatch(this.rows, batch)).toEqual([]);
    this.rows.push(...stamped);
    return stamped;
  }
  /** Buys and issues every line of the order; `before` drops the roll number at the factory, as it was before ADR-258. */
  issue(p: Po, before = false) {
    for (const issue of [...p.issues!].reverse()) {
      const moves = issueMovements(p, issue.lines, HOME, FACTORY, "R", issue.at);
      this.append(moves.filter((m) => m.kind === "transfer-out").map((m) => ({ ...m, kind: "opening" as const, qty: -m.qty })));
      this.append(before ? moves.map((m) => (m.kind === "transfer-in" ? { ...m, lotId: undefined } : m)) : moves);
    }
    return this;
  }
  at(locationId: string): FactoryStock[] {
    return balances(this.rows, { state: "ready", locationId, ownerId: "co-in" }).map((b) => ({ materialId: b.skuId, lotId: b.lotId, qty: b.qty }));
  }
  /** [roll or "loose", quantity], sorted. */
  left = (locationId = FACTORY) => this.at(locationId).map((s) => [s.lotId ?? "loose", s.qty]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

const techPack = { bom: [{ materialId: "fab", qtyPerGarment: 1.3, uom: "m" }] };
const plan = consumptionPlan({ order: order(), techPack, receivedGood: 300, issuedByMaterial: { fab: 400 }, fabricBy: "enzi" });
type Row = CloseOutInput["rows"][number];
const closeRows = (l: Ledger, p: Po, rows: readonly Row[], over: Partial<CloseOutInput> = {}) =>
  closeOut({ order: order(), plan, rows, finalPassedQty: 300, receivedGood: 300, onHandAtFactory: orderStock(p, l.at(FACTORY), "fab"), factoryLocationId: FACTORY, ownerId: "co-in", ctx, ...over });
/** One figure for the material, taken from the order's stock as the close-out screen does, then written to the ledger. */
const closeQty = (l: Ledger, p: Po, qty: number) => {
  const rows = takeFrom(orderStock(p, l.at(FACTORY), "fab"), qty);
  if (!rows) return "not enough";
  const r = closeRows(l, p, rows.map((t) => ({ materialId: "fab", lotId: t.lotId, consumed: t.qty })));
  if (!r.ok) return r.error;
  return l.append(r.patch.movements).map((m) => [m.lotId ?? "loose", m.qty]);
};
const writeOff = (l: Ledger, p: Po, back: number) => {
  const r = writeOffOrder(order(), { reason: "Dropped", toLocationId: HOME, back: [{ materialId: "fab", qty: back }] }, {
    po: p, onHandAtFactory: orderStock(p, l.at(FACTORY), "fab"), factoryLocationId: FACTORY, placeIds: [HOME], ownerId: "co-in", ctx,
  });
  if (!r.ok) throw new Error(r.error);
  return { moves: l.append(r.patch.movements).map((m) => [m.kind, m.lotId ?? "loose", m.locationId, m.qty]), saved: r.patch.patch.writeOff! };
};
const error = (r: ReturnType<typeof closeOut>) => (r.ok ? "ok" : r.error);
const bought = (qty: number, valueMinor: number): CostEvent[] => [{ kind: "receipt", companyId: "co-in", skuId: "fab", date: "2026-12-01", seq: 1, qty, valueMinor }];
const debit = (moves: readonly Movement[], costs: CostEvent[]) => {
  const r = postCapitalisation(moves, costs);
  if (!("drafts" in r)) throw new Error(r.refusal);
  expect(r.drafts).toHaveLength(1);
  return r.drafts[0]!.lines;
};

const EXAMPLE = po("po", [fab(250, "R1")], [fab(150, "R2")]);
const EXAMPLE_ROWS: Row[] = [{ materialId: "fab", lotId: "R1", consumed: 245, wasted: 5 }, { materialId: "fab", lotId: "R2", consumed: 145, wasted: 3 }];
const closeExample = () => {
  const l = new Ledger().issue(EXAMPLE);
  const r = closeRows(l, EXAMPLE, EXAMPLE_ROWS);
  if (!r.ok) throw new Error(r.error);
  return { l, moves: l.append(r.patch.movements), closed: { ...order(), ...r.patch.patch } };
};

describe("the worked example (AC 1-3)", () => {
  it("takes 245 and 145 m, leaves 5 m on each roll and posts 121,680", () => {
    const { l, moves, closed } = closeExample();
    expect(moves.map((m) => [m.kind, m.lotId, m.qty])).toEqual([["consumption", "R1", -245], ["consumption", "R2", -145]]);
    expect(l.left()).toEqual([["R1", 5], ["R2", 5]]);
    expect(debit(moves, bought(400, 12_480_000))).toEqual([{ account: "1300", debit: 12_168_000, credit: 0 }, { account: "1310", debit: 0, credit: 12_168_000 }]);
    expect(ProductionOrderSchema.parse(closed).closeOut).toEqual({ rows: EXAMPLE_ROWS, pieces: 300, closedBy: "Sujith", closedAt: AT });
  });

  it("posts the same journal as one row of 390 m when the average does not divide", () => {
    // 400 m cost 1,24,800.04. 390 of 400 is 1,21,680.039, so 12,168,004 paise.
    const costs = bought(400, 12_480_004);
    const { moves } = closeExample();
    expect(debit([{ ...moves[0]!, qty: -390 }], costs)[0]).toEqual({ account: "1300", debit: 12_168_004, credit: 0 });
    expect(debit(moves, costs)[0]).toEqual({ account: "1300", debit: 12_168_004, credit: 0 });
  });
});

describe("which stock an order draws on (AC 5, ADR-258)", () => {
  it("a roll issued in two parts is one row, in the place of its first issue", () => {
    const p = po("po", [fab(60, "R1")], [fab(50, "R2")], [fab(40, "R1")]);
    const l = new Ledger().issue(p);
    expect(orderStock(p, l.at(FACTORY), "fab")).toEqual([fab(100, "R1"), fab(50, "R2")]);
    expect(closeQty(l, p, 120)).toEqual([["R1", -100], ["R2", -20]]);
    expect(l.left()).toEqual([["R2", 30]]);
  });

  it.each([["A", "B"], ["B", "A"]] as const)("one roll, two open orders: closing %s first leaves the other its whole share", (first, second) => {
    const p = { A: po("po-a", [fab(100, "R1")]), B: po("po-b", [fab(150, "R1")]) };
    const share = { A: 100, B: 150 };
    const l = new Ledger().issue(p.A).issue(p.B);
    const over = closeRows(l, p[first], [{ materialId: "fab", lotId: "R1", consumed: share[first] + 0.001 }]);
    expect(error(over)).toBe(`fab, roll R1: ${share[first]}.001 consumed is more than the ${share[first]} at the factory.`);
    expect(closeQty(l, p[first], share[first])).toEqual([["R1", -share[first]]]);
    expect(l.left()).toEqual([["R1", share[second]]]);
    expect(closeQty(l, p[second], share[second])).toEqual([["R1", -share[second]]]);
    expect(l.left()).toEqual([]);
  });

  it("rolls are used before loose material", () => {
    const p = po("po", [fab(50), fab(100, "R1")]);
    const l = new Ledger().issue(p);
    expect(closeQty(l, p, 130)).toEqual([["R1", -100], ["loose", -30]]);
    expect(l.left()).toEqual([["loose", 20]]);
  });

  it("fabric issued by roll before the change is loose at the factory and still closes", () => {
    const l = new Ledger().issue(EXAMPLE, true);
    expect(closeQty(l, EXAMPLE, 390)).toEqual([["loose", -390]]);
    expect(l.left()).toEqual([["loose", 10]]);
  });

  it.each([true, false])("old loose fabric and a new part of the same roll: both orders close in full (old one first: %s)", (oldFirst) => {
    const old = po("po-old", [fab(100, "R1")]);
    const fresh = po("po-new", [fab(150, "R1")]);
    const l = new Ledger().issue(old, true).issue(fresh);
    const steps: [Po, number][] = [[old, 100], [fresh, 150]];
    for (const [p, qty] of oldFirst ? steps : steps.reverse()) expect(closeQty(l, p, qty)).not.toBeTypeOf("string");
    expect(l.left()).toEqual([]);
  });
});

describe("limits of one roll (R8)", () => {
  it("0.1 + 0.2 m is exactly 0.3 m, and a roll of 0.001 m can be used up", () => {
    const p = po("po", [fab(0.1, "R1")], [fab(0.2, "R1"), fab(0.001, "R2")]);
    const l = new Ledger().issue(p);
    expect(orderStock(p, l.at(FACTORY), "fab")).toEqual([fab(0.3, "R1"), fab(0.001, "R2")]);
    expect(closeQty(l, p, 0.302)).toBe("not enough");
    expect(closeQty(l, p, 0.301)).toEqual([["R1", -0.3], ["R2", -0.001]]);
    expect(l.left()).toEqual([]);
  });

  it("all of a roll closes; 0.001 m more is refused although the other roll has plenty", () => {
    const l = new Ledger().issue(EXAMPLE);
    const rows = (r1: number): Row[] => [{ materialId: "fab", lotId: "R1", consumed: r1 }, { materialId: "fab", lotId: "R2", consumed: 0 }];
    expect(error(closeRows(l, EXAMPLE, rows(250.001)))).toBe("fab, roll R1: 250.001 consumed is more than the 250 at the factory.");
    const r = closeRows(l, EXAMPLE, rows(250));
    if (!r.ok) throw new Error(r.error);
    expect(l.append(r.patch.movements).map((m) => [m.lotId, m.qty])).toEqual([["R1", -250]]); // nothing for the untouched roll
    expect(r.patch.patch.closeOut!.rows).toEqual(rows(250));
    expect(l.left()).toEqual([["R2", 150]]);
  });

  it("wasted may be all of what was consumed, never more, negative or not a number", () => {
    const l = new Ledger().issue(EXAMPLE);
    const waste = (consumed: number, wasted: number) => error(closeRows(l, EXAMPLE, [{ materialId: "fab", lotId: "R1", consumed, wasted }]));
    const refusal = "fab, roll R1: wasted must be zero or more, and no more than what was consumed.";
    expect(waste(5, 5)).toBe("ok");
    expect(waste(0, 0)).toBe("ok");
    for (const [consumed, wasted] of [[5, 5.001], [0, 0.001], [5, -0.001], [5, NaN], [5, Infinity]] as const) expect(waste(consumed, wasted), `${wasted} of ${consumed}`).toBe(refusal);
  });

  it("the same roll twice is refused; a roll next to loose material is not; every material needs a row", () => {
    const p = po("po", [fab(100, "R1"), fab(20)]);
    const l = new Ledger().issue(p);
    const r1: Row = { materialId: "fab", lotId: "R1", consumed: 40 };
    expect(error(closeRows(l, p, [r1, r1]))).toBe("fab, roll R1 appears twice.");
    expect(error(closeRows(l, p, [r1, { materialId: "fab", consumed: 5 }]))).toBe("ok");
    const two = consumptionPlan({ order: order(), techPack: { bom: [...techPack.bom, { materialId: "btn", qtyPerGarment: 1, uom: "pcs" }] }, receivedGood: 300, issuedByMaterial: { fab: 120 }, fabricBy: "enzi" });
    expect(error(closeRows(l, p, [r1, { materialId: "fab", consumed: 5 }], { plan: two }))).toBe("Enter what was used for every material.");
  });
});

describe("write-off by roll (AC 1)", () => {
  const p = po("po", [fab(100, "R1")], [fab(50, "R2"), fab(20)]);

  it("part of a roll leaves the factory under its number and comes back loose; the rest is written off across the rolls and loose", () => {
    const l = new Ledger().issue(p);
    const { moves, saved } = writeOff(l, p, 60);
    expect(moves).toEqual([
      ["transfer-out", "R1", FACTORY, -60],
      ["transfer-in", "loose", HOME, 60],
      ["consumption", "R1", FACTORY, -40],
      ["consumption", "R2", FACTORY, -50],
      ["consumption", "loose", FACTORY, -20],
    ]);
    expect([l.left(), l.left(HOME)]).toEqual([[], [["loose", 60]]]);
    expect([saved.back, saved.written]).toEqual([[fab(60)], [fab(110)]]);
  });

  it("a return over two rolls is loose at our place and can be issued again and closed", () => {
    const l = new Ledger().issue(p);
    const { moves } = writeOff(l, p, 120);
    expect(moves.filter((m) => m[0] === "transfer-out")).toEqual([["transfer-out", "R1", FACTORY, -100], ["transfer-out", "R2", FACTORY, -20]]);
    expect(moves.filter((m) => m[0] === "consumption")).toEqual([["consumption", "R2", FACTORY, -30], ["consumption", "loose", FACTORY, -20]]);
    expect([l.left(), l.left(HOME)]).toEqual([[], [["loose", 120]]]);
    const next = po("po-next", [fab(120)]);
    l.append(issueMovements(next, next.issues![0]!.lines, HOME, FACTORY, "R", AT));
    expect([l.left(), l.left(HOME)]).toEqual([[["loose", 120]], []]);
    expect(closeQty(l, next, 120)).toEqual([["loose", -120]]);
    expect(l.left()).toEqual([]);
  });

  it("of a shared roll only this order's share is written off", () => {
    const other = po("po-b", [fab(150, "R1")]);
    const l = new Ledger().issue(other).issue(p);
    writeOff(l, p, 0);
    expect(l.left()).toEqual([["R1", 150]]);
    expect(closeQty(l, other, 150)).toEqual([["R1", -150]]);
  });
});

describe("orders without rolls and orders closed earlier (AC 4)", () => {
  const common = { at: AT, skuId: "fab", ownerId: "co-in", refType: "production-order", refId: "prd1", by: "Sujith", state: "ready" };

  it("closing and writing off loose material give the same movements as before, with no roll field", () => {
    const p = po("po", [fab(400)]);
    const l = new Ledger().issue(p);
    const c = closeRows(l, p, [{ materialId: "fab", consumed: 390 }]);
    expect(c.ok && c.patch.movements).toStrictEqual([{ ...common, locationId: FACTORY, kind: "consumption", qty: -390, reason: "Closing PRD1" }]);
    const w = writeOffOrder(order(), { reason: "x", toLocationId: HOME, back: [fab(40)] }, { po: p, onHandAtFactory: orderStock(p, l.at(FACTORY), "fab"), factoryLocationId: FACTORY, placeIds: [HOME], ownerId: "co-in", ctx });
    expect(w.ok && w.patch.movements).toStrictEqual([
      { ...common, locationId: FACTORY, kind: "transfer-out", qty: -40 },
      { ...common, locationId: HOME, kind: "transfer-in", qty: 40 },
      { ...common, locationId: FACTORY, kind: "consumption", qty: -360, reason: "Written off PRD1" },
    ]);
  });

  it("a close-out saved without roll, waste or pieces loads unchanged", () => {
    const closeOutOld = { rows: [{ materialId: "fab", consumed: 92 }, { materialId: "btn", consumed: 0 }], closedBy: "Aditi Rao", closedAt: AT };
    expect(ProductionOrderSchema.parse(order("prd1", { status: "closed", closeOut: closeOutOld })).closeOut).toStrictEqual(closeOutOld);
  });
});

describe("materialUse (R9)", () => {
  it("no pieces gives no per-piece figure, nothing consumed gives no waste %, and other materials are left out", () => {
    const rows = [...EXAMPLE_ROWS, { materialId: "btn", consumed: 900, wasted: 90 }];
    expect(materialUse(rows, "fab", 0)).toStrictEqual({ used: 382, wasted: 8, wastePct: 2.1 });
    expect(materialUse([{ materialId: "fab", consumed: 0 }], "fab", 300)).toStrictEqual({ used: 0, wasted: 0, perPiece: 0 });
    expect(materialUse([], "fab", 0)).toStrictEqual({ used: 0, wasted: 0 });
    expect(materialUse([{ materialId: "fab", consumed: 0.3, wasted: 0.1 }, { materialId: "fab", consumed: 0.3, wasted: 0.2 }], "fab", 3)).toStrictEqual({ used: 0.3, wasted: 0.3, perPiece: 0.1, wastePct: 50 });
  });
});
