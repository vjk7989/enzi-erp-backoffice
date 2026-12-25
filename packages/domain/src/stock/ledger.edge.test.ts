import { describe, expect, it } from "vitest";
import { policy } from "../policy";
import {
  balances,
  onHand,
  ownerChange,
  reverse,
  sellable,
  stateChange,
  stockFlag,
  transferIn,
  transferOut,
  validateMovementBatch,
  type Movement,
  type NewMovement,
  type StockState,
} from "./ledger";

const AT = "2026-12-01T10:00:00.000Z";
const AT2 = "2026-12-02T10:00:00.000Z";
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-e${++n}`, createdAt: AT, updatedAt: AT });
const mv = (over: Partial<NewMovement> = {}): NewMovement => ({
  at: AT, skuId: "sku-a", locationId: "loc-w", state: "ready", ownerId: "co-in", qty: 1, kind: "receipt", by: "t", ...over,
});
const common = { skuId: "sku-a", locationId: "loc-w", ownerId: "co-in", at: AT, by: "t", refId: "ref-1" };
const total = (ms: readonly { qty: number }[]) => ms.reduce((s, m) => s + m.qty, 0);

describe("balances / onHand edges", () => {
  it("empty input gives no rows and zero on hand", () => {
    expect(balances([])).toEqual([]);
    expect(onHand([])).toBe(0);
    expect(balances([], { skuId: "x" })).toEqual([]);
  });

  it("drops a key whose movements cancel to zero, keeps the others", () => {
    const rows = balances([mv({ qty: 5 }), mv({ qty: -5 }), mv({ skuId: "sku-b", qty: 1 })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].skuId).toBe("sku-b");
  });

  it("groups separately by every key", () => {
    const base = mv({ qty: 1 });
    const rows = balances([
      base,
      { ...base, skuId: "sku-b" },
      { ...base, locationId: "loc-x" },
      { ...base, binId: "A-01" },
      { ...base, state: "held" },
      { ...base, ownerId: "co-sg" },
      base,
    ]);
    expect(rows).toHaveLength(6);
    expect(rows.find((r) => r.skuId === "sku-a" && r.locationId === "loc-w" && r.state === "ready" && r.ownerId === "co-in" && r.binId === undefined)?.qty).toBe(2);
  });

  it("bin vs no bin are different rows, and a no-bin row has no binId property", () => {
    const rows = balances([mv({ qty: 3 }), mv({ binId: "A-01", qty: 4 })]);
    expect(rows).toHaveLength(2);
    const noBin = rows.find((r) => r.qty === 3)!;
    expect("binId" in noBin).toBe(false);
    expect(rows.find((r) => r.qty === 4)?.binId).toBe("A-01");
  });

  it("sums fractional quantities (0.1 + 0.2) to about 0.3", () => {
    const rows = balances([mv({ qty: 0.1 }), mv({ qty: 0.2 })]);
    expect(rows[0].qty).toBeCloseTo(0.3, 10);
    expect(onHand([mv({ qty: 0.1 }), mv({ qty: 0.2 })])).toBeCloseTo(0.3, 10);
  });

  it("drops a row whose fractional movements cancel (0.1 + 0.2 - 0.3)", () => {
    // Floating-point residue (5.5e-17) must not survive as a phantom row.
    expect(balances([mv({ qty: 0.1 }), mv({ qty: 0.2 }), mv({ qty: -0.3 })])).toEqual([]);
  });

  it("filters on each key alone and combined", () => {
    const data = [
      mv({ qty: 1 }),
      mv({ skuId: "sku-b", qty: 2 }),
      mv({ locationId: "loc-x", qty: 4 }),
      mv({ binId: "A-01", qty: 8 }),
      mv({ state: "held", qty: 16 }),
      mv({ ownerId: "co-sg", qty: 32 }),
    ];
    expect(onHand(data, { skuId: "sku-b" })).toBe(2);
    expect(onHand(data, { locationId: "loc-x" })).toBe(4);
    expect(onHand(data, { binId: "A-01" })).toBe(8);
    expect(onHand(data, { state: "held" })).toBe(16);
    expect(onHand(data, { ownerId: "co-sg" })).toBe(32);
    expect(onHand(data, { skuId: "sku-a", locationId: "loc-w", state: "ready", ownerId: "co-in" })).toBe(1 + 8);
    expect(onHand(data, { skuId: "sku-b", state: "held" })).toBe(0);
    expect(balances(data, { state: "held", ownerId: "co-in" }).map((r) => r.qty)).toEqual([16]);
    expect(balances(data, { skuId: "nope" })).toEqual([]);
  });

  it("onHand and balances agree on the same filter", () => {
    const data = [mv({ qty: 3 }), mv({ binId: "B", qty: -1 }), mv({ state: "held", qty: 2 })];
    expect(onHand(data, { state: "ready" })).toBe(total(balances(data, { state: "ready" })));
  });

  it("flags negative balances instead of hiding them", () => {
    const rows = balances([mv({ qty: 2 }), mv({ qty: -5 }), mv({ skuId: "sku-b", qty: 1 })]);
    expect(rows.find((r) => r.skuId === "sku-a")).toMatchObject({ qty: -3, negative: true });
    expect(rows.find((r) => r.skuId === "sku-b")).toMatchObject({ qty: 1, negative: false });
    expect(onHand([mv({ qty: -4 })])).toBe(-4);
  });

  it("does not mutate the input movements", () => {
    const data = [mv({ qty: 2 }), mv({ qty: 3 })];
    const copy = structuredClone(data);
    balances(data);
    expect(data).toEqual(copy);
  });
});

describe("sellable edges", () => {
  const ready = (qty: number, over: Partial<NewMovement> = {}) => mv({ qty, ...over });
  const sell = (data: NewMovement[], channel: "store" | "online") => sellable(data, "sku-a", "loc-w", { channel });

  it("the online buffer is 2", () => expect(policy("selling.onlineBuffer")).toBe(2));

  it("store sells every ready piece; online keeps 2 back", () => {
    expect(sell([ready(10)], "store")).toBe(10);
    expect(sell([ready(10)], "online")).toBe(8);
  });

  it.each([
    [0, 0, 0],
    [1, 1, 0],
    [2, 2, 0],
    [3, 3, 1],
  ])("ready %i -> store %i, online %i (boundary at exactly 2)", (qty, store, online) => {
    const data = qty === 0 ? [] : [ready(qty)];
    expect(sell(data, "store")).toBe(store);
    expect(sell(data, "online")).toBe(online);
  });

  it("never goes below 0 when ready is negative", () => {
    expect(sell([ready(-5)], "store")).toBe(0);
    expect(sell([ready(-5)], "online")).toBe(0);
  });

  it("excludes reserved pieces; a reservation is counted once", () => {
    const data = [ready(10), ...stateChange({ ...common, from: "ready", to: "reserved", qty: 4 }).map((m) => ({ ...m, kind: "sale-reservation" as const }))];
    expect(sell(data, "store")).toBe(6);
    expect(sell(data, "online")).toBe(4);
  });

  it.each(["held", "rejected", "awaiting-inspection", "on-the-way", "reserved", "rework"] as StockState[])(
    "%s is never sellable",
    (state) => {
      expect(sell([ready(50, { state })], "store")).toBe(0);
      expect(sell([ready(50, { state })], "online")).toBe(0);
    },
  );

  it("excludes other locations and other SKUs", () => {
    const data = [ready(5), ready(100, { locationId: "loc-x" }), ready(100, { skuId: "sku-b" })];
    expect(sell(data, "store")).toBe(5);
  });

  it("sums ready across bins at the location", () => {
    expect(sell([ready(3, { binId: "A" }), ready(4, { binId: "B" }), ready(1)], "store")).toBe(8);
  });

  it("without ownerId, ready stock of every owner at the location counts", () => {
    expect(sell([ready(5), ready(7, { ownerId: "co-sg" })], "store")).toBe(12);
  });

  it("with ownerId, only that owner's ready stock counts (store and online)", () => {
    const data = [ready(5), ready(7, { ownerId: "co-sg" })];
    expect(sellable(data, "sku-a", "loc-w", { channel: "store", ownerId: "co-in" })).toBe(5);
    expect(sellable(data, "sku-a", "loc-w", { channel: "online", ownerId: "co-in" })).toBe(3);
    expect(sellable(data, "sku-a", "loc-w", { channel: "store", ownerId: "co-sg" })).toBe(7);
    expect(sellable(data, "sku-a", "loc-w", { channel: "store", ownerId: "co-none" })).toBe(0);
  });
});

describe("stockFlag edges", () => {
  it.each([
    [-1, 5, "out"],
    [0, 5, "out"],
    [5, 5, "low"],
    [6, 5, "ok"],
    [4, 5, "low"],
    [1, 0, "ok"],
    [0, 0, "out"],
    [1, -3, "ok"],
    [0, -3, "out"],
    [-4, -3, "out"],
  ] as const)("qty %d with min %d is %s", (qty, min, flag) => {
    expect(stockFlag(qty, min)).toBe(flag);
  });
});

describe("stateChange / ownerChange edges", () => {
  it("stateChange keeps the total constant and moves the pieces between states", () => {
    const legs = stateChange({ ...common, from: "awaiting-inspection", to: "ready", qty: 7 });
    expect(total(legs)).toBe(0);
    const data = [mv({ state: "awaiting-inspection", qty: 10 }), ...legs];
    expect(onHand(data)).toBe(10);
    expect(onHand(data, { state: "awaiting-inspection" })).toBe(3);
    expect(onHand(data, { state: "ready" })).toBe(7);
  });

  it("stateChange legs share refId, at, kind, place and owner", () => {
    const [a, b] = stateChange({ ...common, binId: "A-01", from: "ready", to: "held", qty: 2, at: AT2, refId: "qc-9" });
    for (const leg of [a, b]) {
      expect(leg).toMatchObject({ refId: "qc-9", at: AT2, kind: "state-change", skuId: "sku-a", locationId: "loc-w", binId: "A-01", ownerId: "co-in" });
    }
    expect([a.state, a.qty, b.state, b.qty]).toEqual(["ready", -2, "held", 2]);
  });

  it("ownerChange keeps the total constant and the place and state the same", () => {
    const legs = ownerChange({ ...common, state: "on-the-way", fromOwner: "co-sg", toOwner: "co-in", qty: 9, refId: "customs-1" });
    expect(total(legs)).toBe(0);
    const [a, b] = legs;
    expect([a.ownerId, a.qty, b.ownerId, b.qty]).toEqual(["co-sg", -9, "co-in", 9]);
    for (const leg of legs) expect(leg).toMatchObject({ refId: "customs-1", at: AT, kind: "owner-change", state: "on-the-way", locationId: "loc-w", skuId: "sku-a" });
    const data = [mv({ state: "on-the-way", ownerId: "co-sg", qty: 9 }), ...legs];
    expect(onHand(data)).toBe(9);
    expect(balances(data)).toEqual([expect.objectContaining({ ownerId: "co-in", qty: 9 })]);
  });

  it("ownerChange does not leak ownerId from input fields other than the two owners", () => {
    const legs = ownerChange({ ...common, state: "ready", fromOwner: "co-sg", toOwner: "co-in", qty: 1 } as never);
    expect(legs.map((l) => l.ownerId)).toEqual(["co-sg", "co-in"]);
  });

  // ADR-032 addendum 2: the helpers refuse qty <= 0 / NaN, same-state and same-owner changes.
  it.each([0, -3, Number.NaN])("stateChange with qty %s throws", (qty) => {
    expect(() => stateChange({ ...common, from: "ready", to: "held", qty })).toThrow();
  });

  it.each([0, -3, Number.NaN])("ownerChange with qty %s throws", (qty) => {
    expect(() => ownerChange({ ...common, state: "ready", fromOwner: "co-sg", toOwner: "co-in", qty })).toThrow();
  });

  it("negative qty in a state change cannot silently invert the direction", () => {
    // ready 5, reserved 5; a "ready -> reserved" of -3 would become reserved -> ready if it were built.
    expect(() => stateChange({ ...common, from: "ready", to: "reserved", qty: -3 })).toThrow();
  });

  it("stateChange from === to throws 'Nothing to change.'", () => {
    expect(() => stateChange({ ...common, from: "ready", to: "ready", qty: 3 })).toThrow("Nothing to change.");
  });

  it("ownerChange fromOwner === toOwner throws 'Nothing to change.'", () => {
    expect(() => ownerChange({ ...common, state: "ready", fromOwner: "co-in", toOwner: "co-in", qty: 3 })).toThrow("Nothing to change.");
  });
});

describe("transferOut / transferIn edges", () => {
  it("out is negative and ready by default; in is positive and on-the-way", () => {
    const out = transferOut({ ...common, qty: 4 });
    const inn = transferIn({ ...common, locationId: "loc-store", qty: 4 });
    expect([out.qty, out.state, out.kind, out.locationId]).toEqual([-4, "ready", "transfer-out", "loc-w"]);
    expect([inn.qty, inn.state, inn.kind, inn.locationId]).toEqual([4, "on-the-way", "transfer-in", "loc-store"]);
  });

  it("out honours an explicit source state", () => {
    expect(transferOut({ ...common, qty: 2, state: "held" }).state).toBe("held");
  });

  it("transferIn ignores any state passed in: the destination always starts on-the-way", () => {
    expect(transferIn({ ...common, qty: 1, state: "ready" } as never).state).toBe("on-the-way");
  });

  it("round trip: out, in, receive — total constant, pieces end ready at the destination", () => {
    const data: NewMovement[] = [mv({ qty: 10 })];
    data.push(transferOut({ ...common, qty: 6 }));
    data.push(transferIn({ ...common, locationId: "loc-store", qty: 6 }));
    expect(onHand(data)).toBe(10);
    expect(onHand(data, { locationId: "loc-store", state: "on-the-way" })).toBe(6);
    expect(sellable(data, "sku-a", "loc-store", { channel: "store" })).toBe(0);
    data.push(...stateChange({ ...common, locationId: "loc-store", from: "on-the-way", to: "ready", qty: 6 }));
    expect(onHand(data)).toBe(10);
    expect(onHand(data, { locationId: "loc-w" })).toBe(4);
    expect(sellable(data, "sku-a", "loc-store", { channel: "store" })).toBe(6);
    expect(balances(data).every((r) => !r.negative)).toBe(true);
    // and back again
    data.push(transferOut({ ...common, locationId: "loc-store", qty: 6 }), transferIn({ ...common, qty: 6 }));
    data.push(...stateChange({ ...common, from: "on-the-way", to: "ready", qty: 6 }));
    expect(onHand(data, { locationId: "loc-w", state: "ready" })).toBe(10);
    expect(balances(data)).toEqual([expect.objectContaining({ locationId: "loc-w", state: "ready", qty: 10 })]);
  });

  it.each([0, -4, Number.NaN])("transferOut with qty %s throws", (qty) => {
    expect(() => transferOut({ ...common, qty })).toThrow();
  });

  it.each([0, -4, Number.NaN])("transferIn with qty %s throws", (qty) => {
    expect(() => transferIn({ ...common, qty })).toThrow();
  });
});

describe("reverse edges", () => {
  it("gives the opposite qty, kind reversal, refId = original id, same place/state/owner", () => {
    const orig = stamp(mv({ qty: 5, binId: "A-01", kind: "receipt", refType: "receipt", refId: "rc-1" }));
    const r = reverse(orig, "auditor", "typo", AT2);
    expect(r).toMatchObject({
      qty: -5, kind: "reversal", refId: orig.id, refType: "receipt", reason: "typo", by: "auditor", at: AT2,
      skuId: orig.skuId, locationId: orig.locationId, binId: "A-01", state: orig.state, ownerId: orig.ownerId,
    });
    expect(onHand([orig, r])).toBe(0);
    expect(balances([orig, r])).toEqual([]);
  });

  it("reverses a negative movement into a positive one", () => {
    const orig = stamp(transferOut({ ...common, qty: 3 }));
    expect(reverse(orig, "t", "undo", AT2).qty).toBe(3);
  });

  it("reversing a reversal restores the original quantity and points at the reversal", () => {
    const orig = stamp(mv({ qty: 5 }));
    const r1 = stamp(reverse(orig, "t", "undo", AT2));
    const r2 = reverse(r1, "t", "redo", AT2);
    expect(r2.qty).toBe(5);
    expect(r2.kind).toBe("reversal");
    expect(r2.refId).toBe(r1.id);
    expect(onHand([orig, r1, r2])).toBe(5);
  });

  it("defaults `at` to now when not given", () => {
    const before = Date.now();
    const r = reverse(stamp(mv()), "t", "x");
    expect(Date.parse(r.at)).toBeGreaterThanOrEqual(before - 1);
  });

  it("reversing the same movement twice reports both 'already reversed' and 'not enough stock'", () => {
    const orig = stamp(mv({ qty: 5 }));
    const r1 = stamp(reverse(orig, "t", "undo", AT2));
    const p = validateMovementBatch([orig, r1], [reverse(orig, "t", "again", AT2)]);
    expect(p).toHaveLength(2);
    expect(p.some((x) => /already reversed/.test(x) && x.includes(orig.id))).toBe(true);
    expect(p.some((x) => /Not enough stock/.test(x))).toBe(true);
  });

  it("a second reversal is refused as 'already reversed' even when other stock covers it", () => {
    const other = stamp(mv({ qty: 20 }));
    const orig = stamp(mv({ qty: 5 }));
    const r1 = stamp(reverse(orig, "t", "undo", AT2));
    const p = validateMovementBatch([other, orig, r1], [reverse(orig, "t", "again", AT2)]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/already reversed/);
  });

  it("two reversals of the same movement in one batch are refused", () => {
    const orig = stamp(mv({ qty: 5 }));
    const other = stamp(mv({ qty: 20 }));
    const p = validateMovementBatch([other, orig], [reverse(orig, "t", "a", AT2), reverse(orig, "t", "b", AT2)]);
    expect(p.filter((x) => /already reversed/.test(x))).toHaveLength(1);
  });

  it("the first reversal of a movement is accepted", () => {
    const orig = stamp(mv({ qty: 5 }));
    expect(validateMovementBatch([orig], [reverse(orig, "t", "undo", AT2)])).toEqual([]);
  });
});

describe("validateMovementBatch edges", () => {
  it("an empty batch is fine, even over negative existing data", () => {
    expect(validateMovementBatch([], [])).toEqual([]);
    expect(validateMovementBatch([stamp(mv({ qty: -5 }))], [])).toEqual([]);
  });

  it("a batch that dips below zero mid-batch but ends at or above zero passes (end-of-batch rule)", () => {
    const existing = [stamp(mv({ qty: 2 }))];
    const batch = [transferOut({ ...common, qty: 5 }), mv({ qty: 3 })];
    expect(validateMovementBatch(existing, batch)).toEqual([]);
    expect(validateMovementBatch(existing, [transferOut({ ...common, qty: 5 }), mv({ qty: 2 })])).toHaveLength(1);
  });

  it("ending at exactly zero passes; one below fails", () => {
    const existing = [stamp(mv({ qty: 4 }))];
    expect(validateMovementBatch(existing, [transferOut({ ...common, qty: 4 })])).toEqual([]);
    const p = validateMovementBatch(existing, [transferOut({ ...common, qty: 5 })]);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatch(/Not enough stock: sku-a at loc-w is ready, owner co-in; this would leave -1\./);
  });

  it("opening and count-correction may go negative on their own", () => {
    expect(validateMovementBatch([], [mv({ kind: "opening", qty: -3 })])).toEqual([]);
    expect(validateMovementBatch([], [mv({ kind: "count-correction", qty: -3 })])).toEqual([]);
  });

  it("an exempt movement still counts toward a key that a non-exempt movement touches", () => {
    const existing = [stamp(mv({ qty: 5 }))];
    expect(validateMovementBatch(existing, [mv({ kind: "count-correction", qty: -5 }), transferOut({ ...common, qty: 1 })])).toHaveLength(1);
    expect(validateMovementBatch([], [mv({ kind: "opening", qty: 3 }), transferOut({ ...common, qty: 3 })])).toEqual([]);
  });

  it.each(["receipt", "transfer-out", "transfer-in", "state-change", "owner-change", "adjustment", "reversal", "sale-reservation"] as const)(
    "%s is not exempt",
    (kind) => {
      expect(validateMovementBatch([], [mv({ kind, qty: -1 })])).toHaveLength(1);
    },
  );

  it("existing negative balances on untouched keys do not block an unrelated batch", () => {
    expect(validateMovementBatch([stamp(mv({ skuId: "sku-bad", qty: -9 }))], [mv({ qty: 1 })])).toEqual([]);
  });

  it("checks bins separately: stock in a bin does not cover a no-bin withdrawal", () => {
    const existing = [stamp(mv({ binId: "A-01", qty: 10 }))];
    expect(validateMovementBatch(existing, [transferOut({ ...common, qty: 1 })])).toHaveLength(1);
    const p = validateMovementBatch([], [transferOut({ ...common, binId: "A-01", qty: 1 })]);
    expect(p[0]).toMatch(/\(bin A-01\)/);
  });

  it("checks owners separately: co-sg stock does not cover a co-in withdrawal", () => {
    expect(validateMovementBatch([stamp(mv({ ownerId: "co-sg", qty: 10 }))], [transferOut({ ...common, qty: 1 })])).toHaveLength(1);
  });

  it("a state change needs stock in the from state only", () => {
    const existing = [stamp(mv({ qty: 3 }))];
    expect(validateMovementBatch(existing, stateChange({ ...common, from: "ready", to: "reserved", qty: 3 }))).toEqual([]);
    expect(validateMovementBatch(existing, stateChange({ ...common, from: "ready", to: "reserved", qty: 4 }))).toHaveLength(1);
  });

  it("many SKUs at once: reports exactly the SKUs that go negative, one sentence each", () => {
    const skus = Array.from({ length: 50 }, (_, i) => `sku-${i}`);
    const existing = skus.map((s) => stamp(mv({ skuId: s, qty: 5 })));
    const batch = skus.flatMap((s, i) => [
      transferOut({ ...common, skuId: s, qty: 3 }),
      transferOut({ ...common, skuId: s, qty: i % 10 === 0 ? 3 : 2 }),
    ]);
    const p = validateMovementBatch(existing, batch);
    expect(p).toHaveLength(5);
    for (const s of ["sku-0", "sku-10", "sku-20", "sku-30", "sku-40"]) expect(p.some((x) => x.includes(`${s} at`))).toBe(true);
  });

  it("fractional quantities that end at exactly zero are not reported (0.3 - 0.1 - 0.2)", () => {
    const existing = [stamp(mv({ qty: 0.3 }))];
    expect(validateMovementBatch(existing, [transferOut({ ...common, qty: 0.1 }), transferOut({ ...common, qty: 0.2 })])).toEqual([]);
  });
});
