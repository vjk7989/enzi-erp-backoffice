// S3.1.2 edge: web order domain (reserve, cancel, change size, status, schema).
import { describe, expect, it } from "vitest";
import { binMove, onHand, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import {
  cancelLines,
  changeSize,
  ORDER_REF,
  ORDER_STATUSES,
  OrderSchema,
  orderStatus,
  reserve,
  reserveWaiting,
  WEB_LOCATION_ID,
  WEB_OWNER_ID,
  type Order,
  type OrderStep,
} from "./order";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, by: "Neha" };
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-e-${++n}`, createdAt: AT, updatedAt: AT });
const stock = (skuId: string, qty: number, over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys", ...over });
const line = (skuId: string, qty: number, over: Partial<Order["lines"][number]> = {}) => ({
  skuId, qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...over,
});
const order = (lines: Order["lines"], id = "o1") => ({ id, lines });
const apply = (ledger: readonly Movement[], ms: readonly NewMovement[]) => [...ledger, ...ms.map(stamp)];
const ok = (r: OrderStep) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};
const reservedAt = (ledger: readonly Movement[], skuId: string, binId?: string) =>
  onHand(ledger, { skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "reserved", ...(binId ? { binId } : {}) });
const readyAt = (ledger: readonly Movement[], skuId: string) =>
  onHand(ledger, { skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "ready" });
/** Reserves and applies, returning the new ledger and lines. */
const reserved = (lines: Order["lines"], base: Movement[], id = "o1") => {
  const r = ok(reserve(order(lines, id), base, ctx));
  return { ledger: apply(base, r.movements), lines: r.patch.lines, movements: r.movements };
};
const deepFreeze = <T>(x: T): T => {
  if (x && typeof x === "object") {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
};

describe("edge: reserve and the online buffer at Bhiwandi", () => {
  it.each([
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 1],
    [4, 2],
  ])("ready %i reserves %i of a 5-piece line", (ready, want) => {
    const base = ready ? [stock("s1", ready)] : [];
    const r = ok(reserve(order([line("s1", 5)]), base, ctx));
    expect(r.patch.lines[0].reservedQty).toBe(want);
    expect(onHand(r.movements, { state: "reserved" })).toBe(want);
    expect(orderStatus(r.patch)).toBe("waiting");
  });

  it("co-sg-only stock at Bhiwandi reserves nothing", () => {
    const r = ok(reserve(order([line("s1", 1)]), [stock("s1", 50, { ownerId: "co-sg" })], ctx));
    expect(r.movements).toEqual([]);
    expect(r.patch.lines[0].reservedQty).toBe(0);
  });

  it("co-sg stock does not fill the co-in buffer (co-in 2 + co-sg 50 reserves nothing)", () => {
    const r = ok(reserve(order([line("s1", 1)]), [stock("s1", 2), stock("s1", 50, { ownerId: "co-sg" })], ctx));
    expect(r.movements).toEqual([]);
  });

  it("stock at another place only reserves nothing", () => {
    const r = ok(reserve(order([line("s1", 1)]), [stock("s1", 50, { locationId: "loc-bandra" })], ctx));
    expect(r.movements).toEqual([]);
  });

  it("held, reserved, awaiting-inspection and rework stock are not counted", () => {
    const base = [
      stock("s1", 3),
      stock("s1", 10, { state: "held" }),
      stock("s1", 10, { state: "reserved" }),
      stock("s1", 10, { state: "awaiting-inspection" }),
      stock("s1", 10, { state: "rework" }),
    ];
    const r = ok(reserve(order([line("s1", 5)]), base, ctx));
    expect(r.patch.lines[0].reservedQty).toBe(1);
  });

  it("a line needing unbinned + two bins draws unbinned, then B1, then B2, and leaves the buffer in the last bin", () => {
    const base = [stock("s1", 2, { binId: "B2" }), stock("s1", 2), stock("s1", 2, { binId: "B1" }), stock("s1", 1, { binId: "B2" })];
    const r = ok(reserve(order([line("s1", 5)]), base, ctx));
    const from = r.movements.filter((m) => m.qty < 0).map((m) => [m.binId, -m.qty]);
    expect(from).toEqual([[undefined, 2], ["B1", 2], ["B2", 1]]);
    // The reserved halves land in the same bins they came from.
    const to = r.movements.filter((m) => m.qty > 0).map((m) => [m.binId, m.state, m.qty]);
    expect(to).toEqual([[undefined, "reserved", 2], ["B1", "reserved", 2], ["B2", "reserved", 1]]);
    expect(validateMovementBatch(base, r.movements)).toEqual([]);
  });

  it("every movement is a paired ready->reserved change at Bhiwandi, co-in, refType sales-order, refId = order id", () => {
    const r = ok(reserve(order([line("s1", 3), line("s2", 1)], "ord-77"), [stock("s1", 10, { binId: "B1" }), stock("s2", 10)], ctx));
    expect(r.movements).toHaveLength(4);
    for (const m of r.movements) {
      expect(m).toMatchObject({ kind: "state-change", locationId: "loc-bhiwandi", ownerId: "co-in", refType: ORDER_REF, refId: "ord-77", at: AT, by: "Neha" });
    }
    expect(onHand(r.movements, {})).toBe(0);
  });

  it("two lines of the same SKU split one pool of ready - 2 (ready 6 → 4 shared)", () => {
    const r = ok(reserve(order([line("s1", 3), line("s1", 3)]), [stock("s1", 6)], ctx));
    expect(r.patch.lines.map((l) => l.reservedQty)).toEqual([3, 1]);
    expect(onHand(r.movements, { state: "reserved" })).toBe(4);
    expect(validateMovementBatch([stock("s1", 6)], r.movements)).toEqual([]);
  });

  it("a second SKU's stock is not borrowed by the first", () => {
    const r = ok(reserve(order([line("s1", 2), line("s2", 2)]), [stock("s2", 10)], ctx));
    expect(r.patch.lines.map((l) => l.reservedQty)).toEqual([0, 2]);
  });

  it("reserving twice does not reserve again", () => {
    const base = [stock("s1", 10)];
    const first = reserved([line("s1", 3)], base);
    const again = ok(reserve(order(first.lines), first.ledger, ctx));
    expect(again.movements).toEqual([]);
    expect(again.patch.lines[0].reservedQty).toBe(3);
    expect(reservedAt(first.ledger, "s1")).toBe(3);
  });

  it("reserving twice on a partly waiting line only takes what is newly sellable, never more than the line", () => {
    const base = [stock("s1", 4)];
    const first = reserved([line("s1", 5)], base);
    expect(first.lines[0].reservedQty).toBe(2);
    const again = ok(reserve(order(first.lines), first.ledger, ctx));
    expect(again.movements).toEqual([]);
    const more = apply(first.ledger, [stock("s1", 100)]);
    const third = ok(reserveWaiting(order(first.lines), more, ctx));
    expect(third.patch.lines[0].reservedQty).toBe(5);
    expect(onHand(third.movements, { state: "reserved" })).toBe(3);
  });

  it("reserveWaiting is the same function as reserve", () => {
    expect(reserveWaiting).toBe(reserve);
  });

  it("reserveWaiting after a receipt into awaiting-inspection still waits; after release to ready it reserves", () => {
    const first = reserved([line("s1", 2)], []);
    expect(first.lines[0].reservedQty).toBe(0);
    const inbound = apply(first.ledger, [{ ...stock("s1", 10, { state: "awaiting-inspection", kind: "receipt" }) }]);
    expect(ok(reserveWaiting(order(first.lines), inbound, ctx)).movements).toEqual([]);
    const passed = apply(inbound, [
      { at: AT, skuId: "s1", locationId: "loc-bhiwandi", ownerId: "co-in", state: "awaiting-inspection", qty: -10, kind: "state-change", by: "qc" },
      { at: AT, skuId: "s1", locationId: "loc-bhiwandi", ownerId: "co-in", state: "ready", qty: 10, kind: "state-change", by: "qc" },
    ]);
    const r = ok(reserveWaiting(order(first.lines), passed, ctx));
    expect(r.patch.lines[0].reservedQty).toBe(2);
    expect(orderStatus(r.patch)).toBe("reserved");
  });

  it("a fully cancelled or fully shipped line is skipped", () => {
    const r = ok(
      reserve(order([line("s1", 2, { cancelledQty: 2 }), line("s1", 2, { shippedQty: 2 }), line("s1", 1)]), [stock("s1", 10)], ctx),
    );
    expect(r.patch.lines.map((l) => l.reservedQty)).toEqual([0, 0, 1]);
    expect(onHand(r.movements, { state: "reserved" })).toBe(1);
  });

  it("another order's reservation lowers the pool for this one", () => {
    const a = reserved([line("s1", 3)], [stock("s1", 6)], "oA");
    const b = ok(reserve(order([line("s1", 3)], "oB"), a.ledger, ctx));
    expect(b.patch.lines[0].reservedQty).toBe(1);
  });

  it("does not mutate the order or the ledger", () => {
    const o = deepFreeze(order([line("s1", 3), line("s1", 2)]));
    const ledger = deepFreeze([stock("s1", 6, { binId: "B1" }), stock("s1", 1)]);
    expect(() => reserve(o, ledger, ctx)).not.toThrow();
    expect(o.lines.map((l) => l.reservedQty)).toEqual([0, 0]);
  });
});

describe("edge: cancelLines", () => {
  const setup = () => reserved([line("s1", 3), line("s2", 2)], [stock("s1", 10, { binId: "B1" }), stock("s2", 10)]);

  it.each([0, -1, 1.5, Number.NaN])("refuses cancel qty %s", (qty) => {
    const { ledger, lines } = setup();
    expect(cancelLines(order(lines), [{ line: 0, qty }], ledger, ctx).ok).toBe(false);
  });

  it("refuses qty above the line (4 of 3) and accepts exactly the line (3 of 3)", () => {
    const { ledger, lines } = setup();
    expect(cancelLines(order(lines), [{ line: 0, qty: 4 }], ledger, ctx).ok).toBe(false);
    expect(cancelLines(order(lines), [{ line: 0, qty: 3 }], ledger, ctx).ok).toBe(true);
  });

  it.each([-1, 2, 99, 0.5])("refuses line index %s", (idx) => {
    const { ledger, lines } = setup();
    const r = cancelLines(order(lines), [{ line: idx, qty: 1 }], ledger, ctx);
    expect(r.ok).toBe(false);
  });

  it("refuses an empty cancel list", () => {
    const { ledger, lines } = setup();
    expect(cancelLines(order(lines), [], ledger, ctx).ok).toBe(false);
  });

  it("refuses the same line cancelled past its qty across two entries", () => {
    const { ledger, lines } = setup();
    expect(cancelLines(order(lines), [{ line: 0, qty: 2 }, { line: 0, qty: 2 }], ledger, ctx).ok).toBe(false);
  });

  it("a refusal on a later entry returns no movements for the earlier ones", () => {
    const { ledger, lines } = setup();
    const r = cancelLines(order(lines), [{ line: 0, qty: 1 }, { line: 9, qty: 1 }], ledger, ctx);
    expect(r).toEqual({ ok: false, error: expect.any(String) });
  });

  it("cancelling everything gives status cancelled and returns all stock to ready", () => {
    const { ledger, lines } = setup();
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 3 }, { line: 1, qty: 2 }], ledger, ctx));
    const after = apply(ledger, r.movements);
    expect(orderStatus(r.patch)).toBe("cancelled");
    expect(r.patch.lines.map((l) => l.reservedQty)).toEqual([0, 0]);
    expect(reservedAt(after, "s1")).toBe(0);
    expect(reservedAt(after, "s2")).toBe(0);
    expect(readyAt(after, "s1")).toBe(10);
    expect(onHand(after, { skuId: "s1", binId: "B1", state: "ready" })).toBe(10);
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
    for (const m of r.movements) expect(m).toMatchObject({ kind: "state-change", refType: "sales-order", refId: "o1" });
  });

  it("cancelling a waiting-only line writes no movements", () => {
    const base = [stock("s1", 2)];
    const { ledger, lines } = reserved([line("s1", 4)], base);
    expect(lines[0].reservedQty).toBe(0);
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 4 }], ledger, ctx));
    expect(r.movements).toEqual([]);
    expect(r.patch.lines[0]).toMatchObject({ cancelledQty: 4, reservedQty: 0 });
    expect(orderStatus(r.patch)).toBe("cancelled");
  });

  it("a cancel bigger than the waiting part releases only the difference", () => {
    const { ledger, lines } = reserved([line("s1", 5)], [stock("s1", 5)]);
    expect(lines[0].reservedQty).toBe(3);
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 3 }], ledger, ctx));
    expect(r.patch.lines[0]).toMatchObject({ cancelledQty: 3, reservedQty: 2 });
    expect(onHand(r.movements, { state: "ready" })).toBe(1);
  });

  it("releases go back to the bins they came from (unbinned + B1 + B2)", () => {
    const base = [stock("s1", 2), stock("s1", 2, { binId: "B1" }), stock("s1", 3, { binId: "B2" })];
    const { ledger, lines } = reserved([line("s1", 5)], base);
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 5 }], ledger, ctx));
    const after = apply(ledger, r.movements);
    expect(onHand(after, { skuId: "s1", state: "ready" })).toBe(7);
    expect(onHand(after, { skuId: "s1", state: "ready", binId: "B1" })).toBe(2);
    expect(onHand(after, { skuId: "s1", state: "ready", binId: "B2" })).toBe(3);
    expect(reservedAt(after, "s1")).toBe(0);
  });

  it("only this order's reservations are released, never another order's", () => {
    const a = reserved([line("s1", 2)], [stock("s1", 10)], "oA");
    const b = reserved([line("s1", 2)], a.ledger, "oB");
    const r = ok(cancelLines(order(b.lines, "oB"), [{ line: 0, qty: 2 }], b.ledger, ctx));
    const after = apply(b.ledger, r.movements);
    expect(reservedAt(after, "s1")).toBe(2);
    expect(r.movements.every((m) => m.refId === "oB")).toBe(true);
  });

  it("two cancels of the same SKU in one call (two lines) never take a bin's reserved stock below zero", () => {
    // line 0 is reserved unbinned, line 1 from B1.
    const base = [stock("s1", 1), stock("s1", 10, { binId: "B1" })];
    const { ledger, lines } = reserved([line("s1", 1), line("s1", 1)], base);
    expect(reservedAt(ledger, "s1", "B1")).toBe(1);
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 1 }, { line: 1, qty: 1 }], ledger, ctx));
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
  });

  it("two cancel entries for the same line never take a bin's reserved stock below zero", () => {
    const base = [stock("s1", 1), stock("s1", 10, { binId: "B1" })];
    const { ledger, lines } = reserved([line("s1", 2)], base);
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 1 }, { line: 0, qty: 1 }], ledger, ctx));
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
  });

  it("after a bin move of reserved stock, release draws from the new bin and the guard accepts it", () => {
    const base = [stock("s1", 10, { binId: "B1" })];
    const { ledger, lines } = reserved([line("s1", 3)], base);
    const moved = apply(
      ledger,
      binMove({ skuId: "s1", locationId: "loc-bhiwandi", ownerId: "co-in", at: AT, by: "wh", refId: "bm1", fromBin: "B1", toBin: "B9", state: "reserved", qty: 3 }),
    );
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 3 }], moved, ctx));
    expect(r.movements.every((m) => m.binId === "B9")).toBe(true);
    expect(validateMovementBatch(moved, r.movements)).toEqual([]);
    const after = apply(moved, r.movements);
    expect(reservedAt(after, "s1")).toBe(0);
    expect(onHand(after, { skuId: "s1", binId: "B9", state: "ready" })).toBe(3);
  });

  it("after a partial bin move, release takes unbinned/bins as they are now, capped by what the order reserved", () => {
    const base = [stock("s1", 10, { binId: "B1" })];
    const { ledger, lines } = reserved([line("s1", 3)], base);
    const moved = apply(
      ledger,
      binMove({ skuId: "s1", locationId: "loc-bhiwandi", ownerId: "co-in", at: AT, by: "wh", refId: "bm2", fromBin: "B1", toBin: "B0", state: "reserved", qty: 1 }),
    );
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 3 }], moved, ctx));
    expect(onHand(r.movements, { state: "ready" })).toBe(3);
    expect(validateMovementBatch(moved, r.movements)).toEqual([]);
    expect(reservedAt(apply(moved, r.movements), "s1")).toBe(0);
  });

  it("release never takes another order's reserved stock even when it sits in the same bin", () => {
    const a = reserved([line("s1", 2)], [stock("s1", 10, { binId: "B1" })], "oA");
    const b = reserved([line("s1", 2)], a.ledger, "oB");
    const r = ok(cancelLines(order(b.lines, "oB"), [{ line: 0, qty: 2 }], b.ledger, ctx));
    expect(onHand(r.movements, { state: "ready" })).toBe(2);
    expect(reservedAt(apply(b.ledger, r.movements), "s1")).toBe(2);
  });

  it("another line already shipped does not block cancelling an unshipped line", () => {
    const { ledger, lines } = setup();
    const sent = lines.map((l, i) => (i === 1 ? { ...l, shippedQty: 2, reservedQty: 0 } : l));
    const r = ok(cancelLines(order(sent), [{ line: 0, qty: 3 }], ledger, ctx));
    expect(r.patch.lines[0]).toMatchObject({ cancelledQty: 3, reservedQty: 0 });
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
  });

  it("cancelling a line with shipped pieces is refused, and writes nothing", () => {
    const { ledger, lines } = setup();
    const sent = lines.map((l, i) => (i === 0 ? { ...l, shippedQty: 1, reservedQty: 2 } : l));
    expect(cancelLines(order(sent), [{ line: 0, qty: 1 }], ledger, ctx)).toEqual({ ok: false, error: expect.any(String) });
  });

  it("does not mutate the order or the ledger", () => {
    const { ledger, lines } = setup();
    const o = deepFreeze(order(lines));
    const l = deepFreeze(ledger);
    expect(() => cancelLines(o, [{ line: 0, qty: 2 }], l, ctx)).not.toThrow();
    expect(o.lines[0]).toMatchObject({ cancelledQty: 0, reservedQty: 3 });
  });
});

describe("edge: changeSize", () => {
  const base = () => [stock("s1", 10, { binId: "B1" }), stock("s2", 10)];

  it("refuses the same SKU", () => {
    const { ledger, lines } = reserved([line("s1", 3)], base());
    expect(changeSize(order(lines), 0, "s1", ledger, ctx).ok).toBe(false);
  });

  it("refuses an unknown SKU (no stock anywhere) and writes nothing", () => {
    const { ledger, lines } = reserved([line("s1", 3)], base());
    expect(changeSize(order(lines), 0, "sku-nope", ledger, ctx)).toEqual({ ok: false, error: expect.any(String) });
  });

  it.each([-1, 1, 7])("refuses line index %s", (idx) => {
    const { ledger, lines } = reserved([line("s1", 3)], base());
    expect(changeSize(order(lines), idx, "s2", ledger, ctx).ok).toBe(false);
  });

  it("accepts a size with exactly enough (ready 5 for 3) and refuses one short (ready 4 for 3)", () => {
    const { ledger, lines } = reserved([line("s1", 3)], [stock("s1", 10)]);
    expect(changeSize(order(lines), 0, "s3", apply(ledger, [stock("s3", 5)]), ctx).ok).toBe(true);
    expect(changeSize(order(lines), 0, "s3", apply(ledger, [stock("s3", 4)]), ctx).ok).toBe(false);
  });

  it("new size co-sg-only or at another place is refused", () => {
    const { ledger, lines } = reserved([line("s1", 1)], [stock("s1", 10)]);
    expect(changeSize(order(lines), 0, "s3", apply(ledger, [stock("s3", 50, { ownerId: "co-sg" })]), ctx).ok).toBe(false);
    expect(changeSize(order(lines), 0, "s3", apply(ledger, [stock("s3", 50, { locationId: "loc-bandra" })]), ctx).ok).toBe(false);
  });

  it("on a partly waiting line, the new size must cover the whole open qty and the line ends fully reserved", () => {
    const { ledger, lines } = reserved([line("s1", 3)], [stock("s1", 3)]);
    expect(lines[0].reservedQty).toBe(1);
    expect(changeSize(order(lines), 0, "s3", apply(ledger, [stock("s3", 4)]), ctx).ok).toBe(false);
    const withS3 = apply(ledger, [stock("s3", 5)]);
    const r = ok(changeSize(order(lines), 0, "s3", withS3, ctx));
    expect(r.patch.lines[0]).toMatchObject({ skuId: "s3", reservedQty: 3 });
    const after = apply(withS3, r.movements);
    expect(reservedAt(after, "s1")).toBe(0);
    expect(readyAt(after, "s1")).toBe(3);
    expect(reservedAt(after, "s3")).toBe(3);
    expect(validateMovementBatch(withS3, r.movements)).toEqual([]);
    expect(orderStatus(r.patch)).toBe("reserved");
  });

  it("a partly cancelled line moves only its open qty", () => {
    const { ledger, lines } = reserved([line("s1", 4)], [stock("s1", 10)]);
    const c = ok(cancelLines(order(lines), [{ line: 0, qty: 1 }], ledger, ctx));
    const l2 = apply(ledger, c.movements);
    const r = ok(changeSize(order(c.patch.lines), 0, "s2", apply(l2, [stock("s2", 5)]), ctx));
    expect(r.patch.lines[0]).toMatchObject({ skuId: "s2", qty: 4, cancelledQty: 1, reservedQty: 3 });
    expect(onHand(r.movements, { skuId: "s2", state: "reserved" })).toBe(3);
  });

  it("refused for a fully cancelled line", () => {
    const { ledger, lines } = reserved([line("s1", 2)], base());
    const c = ok(cancelLines(order(lines), [{ line: 0, qty: 2 }], ledger, ctx));
    expect(changeSize(order(c.patch.lines), 0, "s2", apply(ledger, c.movements), ctx).ok).toBe(false);
  });

  it("refused after dispatch", () => {
    const { ledger, lines } = reserved([line("s1", 3)], base());
    expect(changeSize(order([{ ...lines[0], shippedQty: 3, reservedQty: 0 }]), 0, "s2", ledger, ctx).ok).toBe(false);
    expect(changeSize(order([{ ...lines[0], shippedQty: 1, reservedQty: 2 }]), 0, "s2", ledger, ctx).ok).toBe(false);
  });

  it("another line already shipped does not block changing an unshipped line", () => {
    const { ledger, lines } = reserved([line("s1", 3), line("s3", 1)], [...base(), stock("s3", 10)]);
    const sent = lines.map((l, i) => (i === 1 ? { ...l, shippedQty: 1, reservedQty: 0 } : l));
    const r = ok(changeSize(order(sent), 0, "s2", ledger, ctx));
    expect(r.patch.lines[0]).toMatchObject({ skuId: "s2", reservedQty: 3 });
    expect(r.patch.lines[1]).toMatchObject({ skuId: "s3", shippedQty: 1 });
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
  });

  it("the batch carries both the release and the new reservation, all tagged to the order", () => {
    const { ledger, lines } = reserved([line("s1", 3)], base());
    const r = ok(changeSize(order(lines), 0, "s2", ledger, ctx));
    expect(r.movements.some((m) => m.skuId === "s1" && m.state === "ready" && m.qty > 0)).toBe(true);
    expect(r.movements.some((m) => m.skuId === "s2" && m.state === "reserved" && m.qty > 0)).toBe(true);
    for (const m of r.movements) expect(m).toMatchObject({ refType: "sales-order", refId: "o1", kind: "state-change" });
    expect(onHand(apply(ledger, r.movements), { skuId: "s1", binId: "B1", state: "ready" })).toBe(10);
  });

  it("changing to a size already reserved on another line shares that SKU's pool", () => {
    const start = [stock("s1", 10), stock("s2", 6)];
    const { ledger, lines } = reserved([line("s1", 2), line("s2", 3)], start);
    expect(lines[1].reservedQty).toBe(3);
    // s2 ready now 3 → sellable 1, line 0 needs 2.
    expect(changeSize(order(lines), 0, "s2", ledger, ctx).ok).toBe(false);
  });

  it("does not mutate the order or the ledger", () => {
    const { ledger, lines } = reserved([line("s1", 3)], base());
    const o = deepFreeze(order(lines));
    const l = deepFreeze(ledger);
    expect(() => changeSize(o, 0, "s2", l, ctx)).not.toThrow();
    expect(o.lines[0].skuId).toBe("s1");
  });
});

describe("edge: orderStatus", () => {
  it("ORDER_STATUSES lists all nine in flow order", () => {
    expect(ORDER_STATUSES).toEqual(["paid", "reserved", "waiting", "picked", "packed", "partly-shipped", "shipped", "delivered", "cancelled"]);
  });

  it("a cancelled line next to a waiting one gives waiting", () => {
    expect(orderStatus({ lines: [line("s1", 2, { cancelledQty: 2 }), line("s2", 1)] })).toBe("waiting");
  });

  it("partly cancelled and the rest reserved gives reserved", () => {
    expect(orderStatus({ lines: [line("s1", 3, { cancelledQty: 1, reservedQty: 2 })] })).toBe("reserved");
  });

  it("one line shipped, another fully cancelled, a third still reserved gives partly-shipped", () => {
    expect(
      orderStatus({ lines: [line("s1", 1, { shippedQty: 1 }), line("s2", 1, { cancelledQty: 1 }), line("s3", 1, { reservedQty: 1 })] }),
    ).toBe("partly-shipped");
  });

  it("a returned shipped order stays shipped (returns do not change the derived status)", () => {
    expect(orderStatus({ lines: [line("s1", 2, { shippedQty: 2, returnedQty: 2 })] })).toBe("shipped");
  });
});

describe("edge: OrderSchema", () => {
  const valid = {
    id: "ord-1",
    createdAt: AT,
    updatedAt: AT,
    number: "ENZ-100245",
    channel: "web",
    customerId: "cus-1",
    shipTo: { name: "A Buyer", line: "12 MG Road", city: "Pune", stateCode: "MH", pin: "411001" },
    lines: [line("s1", 1)],
    payment: { method: "upi", gatewayRef: "DEMO-PAY-0001", paidAt: AT, amount: 999, storeCredit: 0, points: 0 },
    shipping: 0,
  };
  const parse = (over: (o: typeof valid) => unknown) => OrderSchema.safeParse(over(structuredClone(valid))).success;

  it("accepts the valid order", () => {
    expect(OrderSchema.safeParse(valid).success).toBe(true);
  });

  it.each(["41100", "4110011", "41100a", ""])("refuses PIN %j", (pin) => {
    expect(parse((o) => ({ ...o, shipTo: { ...o.shipTo, pin } }))).toBe(false);
  });

  it("refuses an empty state code", () => {
    expect(parse((o) => ({ ...o, shipTo: { ...o.shipTo, stateCode: "" } }))).toBe(false);
  });

  it.each(["99", "27", "mh", "M", "MHA", "M1"])("refuses state code %j (2 capital letters only)", (stateCode) => {
    expect(parse((o) => ({ ...o, shipTo: { ...o.shipTo, stateCode } }))).toBe(false);
  });

  it("records: any 2 capital letters pass the regex, even a non-state like 'ZZ'", () => {
    expect(parse((o) => ({ ...o, shipTo: { ...o.shipTo, stateCode: "ZZ" } }))).toBe(true);
    expect(parse((o) => ({ ...o, shipTo: { ...o.shipTo, stateCode: "KA" } }))).toBe(true);
  });

  it.each(["cod", "COD", "cash", ""])("refuses payment method %j", (method) => {
    expect(parse((o) => ({ ...o, payment: { ...o.payment, method } }))).toBe(false);
  });

  it.each(["upi", "card", "netbanking", "wallet"])("accepts payment method %s", (method) => {
    expect(parse((o) => ({ ...o, payment: { ...o.payment, method } }))).toBe(true);
  });

  it("refuses a negative amount, store credit or points; accepts zero", () => {
    expect(parse((o) => ({ ...o, payment: { ...o.payment, amount: -1 } }))).toBe(false);
    expect(parse((o) => ({ ...o, payment: { ...o.payment, storeCredit: -0.01 } }))).toBe(false);
    expect(parse((o) => ({ ...o, payment: { ...o.payment, points: -1 } }))).toBe(false);
    expect(parse((o) => ({ ...o, payment: { ...o.payment, amount: 0 } }))).toBe(true);
  });

  it("refuses a gateway ref without DEMO-PAY-", () => {
    expect(parse((o) => ({ ...o, payment: { ...o.payment, gatewayRef: "PAY-1" } }))).toBe(false);
  });

  it.each(["ENZ-10024", "ENZ-1002456", "enz-100245", "ENZ100245"])("refuses order number %s", (number) => {
    expect(parse((o) => ({ ...o, number }))).toBe(false);
  });

  it("refuses a non-web channel, shipping above 0 and no lines", () => {
    expect(parse((o) => ({ ...o, channel: "pos" }))).toBe(false);
    expect(parse((o) => ({ ...o, shipping: 50 }))).toBe(false);
    expect(parse((o) => ({ ...o, lines: [] }))).toBe(false);
  });

  it("refuses a line with qty 0, 1.5, negative price or negative counters", () => {
    expect(parse((o) => ({ ...o, lines: [line("s1", 0)] }))).toBe(false);
    expect(parse((o) => ({ ...o, lines: [line("s1", 1.5)] }))).toBe(false);
    expect(parse((o) => ({ ...o, lines: [line("s1", 1, { unitPrice: -1 })] }))).toBe(false);
    expect(parse((o) => ({ ...o, lines: [line("s1", 1, { reservedQty: -1 })] }))).toBe(false);
  });
});
