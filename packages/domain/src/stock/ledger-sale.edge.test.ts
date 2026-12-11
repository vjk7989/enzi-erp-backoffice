// S3.1.2 edge: ledger kinds `sale` and `sale-return`.
import { describe, expect, it } from "vitest";
import {
  MOVEMENT_KINDS,
  MovementSchema,
  onHand,
  reverse,
  saleOut,
  saleReturnIn,
  sellable,
  validateMovementBatch,
  type Movement,
  type NewMovement,
} from "./ledger";

const AT = "2026-12-11T10:00:00.000Z";
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-sale-${++n}`, createdAt: AT, updatedAt: AT });
const open = (over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId: "s1", locationId: "l1", state: "ready", ownerId: "co-in", qty: 10, kind: "opening", by: "sys", ...over });
const common = { skuId: "s1", locationId: "l1", ownerId: "co-in", at: AT, by: "t", refId: "r1" };

describe("edge: sale kinds are registered", () => {
  it("MOVEMENT_KINDS lists sale and sale-return and the schema accepts them", () => {
    expect(MOVEMENT_KINDS).toContain("sale");
    expect(MOVEMENT_KINDS).toContain("sale-return");
    expect(MovementSchema.safeParse(stamp(saleOut({ ...common, qty: 1 }))).success).toBe(true);
    expect(MovementSchema.safeParse(stamp(saleReturnIn({ ...common, qty: 1 }))).success).toBe(true);
  });

  it("an unknown kind like 'sales' is still refused by the schema", () => {
    expect(MovementSchema.safeParse({ ...stamp(saleOut({ ...common, qty: 1 })), kind: "sales" }).success).toBe(false);
  });
});

describe("edge: saleOut / saleReturnIn quantities", () => {
  it("qty 1 is the smallest accepted sale (boundary above zero)", () => {
    expect(saleOut({ ...common, qty: 1 })).toMatchObject({ kind: "sale", state: "ready", qty: -1 });
    expect(saleReturnIn({ ...common, qty: 1 })).toMatchObject({ kind: "sale-return", state: "awaiting-inspection", qty: 1 });
  });

  it.each([0, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY])("saleOut refuses qty %s", (qty) => {
    expect(() => saleOut({ ...common, qty })).toThrow();
  });

  it.each([0, -1, -3, Number.NaN, Number.NEGATIVE_INFINITY])("saleReturnIn refuses qty %s", (qty) => {
    expect(() => saleReturnIn({ ...common, qty })).toThrow();
  });

  it("saleOut refuses 1.5 pieces (whole pieces only)", () => {
    expect(() => saleOut({ ...common, qty: 1.5 })).toThrow();
  });

  it("saleReturnIn refuses 1.5 pieces (whole pieces only)", () => {
    expect(() => saleReturnIn({ ...common, qty: 1.5 })).toThrow();
  });

  it("saleReturnIn always lands in awaiting-inspection, even if a state is smuggled in", () => {
    const m = saleReturnIn({ ...common, qty: 2, state: "ready" } as never);
    expect(m.state).toBe("awaiting-inspection");
  });

  it("carries bin, lot, refType and refId through", () => {
    const m = saleOut({ ...common, qty: 1, binId: "B1", lotId: "lot-1", refType: "sales-order", refId: "o1", state: "reserved" });
    expect(m).toMatchObject({ binId: "B1", lotId: "lot-1", refType: "sales-order", refId: "o1", state: "reserved", qty: -1 });
  });
});

describe("edge: the guard and sales", () => {
  it("a sale from reserved below zero is refused", () => {
    const existing = [open({ qty: 1, state: "reserved" })];
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 2, state: "reserved" })])).toHaveLength(1);
  });

  it("a sale from reserved when nothing is reserved is refused even with plenty ready", () => {
    const existing = [open({ qty: 50 })];
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 1, state: "reserved" })])).toHaveLength(1);
  });

  it("a sale of exactly the reserved balance is fine and leaves 0", () => {
    const existing = [open({ qty: 3, state: "reserved" })];
    const batch = [saleOut({ ...common, qty: 3, state: "reserved" })];
    expect(validateMovementBatch(existing, batch)).toEqual([]);
    expect(onHand([...existing, ...batch.map(stamp)], { state: "reserved" })).toBe(0);
  });

  it("two sales in one batch are summed against the balance", () => {
    const existing = [open({ qty: 3 })];
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 2 }), saleOut({ ...common, qty: 2 })])).toHaveLength(1);
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 2 }), saleOut({ ...common, qty: 1 })])).toEqual([]);
  });

  it("a sale from another bin or owner does not borrow this bin's stock", () => {
    const existing = [open({ qty: 5, binId: "B1" })];
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 1, binId: "B2" })])).toHaveLength(1);
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 1, binId: "B1", ownerId: "co-sg" })])).toHaveLength(1);
  });

  it("a sale-return into an empty place is fine and is not sellable until inspected", () => {
    const batch = [saleReturnIn({ ...common, qty: 2 })];
    expect(validateMovementBatch([], batch)).toEqual([]);
    expect(sellable(batch.map(stamp), "s1", "l1", { channel: "store" })).toBe(0);
  });

  it("a sale can be reversed once; the reversal puts the pieces back", () => {
    const existing = [open({ qty: 2 })];
    const sale = stamp(saleOut({ ...common, qty: 2 }));
    const back = reverse(sale, "t", "wrong till key", AT);
    expect(back).toMatchObject({ kind: "reversal", state: "ready", qty: 2, refId: sale.id });
    expect(validateMovementBatch([...existing, sale], [back])).toEqual([]);
    expect(validateMovementBatch([...existing, sale, stamp(back)], [back])).not.toEqual([]);
  });

  it("does not mutate its inputs", () => {
    const existing = Object.freeze([Object.freeze(open({ qty: 1 }))]);
    const batch = Object.freeze([Object.freeze(saleOut({ ...common, qty: 2 }))]);
    expect(() => validateMovementBatch(existing, batch)).not.toThrow();
    expect(existing[0].qty).toBe(1);
  });
});
