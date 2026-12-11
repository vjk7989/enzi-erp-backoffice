import { describe, expect, it } from "vitest";
import { balances, binMove, MovementSchema, onHand, STOCK_STATES, validateMovementBatch, type Movement, type NewMovement, type StockState } from "./ledger";
import { planBinMove } from "./bin-move";

// S4.1.3 edges: putaway = paired bin-move from no bin into a bin (ADR-035 #2); planBinMove refuses reserved and on-the-way.
const AT = "2026-12-11T09:00:00.000Z";
const WH = "loc-wh";
let seq = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-pa-${++seq}`, createdAt: AT, updatedAt: AT });
const put = (qty: number, o: { bin?: string; state?: StockState; lot?: string; sku?: string } = {}) =>
  stamp({
    at: AT, skuId: o.sku ?? "s1", locationId: WH, ...(o.bin ? { binId: o.bin } : {}), ...(o.lot ? { lotId: o.lot } : {}),
    state: o.state ?? "ready", ownerId: "co-in", qty, kind: "opening", by: "Seed",
  });
const mv = { skuId: "s1", locationId: WH, toBin: "B-02", state: "ready" as StockState, ownerId: "co-sg", qty: 3, at: AT, by: "w", refId: "pa-1" };

describe("binMove from no bin (putaway)", () => {
  it("keeps owner, state and lot on both legs; the out leg has no binId key at all", () => {
    const [a, b] = binMove({ ...mv, state: "held", lotId: "lot-7" });
    expect("binId" in a).toBe(false);
    for (const leg of [a, b]) {
      expect([leg.ownerId, leg.state, leg.lotId, leg.kind, leg.refId, leg.locationId, leg.skuId]).toEqual(["co-sg", "held", "lot-7", "bin-move", "pa-1", WH, "s1"]);
    }
    expect([a.qty, b.qty, b.binId]).toEqual([-3, 3, "B-02"]);
  });

  it.each(STOCK_STATES)("state %s is kept and the pair nets to zero per SKU", (state) => {
    const legs = binMove({ ...mv, state });
    expect(legs.every((l) => l.state === state)).toBe(true);
    expect(onHand(legs, { skuId: "s1" })).toBe(0);
  });

  it("both legs parse as movements once stamped", () => {
    for (const leg of binMove(mv)) expect(MovementSchema.safeParse(stamp(leg)).success).toBe(true);
  });

  it("moves unbinned stock into the bin: the no-bin row empties, the bin row holds it, the place total is unchanged", () => {
    const existing = [put(5)];
    const legs = binMove({ ...mv, ownerId: "co-in", qty: 5 });
    expect(validateMovementBatch(existing, legs)).toEqual([]);
    const after = [...existing, ...legs.map(stamp)];
    expect(balances(after).map((r) => [r.binId, r.qty])).toEqual([["B-02", 5]]);
    expect(onHand(after, { skuId: "s1", locationId: WH })).toBe(5);
  });

  it("binMove itself does not check stock: moving more than is unbinned builds the pair, and the ledger batch check refuses it", () => {
    const existing = [put(2), put(10, { bin: "A-01" })];
    const legs = binMove({ ...mv, ownerId: "co-in", qty: 3 });
    expect(legs.map((l) => l.qty)).toEqual([-3, 3]);
    expect(validateMovementBatch(existing, legs)).toEqual(["Not enough stock: s1 at loc-wh is ready, owner co-in; this would leave -1."]);
  });

  it("unbinned stock of another lot does not cover the move", () => {
    const existing = [put(5, { lot: "lot-a" })];
    expect(validateMovementBatch(existing, binMove({ ...mv, ownerId: "co-in", qty: 5, lotId: "lot-b" }))).toHaveLength(1);
    expect(validateMovementBatch(existing, binMove({ ...mv, ownerId: "co-in", qty: 5, lotId: "lot-a" }))).toEqual([]);
  });

  it("same bin is still refused, including an explicit fromBin equal to toBin", () => {
    expect(() => binMove({ ...mv, fromBin: "B-02" })).toThrow("Nothing to change.");
  });

  it("fromBin undefined and toBin undefined is refused as the same (no) bin", () => {
    expect(() => binMove({ ...mv, toBin: undefined as never })).toThrow("Nothing to change.");
  });

  it('fromBin "" is NOT treated as no bin: binMove writes binId "" which the movement schema refuses (recorded)', () => {
    const [a] = binMove({ ...mv, fromBin: "" });
    expect(a.binId).toBe("");
    expect(MovementSchema.safeParse(stamp(a)).success).toBe(false);
  });

  it.each([0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("qty %s is refused", (qty) => {
    expect(() => binMove({ ...mv, qty })).toThrow("Quantity must be a number above zero.");
  });

  it("fractional qty is allowed (pieces(), not wholePieces()); 1.5 and the 3-decimal limit pass the schema", () => {
    for (const qty of [1.5, 0.001]) {
      const legs = binMove({ ...mv, qty });
      expect(legs.map((l) => l.qty)).toEqual([-qty, qty]);
      expect(legs.every((l) => MovementSchema.safeParse(stamp(l)).success)).toBe(true);
    }
  });

  it("a 4-decimal qty is built by binMove but refused by the movement schema (recorded)", () => {
    const legs = binMove({ ...mv, qty: 0.0001 });
    expect(legs.some((l) => MovementSchema.safeParse(stamp(l)).success)).toBe(false);
  });

  it("bin to bin still works and stays paired", () => {
    const [a, b] = binMove({ ...mv, fromBin: "A-01" });
    expect([a.binId, a.qty, b.binId, b.qty]).toEqual(["A-01", -3, "B-02", 3]);
  });
});

describe("planBinMove by state (warehouse user)", () => {
  const w = { name: "w", role: "warehouse" as const };
  const ln = (state: StockState, over: object = {}) => ({ skuId: "s1", state, ownerId: "co-in", qty: 2, ...over });
  const input = (lines: ReturnType<typeof ln>[]) => ({ locationId: WH, fromBin: "A-01", toBin: "B-02", lines });
  const RESERVED = "Reserved stock is tied to its order or transfer, so it cannot move between bins.";
  const ON_THE_WAY = "Stock on the way is not in a bin yet, so it cannot be moved.";

  it.each(["ready", "held", "rejected", "rework", "awaiting-inspection"] as const)("%s is allowed and keeps its state", (state) => {
    const r = planBinMove(input([ln(state)]), w, AT, "x");
    expect(r.ok && r.movements.map((m) => [m.state, m.binId, m.qty])).toEqual([[state, "A-01", -2], [state, "B-02", 2]]);
  });

  it("reserved and on-the-way are refused with one sentence each", () => {
    expect(planBinMove(input([ln("reserved")]), w, AT, "x")).toEqual({ ok: false, error: RESERVED });
    expect(planBinMove(input([ln("on-the-way")]), w, AT, "x")).toEqual({ ok: false, error: ON_THE_WAY });
  });

  it("a batch with one reserved line among ready lines refuses the whole batch and returns no movements", () => {
    const r = planBinMove(input([ln("ready"), ln("held", { skuId: "s2" }), ln("reserved", { skuId: "s3" })]), w, AT, "x");
    expect(r).toEqual({ ok: false, error: RESERVED });
    expect("movements" in r).toBe(false);
  });

  it("a batch with reserved and on-the-way reports reserved first", () => {
    expect(planBinMove(input([ln("on-the-way"), ln("reserved")]), w, AT, "x")).toEqual({ ok: false, error: RESERVED });
  });

  it("the founder is refused reserved stock too", () => {
    expect(planBinMove(input([ln("reserved")]), { name: "f", role: "founder" }, AT, "x")).toEqual({ ok: false, error: RESERVED });
  });

  it("a store at its own place is refused reserved stock; held is still the store sentence", () => {
    const me = { name: "s", role: "store" as const, locationId: WH };
    expect(planBinMove(input([ln("reserved")]), me, AT, "x")).toEqual({ ok: false, error: RESERVED });
    expect(planBinMove(input([ln("held"), ln("reserved")]), me, AT, "x")).toEqual({ ok: false, error: "A store cannot move held or rejected stock." });
  });

  it("no fromBin plans a putaway from no bin (S4.1.4); an empty fromBin is still refused", () => {
    const r = planBinMove({ ...input([ln("ready")]), fromBin: undefined }, w, AT, "x");
    expect(r.ok && r.movements[0]!.binId).toBeUndefined();
    expect(planBinMove({ ...input([ln("ready")]), fromBin: "" }, w, AT, "x")).toEqual({ ok: false, error: "Choose both bins." });
  });

  it("qty checks run before state checks: a bad qty on a reserved line reports the qty sentence", () => {
    expect(planBinMove(input([ln("reserved", { qty: 0 })]), w, AT, "x")).toEqual({ ok: false, error: "Every line needs a quantity above zero." });
  });

  it("an Infinity qty is refused in one sentence, never a throw (S4.1.4)", () => {
    expect(planBinMove(input([ln("ready", { qty: Number.POSITIVE_INFINITY })]), w, AT, "x")).toEqual({ ok: false, error: "Every line needs a whole number of pieces." });
  });
});
