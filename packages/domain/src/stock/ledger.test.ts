import { describe, expect, it } from "vitest";
import {
  MovementSchema,
  balances,
  binMove,
  onHand,
  ownerChange,
  reverse,
  saleOut,
  saleReturnIn,
  sellable,
  stateChange,
  stockFlag,
  transferIn,
  transferOut,
  validateMovementBatch,
  type Movement,
  type NewMovement,
} from "./ledger";

const AT = "2026-12-01T10:00:00.000Z";
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT });
const open = (over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId: "s1", locationId: "l1", state: "ready", ownerId: "co-in", qty: 10, kind: "opening", by: "sys", ...over });
const common = { skuId: "s1", locationId: "l1", ownerId: "co-in", at: AT, by: "sys", refId: "ref-1" };
const total = (ms: readonly Movement[]) => onHand(ms);

describe("MovementSchema", () => {
  it("accepts a valid movement and rejects zero, bad state and bad date", () => {
    expect(MovementSchema.safeParse(open()).success).toBe(true);
    expect(MovementSchema.safeParse(open({ qty: 0 })).success).toBe(false);
    expect(MovementSchema.safeParse({ ...open(), state: "lost" }).success).toBe(false);
    expect(MovementSchema.safeParse({ ...open(), at: "yesterday" }).success).toBe(false);
  });
});

describe("balances", () => {
  it("groups by sku, location, bin, state and owner and drops zero rows", () => {
    const ms = [
      open({ qty: 10 }),
      open({ qty: -4, kind: "adjustment" }),
      open({ locationId: "l2", qty: 5 }),
      open({ state: "held", qty: 3 }),
      open({ ownerId: "co-sg", qty: 2 }),
      open({ binId: "A-01", qty: 7 }),
      open({ skuId: "s2", qty: 1 }),
      open({ skuId: "s2", qty: -1, kind: "adjustment" }),
    ];
    const rows = balances(ms);
    expect(rows).toHaveLength(5);
    expect(rows.find((r) => r.locationId === "l1" && r.state === "ready" && !r.binId && r.ownerId === "co-in")?.qty).toBe(6);
    expect(rows.find((r) => r.binId === "A-01")?.qty).toBe(7);
    expect(rows.some((r) => r.skuId === "s2")).toBe(false);
    expect(balances(ms, { locationId: "l2" })).toEqual([
      { skuId: "s1", locationId: "l2", state: "ready", ownerId: "co-in", qty: 5, negative: false },
    ]);
  });
  it("flags a negative row instead of hiding it", () => {
    const rows = balances([open({ qty: -3, kind: "adjustment" })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ qty: -3, negative: true });
  });
  it("onHand sums with a filter", () => {
    const ms = [open({ qty: 10 }), open({ state: "held", qty: 3 })];
    expect(onHand(ms)).toBe(13);
    expect(onHand(ms, { state: "held" })).toBe(3);
    expect(onHand(ms, { skuId: "nope" })).toBe(0);
  });
});

describe("sellable and flags", () => {
  const ms = [open({ qty: 10 }), ...stateChange({ ...common, from: "ready", to: "reserved", qty: 3 }).map(stamp)];
  it("is ready after reservations; online also keeps a buffer of 2", () => {
    expect(sellable(ms, "s1", "l1", { channel: "store" })).toBe(7);
    expect(sellable(ms, "s1", "l1", { channel: "online" })).toBe(5);
  });
  it("never goes below zero", () => {
    expect(sellable([open({ qty: 2 })], "s1", "l1", { channel: "online" })).toBe(0);
    expect(sellable([open({ qty: 1 })], "s1", "l1", { channel: "online" })).toBe(0);
    expect(sellable([open({ qty: 3 })], "s1", "l1", { channel: "online" })).toBe(1);
    expect(sellable([], "s1", "l1", { channel: "store" })).toBe(0);
    expect(sellable([open({ qty: -5, kind: "adjustment" })], "s1", "l1", { channel: "store" })).toBe(0);
  });
  it("stockFlag at the boundaries", () => {
    expect(stockFlag(0, 5)).toBe("out");
    expect(stockFlag(0, 0)).toBe("out");
    expect(stockFlag(5, 5)).toBe("low");
    expect(stockFlag(6, 5)).toBe("ok");
    expect(stockFlag(-1, 5)).toBe("out");
  });
});

describe("paired movements", () => {
  it("stateChange keeps the total, shares refId and at", () => {
    const [a, b] = stateChange({ ...common, from: "awaiting-inspection", to: "ready", qty: 4 });
    expect([a.qty, b.qty, a.state, b.state]).toEqual([-4, 4, "awaiting-inspection", "ready"]);
    expect(a.refId).toBe(b.refId);
    expect(a.at).toBe(b.at);
    expect(a.kind).toBe("state-change");
    expect(total([stamp(a), stamp(b)])).toBe(0);
  });
  it("ownerChange moves ownership only, place and state unchanged", () => {
    const [a, b] = ownerChange({ skuId: "s1", locationId: "l1", binId: "A-01", state: "ready", fromOwner: "co-sg", toOwner: "co-in", qty: 6, at: AT, by: "sys", refId: "cust-1" });
    expect([a.ownerId, b.ownerId, a.qty, b.qty]).toEqual(["co-sg", "co-in", -6, 6]);
    expect([a.locationId, a.binId, a.state]).toEqual([b.locationId, b.binId, b.state]);
    expect(a.kind).toBe("owner-change");
    const ms = [open({ ownerId: "co-sg", qty: 6, binId: "A-01" }), stamp(a), stamp(b)];
    expect(total(ms)).toBe(6);
    expect(onHand(ms, { ownerId: "co-in" })).toBe(6);
    expect(onHand(ms, { ownerId: "co-sg" })).toBe(0);
  });
  it("transfer out then in leaves the quantity on-the-way at the destination", () => {
    const out = transferOut({ ...common, qty: 4 });
    const inn = transferIn({ ...common, locationId: "l2", qty: 4 });
    expect([out.qty, out.state, out.kind]).toEqual([-4, "ready", "transfer-out"]);
    expect([inn.qty, inn.state, inn.kind]).toEqual([4, "on-the-way", "transfer-in"]);
    const ms = [open(), stamp(out), stamp(inn)];
    expect(onHand(ms, { locationId: "l1", state: "ready" })).toBe(6);
    expect(onHand(ms, { locationId: "l2", state: "on-the-way" })).toBe(4);
    expect(total(ms)).toBe(10);
  });
});

describe("reverse", () => {
  it("is the opposite movement, kind reversal, refId the original id", () => {
    const orig = open({ qty: 5, kind: "receipt", refType: "receipt" });
    const r = reverse(orig, "ops", "wrong sku", AT);
    expect(r).toMatchObject({ qty: -5, kind: "reversal", refId: orig.id, reason: "wrong sku", by: "ops", skuId: "s1", state: "ready", refType: "receipt" });
    expect(total([orig, stamp(r)])).toBe(0);
  });
  it("reversing a reversal restores the quantity", () => {
    const orig = open();
    const r1 = stamp(reverse(orig, "ops", "x", AT));
    const r2 = stamp(reverse(r1, "ops", "undo", AT));
    expect(total([orig, r1, r2])).toBe(10);
  });
});

describe("validateMovementBatch", () => {
  const existing = [open({ qty: 5 })];
  it("accepts a batch that stays at or above zero", () => {
    expect(validateMovementBatch(existing, [transferOut({ ...common, qty: 5 })])).toEqual([]);
  });
  it("refuses a negative balance with a sentence", () => {
    const out = validateMovementBatch(existing, [transferOut({ ...common, qty: 6 })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/Not enough stock: s1 at l1.*ready.*-1/);
  });
  it("counts the whole batch together, in either order", () => {
    const batch = [transferOut({ ...common, qty: 4 }), transferOut({ ...common, qty: 4 })];
    expect(validateMovementBatch(existing, batch)).toHaveLength(1);
    const ok = [transferIn({ ...common, qty: 4 }), ...stateChange({ ...common, from: "on-the-way", to: "ready", qty: 4 })];
    expect(validateMovementBatch(existing, ok)).toEqual([]);
  });
  it("refuses a state change that takes more than is in that state", () => {
    expect(validateMovementBatch(existing, stateChange({ ...common, from: "held", to: "ready", qty: 1 }))).toHaveLength(1);
  });
  it("lets opening and count-correction go below zero", () => {
    const neg = (kind: NewMovement["kind"]): NewMovement => ({ ...open(), qty: -9, kind } as NewMovement);
    expect(validateMovementBatch(existing, [neg("count-correction")])).toEqual([]);
    expect(validateMovementBatch(existing, [neg("opening")])).toEqual([]);
    expect(validateMovementBatch(existing, [neg("adjustment")])).toHaveLength(1);
  });
  it("ignores balances the batch does not touch", () => {
    const bad = [open({ qty: 2 }), open({ skuId: "s9", qty: -2, kind: "count-correction" })];
    expect(validateMovementBatch(bad, [transferOut({ ...common, qty: 1 })])).toEqual([]);
  });
});

describe("round-1 rules", () => {
  it("helpers refuse a quantity that is not above zero", () => {
    for (const qty of [0, -1, Number.NaN, Infinity]) {
      expect(() => stateChange({ ...common, from: "ready", to: "held", qty })).toThrow();
      expect(() => transferOut({ ...common, qty })).toThrow();
      expect(() => transferIn({ ...common, qty })).toThrow();
    }
  });
  it("refuses a change to the same state or owner", () => {
    expect(() => stateChange({ ...common, from: "ready", to: "ready", qty: 1 })).toThrow("Nothing to change.");
    expect(() => ownerChange({ skuId: "s1", locationId: "l1", state: "ready", fromOwner: "a", toOwner: "a", qty: 1, at: AT, by: "x", refId: "r" })).toThrow("Nothing to change.");
  });
  it("refuses a second reversal of the same movement, in existing data or in the batch", () => {
    const orig = open({ qty: 5 });
    const r1 = stamp(reverse(orig, "ops", "x", AT));
    const again = reverse(orig, "ops", "y", AT);
    expect(validateMovementBatch([orig, r1, open({ qty: 5 })], [again])[0]).toMatch(/already reversed/);
    const plenty = [orig, open({ qty: 20 })];
    expect(validateMovementBatch(plenty, [again, again])).toHaveLength(1);
    expect(validateMovementBatch(plenty, [again])).toEqual([]);
  });
  it("sellable can be limited to one owner", () => {
    const ms = [open({ qty: 6 }), open({ ownerId: "co-sg", qty: 4 })];
    expect(sellable(ms, "s1", "l1", { channel: "store" })).toBe(10);
    expect(sellable(ms, "s1", "l1", { channel: "store", ownerId: "co-sg" })).toBe(4);
  });
  it("rounds floating-point residue and limits the schema to 3 decimals", () => {
    expect(balances([open({ qty: 0.1 }), open({ qty: 0.2 }), open({ qty: -0.3 })])).toEqual([]);
    expect(onHand([open({ qty: 0.1 }), open({ qty: 0.2 })])).toBe(0.3);
    expect(MovementSchema.safeParse(open({ qty: 0.0001 })).success).toBe(false);
    expect(MovementSchema.safeParse(open({ qty: 1.125 })).success).toBe(true);
  });
});

describe("bin moves and lots", () => {
  const bm = { skuId: "s1", locationId: "l1", fromBin: "A-01", toBin: "B-02", state: "ready" as const, ownerId: "co-in", qty: 4, at: AT, by: "x", refId: "r" };
  it("binMove pairs -from/+to in one location, state and owner, and keeps the total", () => {
    const [a, b] = binMove(bm);
    expect([a.binId, b.binId, a.qty, b.qty, a.kind]).toEqual(["A-01", "B-02", -4, 4, "bin-move"]);
    expect([a.locationId, a.state, a.ownerId]).toEqual([b.locationId, b.state, b.ownerId]);
    const ms = [open({ binId: "A-01", qty: 10 }), stamp(a), stamp(b)];
    expect(onHand(ms)).toBe(10);
    expect(balances(ms).map((r) => [r.binId, r.qty]).sort()).toEqual([["A-01", 6], ["B-02", 4]]);
  });
  it("binMove throws on bad qty or the same bin", () => {
    expect(() => binMove({ ...bm, qty: 0 })).toThrow();
    expect(() => binMove({ ...bm, qty: -1 })).toThrow();
    expect(() => binMove({ ...bm, toBin: "A-01" })).toThrow("Nothing to change.");
  });
  it("a bin move is refused when the source bin lacks the pieces", () => {
    expect(validateMovementBatch([open({ binId: "A-01", qty: 3 })], binMove(bm))).toHaveLength(1);
    expect(validateMovementBatch([open({ binId: "A-01", qty: 4 })], binMove(bm))).toEqual([]);
  });
  it("lotId is optional and nullable, groups balances, filters, and is copied to paired legs", () => {
    expect(MovementSchema.safeParse(open({ lotId: "lot-1" })).success).toBe(true);
    expect(MovementSchema.safeParse(open({ lotId: null })).success).toBe(true);
    const ms = [open({ qty: 5 }), open({ lotId: "lot-1", qty: 3 }), open({ lotId: "lot-2", qty: 2 }), open({ lotId: null, qty: 1 })];
    const rows = balances(ms);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => !r.lotId)?.qty).toBe(6);
    expect(balances(ms, { lotId: "lot-1" })).toMatchObject([{ lotId: "lot-1", qty: 3 }]);
    expect(onHand(ms, { lotId: "lot-2" })).toBe(2);
    const [a, b] = stateChange({ ...common, lotId: "lot-1", from: "ready", to: "held", qty: 1 });
    expect([a.lotId, b.lotId]).toEqual(["lot-1", "lot-1"]);
    expect(binMove({ ...bm, lotId: "lot-1" }).map((m) => m.lotId)).toEqual(["lot-1", "lot-1"]);
    expect(reverse(open({ lotId: "lot-1" }), "x", "y", AT).lotId).toBe("lot-1");
    expect(validateMovementBatch([open({ lotId: "lot-1", qty: 1 })], [transferOut({ ...common, qty: 1 })])).toHaveLength(1);
  });
});

describe("sale kinds", () => {
  it("saleOut leaves ready or reserved; saleReturnIn waits for inspection", () => {
    expect(saleOut({ ...common, qty: 2 })).toMatchObject({ kind: "sale", state: "ready", qty: -2 });
    expect(saleOut({ ...common, qty: 2, state: "reserved" })).toMatchObject({ state: "reserved", qty: -2 });
    expect(saleReturnIn({ ...common, qty: 1 })).toMatchObject({ kind: "sale-return", state: "awaiting-inspection", qty: 1 });
  });

  it("refuse zero and negative quantities", () => {
    expect(() => saleOut({ ...common, qty: 0 })).toThrow();
    expect(() => saleReturnIn({ ...common, qty: -1 })).toThrow();
    expect(() => saleOut({ ...common, qty: 1.5 })).toThrow();
    expect(() => saleReturnIn({ ...common, qty: 0.5 })).toThrow();
  });

  it("the guard refuses a sale below zero", () => {
    const existing = [open({ qty: 1 })];
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 2 })])).toHaveLength(1);
    expect(validateMovementBatch(existing, [saleOut({ ...common, qty: 1 })])).toEqual([]);
  });
});
