import { describe, expect, it } from "vitest";
import {
  MovementSchema,
  balances,
  binMove,
  ownerChange,
  reverse,
  sellable,
  stateChange,
  transferOut,
  onHand,
  validateMovementBatch,
  type Movement,
  type NewMovement,
} from "./ledger";

const AT = "2026-12-01T10:00:00.000Z";
const AT2 = "2026-12-02T10:00:00.000Z";
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-bl${++n}`, createdAt: AT, updatedAt: AT });
const mv = (over: Partial<NewMovement> = {}): NewMovement => ({
  at: AT, skuId: "sku-a", locationId: "loc-w", state: "ready", ownerId: "co-in", qty: 1, kind: "receipt", by: "t", ...over,
});
const bm = { skuId: "sku-a", locationId: "loc-w", state: "ready" as const, ownerId: "co-in", at: AT, by: "t", refId: "bm-1" };

describe("binMove", () => {
  it("builds -fromBin/+toBin legs with the same place, state, owner, refId and at", () => {
    const [a, b] = binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 4 });
    expect([a.binId, a.qty, b.binId, b.qty]).toEqual(["A-01", -4, "B-02", 4]);
    for (const l of [a, b]) {
      expect(l).toMatchObject({ kind: "bin-move", skuId: "sku-a", locationId: "loc-w", state: "ready", ownerId: "co-in", refId: "bm-1", at: AT });
      expect(MovementSchema.safeParse(stamp(l)).success).toBe(true);
    }
  });

  it("keeps onHand per location (and per state/owner) constant and moves the bin balance", () => {
    const data: NewMovement[] = [mv({ binId: "A-01", qty: 10 }), ...binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 4 })];
    expect(onHand(data, { locationId: "loc-w" })).toBe(10);
    expect(onHand(data, { locationId: "loc-w", state: "ready", ownerId: "co-in" })).toBe(10);
    expect(onHand(data, { binId: "A-01" })).toBe(6);
    expect(onHand(data, { binId: "B-02" })).toBe(4);
  });

  it("moving every piece out of a bin drops that bin's row", () => {
    const data = [mv({ binId: "A-01", qty: 3 }), ...binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 3 })];
    expect(balances(data)).toEqual([expect.objectContaining({ binId: "B-02", qty: 3 })]);
  });

  it.each([0, -2, Number.NaN])("throws on qty %s", (qty) => {
    expect(() => binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty })).toThrow();
  });

  it("throws when fromBin === toBin", () => {
    expect(() => binMove({ ...bm, fromBin: "A-01", toBin: "A-01", qty: 1 })).toThrow();
  });

  it("overspending a bin is refused, even when another bin at the same place has stock", () => {
    const existing = [stamp(mv({ binId: "A-01", qty: 2 })), stamp(mv({ binId: "C-03", qty: 50 }))];
    const p = validateMovementBatch(existing, binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 3 }));
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/Not enough stock/);
    expect(p[0]).toMatch(/A-01/);
    expect(validateMovementBatch(existing, binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 2 }))).toEqual([]);
  });

  it("moves from no bin into a bin", () => {
    const legs = binMove({ ...bm, fromBin: undefined as unknown as string, toBin: "A-01", qty: 2 });
    expect("binId" in legs[0]).toBe(false);
    expect(legs[1].binId).toBe("A-01");
    const existing = [stamp(mv({ qty: 2 }))];
    expect(validateMovementBatch(existing, legs)).toEqual([]);
    expect(balances([...existing, ...legs])).toEqual([expect.objectContaining({ binId: "A-01", qty: 2 })]);
  });

  it("moves from a bin to no bin", () => {
    const legs = binMove({ ...bm, fromBin: "A-01", toBin: undefined as unknown as string, qty: 2 });
    expect(legs[0].binId).toBe("A-01");
    expect("binId" in legs[1]).toBe(false);
    const data = [mv({ binId: "A-01", qty: 2 }), ...legs];
    const rows = balances(data);
    expect(rows).toHaveLength(1);
    expect(rows[0].qty).toBe(2);
    expect("binId" in rows[0]).toBe(false);
  });

  it("no-bin stock does not cover a bin-move out of a named bin", () => {
    expect(validateMovementBatch([stamp(mv({ qty: 10 }))], binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 1 }))).toHaveLength(1);
  });

  it("reversing both legs of a bin-move puts the pieces back", () => {
    const orig = [stamp(mv({ binId: "A-01", qty: 5 }))];
    const legs = binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 5 }).map(stamp);
    const revs = legs.map((l) => reverse(l, "t", "wrong bin", AT2));
    expect(revs.map((r) => [r.binId, r.qty, r.kind])).toEqual([["A-01", 5, "reversal"], ["B-02", -5, "reversal"]]);
    expect(revs.map((r) => r.refId)).toEqual(legs.map((l) => l.id));
    expect(validateMovementBatch([...orig, ...legs], revs)).toEqual([]);
    expect(balances([...orig, ...legs, ...revs])).toEqual([expect.objectContaining({ binId: "A-01", qty: 5 })]);
  });

  it("reversing only the +toBin leg after the pieces moved on is refused", () => {
    const orig = [stamp(mv({ binId: "A-01", qty: 5 }))];
    const legs = binMove({ ...bm, fromBin: "A-01", toBin: "B-02", qty: 5 }).map(stamp);
    const onward = binMove({ ...bm, fromBin: "B-02", toBin: "C-03", qty: 5, refId: "bm-2" }).map(stamp);
    expect(validateMovementBatch([...orig, ...legs, ...onward], [reverse(legs[1], "t", "x", AT2)])).toHaveLength(1);
  });
});

describe("lots", () => {
  it("lot vs no-lot rows are kept apart, and different lots too", () => {
    const rows = balances([mv({ qty: 1 }), mv({ lotId: "L1", qty: 2 }), mv({ lotId: "L2", qty: 4 }), mv({ lotId: "L1", qty: 8 })]);
    expect(rows).toHaveLength(3);
    const noLot = rows.find((r) => r.qty === 1)!;
    expect(noLot.lotId ?? undefined).toBeUndefined();
    expect(rows.find((r) => r.lotId === "L1")?.qty).toBe(10);
    expect(rows.find((r) => r.lotId === "L2")?.qty).toBe(4);
  });

  it("null and undefined lot are the same (no lot)", () => {
    const rows = balances([mv({ qty: 3 }), mv({ lotId: null, qty: 4 })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].qty).toBe(7);
    expect(rows[0].lotId ?? undefined).toBeUndefined();
    expect(validateMovementBatch([stamp(mv({ qty: 3 }))], [transferOut({ ...bm, lotId: null, qty: 3 })])).toEqual([]);
    expect(MovementSchema.safeParse(stamp(mv({ lotId: null }))).success).toBe(true);
  });

  it("an empty-string lot is rejected by the schema", () => {
    expect(MovementSchema.safeParse(stamp(mv({ lotId: "" }))).success).toBe(false);
  });

  it("filters balances and onHand by lot", () => {
    const data = [mv({ qty: 1 }), mv({ lotId: "L1", qty: 2 }), mv({ lotId: "L2", qty: 4 }), mv({ lotId: null, qty: 8 })];
    expect(onHand(data, { lotId: "L1" })).toBe(2);
    expect(onHand(data, { lotId: "L2" })).toBe(4);
    expect(onHand(data, { lotId: "nope" })).toBe(0);
    expect(onHand(data)).toBe(15);
    expect(balances(data, { lotId: "L2" })).toEqual([expect.objectContaining({ lotId: "L2", qty: 4 })]);
    expect(onHand(data, { lotId: "L1", state: "held" })).toBe(0);
  });

  it("lot stock does not cover a no-lot withdrawal, and vice versa", () => {
    expect(validateMovementBatch([stamp(mv({ lotId: "L1", qty: 10 }))], [transferOut({ ...bm, qty: 1 })])).toHaveLength(1);
    expect(validateMovementBatch([stamp(mv({ qty: 10 }))], [transferOut({ ...bm, lotId: "L1", qty: 1 })])).toHaveLength(1);
  });

  it("helpers copy lotId to every leg", () => {
    const withLot = { ...bm, lotId: "L1" };
    const legs = [
      ...binMove({ ...withLot, fromBin: "A-01", toBin: "B-02", qty: 1 }),
      ...stateChange({ ...withLot, from: "ready", to: "held", qty: 1 }),
      ...ownerChange({ ...withLot, fromOwner: "co-sg", toOwner: "co-in", qty: 1 }),
      transferOut({ ...withLot, qty: 1 }),
    ];
    for (const l of legs) expect(l.lotId).toBe("L1");
  });

  it("helpers given a null lot write no lot", () => {
    const legs = binMove({ ...bm, lotId: null, fromBin: "A-01", toBin: "B-02", qty: 1 });
    for (const l of legs) expect(l.lotId ?? undefined).toBeUndefined();
  });

  it("reverse keeps the lot", () => {
    const orig = stamp(mv({ lotId: "L1", qty: 3 }));
    const r = reverse(orig, "t", "x", AT2);
    expect(r.lotId).toBe("L1");
    expect(balances([orig, r])).toEqual([]);
  });
});

describe("sellable is unaffected by bins and lots", () => {
  it("sums ready across bins and lots, before and after a bin-move", () => {
    const data: NewMovement[] = [
      mv({ binId: "A-01", qty: 3 }),
      mv({ binId: "B-02", lotId: "L1", qty: 4 }),
      mv({ lotId: null, qty: 1 }),
    ];
    expect(sellable(data, "sku-a", "loc-w", { channel: "store" })).toBe(8);
    expect(sellable(data, "sku-a", "loc-w", { channel: "online" })).toBe(6);
    data.push(...binMove({ ...bm, fromBin: "A-01", toBin: "C-03", qty: 3 }));
    data.push(...binMove({ ...bm, lotId: "L1", fromBin: "B-02", toBin: "C-03", qty: 2 }));
    expect(sellable(data, "sku-a", "loc-w", { channel: "store" })).toBe(8);
    expect(sellable(data, "sku-a", "loc-w", { channel: "online" })).toBe(6);
  });

  it("a bin-move of held stock does not make it sellable", () => {
    const data = [mv({ state: "held", binId: "A-01", qty: 5 }), ...binMove({ ...bm, state: "held", fromBin: "A-01", toBin: "B-02", qty: 5 })];
    expect(sellable(data, "sku-a", "loc-w", { channel: "store" })).toBe(0);
  });
});
