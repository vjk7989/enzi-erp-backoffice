import { describe, expect, it } from "vitest";
import { binMove, onHand, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import { OrderSchema, cancelLines, changeSize, orderStatus, reserve, reserveWaiting, type Order } from "./order";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, by: "Neha" };
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-${++n}`, createdAt: AT, updatedAt: AT });
const stock = (skuId: string, qty: number, over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys", ...over });
const line = (skuId: string, qty: number, over = {}) => ({ skuId, qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...over });
const order = (lines: Order["lines"]) => ({ id: "o1", lines });
const apply = (ledger: Movement[], ms: NewMovement[]) => [...ledger, ...ms.map(stamp)];
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as never as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};

describe("reserve", () => {
  it("keeps the online buffer back and the rest waits", () => {
    const r = ok(reserve(order([line("s1", 5)]), [stock("s1", 5)], ctx));
    expect(r.patch.lines[0].reservedQty).toBe(3);
    expect(orderStatus({ lines: r.patch.lines })).toBe("waiting");
    expect(r.movements.every((m) => m.refType === "sales-order" && m.refId === "o1" && m.kind === "state-change")).toBe(true);
  });

  it("reserves in full when stock is enough", () => {
    const r = ok(reserve(order([line("s1", 2)]), [stock("s1", 10)], ctx));
    expect(r.patch.lines[0].reservedQty).toBe(2);
    expect(orderStatus({ lines: r.patch.lines })).toBe("reserved");
  });

  it("draws unbinned first, then bins in code order", () => {
    const ledger = [stock("s1", 3, { binId: "B2" }), stock("s1", 3, { binId: "B1" }), stock("s1", 2)];
    const r = ok(reserve(order([line("s1", 7)]), ledger, ctx));
    const from = r.movements.filter((m) => m.qty < 0).map((m) => [m.binId, -m.qty]);
    expect(from).toEqual([[undefined, 2], ["B1", 3], ["B2", 1]]);
    expect(r.patch.lines[0].reservedQty).toBe(6);
  });

  it("ignores co-sg stock and other places", () => {
    const ledger = [stock("s1", 20, { ownerId: "co-sg" }), stock("s1", 20, { locationId: "loc-bandra" })];
    const r = ok(reserve(order([line("s1", 3)]), ledger, ctx));
    expect(r.movements).toEqual([]);
    expect(orderStatus({ lines: r.patch.lines })).toBe("waiting");
  });

  it("two lines of one SKU share the sellable stock", () => {
    const r = ok(reserve(order([line("s1", 2), line("s1", 2)]), [stock("s1", 5)], ctx));
    expect(r.patch.lines.map((l) => l.reservedQty)).toEqual([2, 1]);
  });

  it("the batch passes the ledger guard", () => {
    const ledger = [stock("s1", 10)];
    expect(validateMovementBatch(ledger, ok(reserve(order([line("s1", 8)]), ledger, ctx)).movements)).toEqual([]);
  });

  it("reserveWaiting picks up the waiting lines when stock arrives", () => {
    let ledger = [stock("s1", 3)];
    const first = ok(reserve(order([line("s1", 3)]), ledger, ctx));
    ledger = apply(ledger, first.movements);
    expect(first.patch.lines[0].reservedQty).toBe(1);
    ledger = apply(ledger, [stock("s1", 5)]);
    const second = ok(reserveWaiting(order(first.patch.lines), ledger, ctx));
    expect(second.patch.lines[0].reservedQty).toBe(3);
    expect(orderStatus({ lines: second.patch.lines })).toBe("reserved");
  });
});

describe("cancel and change size", () => {
  const reserved = () => {
    const base = [stock("s1", 10, { binId: "B1" }), stock("s2", 10)];
    const r = ok(reserve(order([line("s1", 3)]), base, ctx));
    return { ledger: apply(base, r.movements), lines: r.patch.lines };
  };

  it("cancel releases reserved pieces back to ready", () => {
    const { ledger, lines } = reserved();
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 2 }], ledger, ctx));
    const after = apply(ledger, r.movements);
    expect(r.patch.lines[0]).toMatchObject({ cancelledQty: 2, reservedQty: 1 });
    expect(onHand(after, { skuId: "s1", state: "reserved" })).toBe(1);
    expect(onHand(after, { skuId: "s1", state: "ready" })).toBe(9);
  });

  it("cancelling everything gives status cancelled", () => {
    const { ledger, lines } = reserved();
    const r = ok(cancelLines(order(lines), [{ line: 0, qty: 3 }], ledger, ctx));
    expect(orderStatus({ lines: r.patch.lines })).toBe("cancelled");
  });

  it("cancel takes waiting pieces before reserved ones", () => {
    const base = [stock("s1", 3)];
    const r = ok(reserve(order([line("s1", 3)]), base, ctx));
    const c = ok(cancelLines(order(r.patch.lines), [{ line: 0, qty: 2 }], apply(base, r.movements), ctx));
    expect(c.movements).toEqual([]);
    expect(c.patch.lines[0].reservedQty).toBe(1);
  });

  it("refuses more than is left", () => {
    const { ledger, lines } = reserved();
    expect(cancelLines(order(lines), [{ line: 0, qty: 4 }], ledger, ctx).ok).toBe(false);
  });

  it("change size moves the reservation in one batch", () => {
    const { ledger, lines } = reserved();
    const r = ok(changeSize(order(lines), 0, "s2", ledger, ctx));
    const after = apply(ledger, r.movements);
    expect(r.patch.lines[0]).toMatchObject({ skuId: "s2", reservedQty: 3 });
    expect(onHand(after, { skuId: "s1", state: "reserved" })).toBe(0);
    expect(onHand(after, { skuId: "s2", state: "reserved" })).toBe(3);
    expect(validateMovementBatch(ledger, r.movements)).toEqual([]);
  });

  it("change size is refused when the new size is not sellable online", () => {
    const { ledger, lines } = reserved();
    const r = changeSize(order(lines), 0, "s3", apply(ledger, [stock("s3", 4)]), ctx);
    expect(r.ok).toBe(false);
  });

  it("two cancels of one SKU in one call never release the same pieces twice", () => {
    const base = [stock("s1", 10)];
    const r = ok(reserve(order([line("s1", 2), line("s1", 2)]), base, ctx));
    const ledger = apply(base, r.movements);
    const c = ok(cancelLines(order(r.patch.lines), [{ line: 0, qty: 2 }, { line: 1, qty: 2 }], ledger, ctx));
    const after = apply(ledger, c.movements);
    expect(onHand(after, { skuId: "s1", state: "reserved" })).toBe(0);
    expect(validateMovementBatch(ledger, c.movements)).toEqual([]);
  });

  it("release draws from where the reserved stock is now", () => {
    const base = [stock("s1", 10, { binId: "B1" })];
    const r = ok(reserve(order([line("s1", 3)]), base, ctx));
    const moved = binMove({ skuId: "s1", locationId: "loc-bhiwandi", ownerId: "co-in", at: AT, by: "x", refId: "bm", fromBin: "B1", toBin: "B2", state: "reserved", qty: 3 });
    const ledger = apply(base, [...r.movements, ...moved]);
    const c = ok(cancelLines(order(r.patch.lines), [{ line: 0, qty: 3 }], ledger, ctx));
    expect(c.movements.filter((m) => m.qty < 0).map((m) => m.binId)).toEqual(["B2"]);
    expect(validateMovementBatch(ledger, c.movements)).toEqual([]);
  });

  it("release is capped by what this order reserved", () => {
    const base = [stock("s1", 10), stock("s1", 4, { state: "reserved", refType: "sales-order", refId: "other" })];
    const c = ok(cancelLines(order([line("s1", 3, { reservedQty: 3 })]), [{ line: 0, qty: 3 }], base, ctx));
    expect(c.movements).toEqual([]);
  });

  it("a line that shipped cannot change, but another line can", () => {
    const base = [stock("s1", 10), stock("s2", 10), stock("s3", 10)];
    const lines = [line("s1", 2, { shippedQty: 2 }), line("s2", 2, { reservedQty: 2 })];
    expect(cancelLines(order(lines), [{ line: 0, qty: 1 }], base, ctx).ok).toBe(false);
    expect(changeSize(order(lines), 0, "s3", base, ctx).ok).toBe(false);
    expect(changeSize(order(lines), 1, "s3", base, ctx).ok).toBe(true);
    expect(cancelLines(order(lines), [{ line: 1, qty: 1 }], base, ctx).ok).toBe(true);
  });

  it("ship-to state code is two capital letters", () => {
    const shipTo = { name: "A", line: "1 Rd", city: "Thane", stateCode: "MH", pin: "400601" };
    const parse = (stateCode: string) => OrderSchema.shape.shipTo.safeParse({ ...shipTo, stateCode }).success;
    expect(parse("MH")).toBe(true);
    expect(parse("mh")).toBe(false);
    expect(parse("27")).toBe(false);
  });

  it("both are refused after dispatch", () => {
    const { ledger, lines } = reserved();
    const sent = [{ ...lines[0], shippedQty: 1, reservedQty: 2 }];
    expect(cancelLines(order(sent), [{ line: 0, qty: 1 }], ledger, ctx).ok).toBe(false);
    expect(changeSize(order(sent), 0, "s2", ledger, ctx).ok).toBe(false);
  });
});

describe("orderStatus", () => {
  it("derives from the line quantities", () => {
    expect(orderStatus({ lines: [line("s1", 2, { reservedQty: 2 })] })).toBe("reserved");
    expect(orderStatus({ lines: [line("s1", 2, { reservedQty: 1 })] })).toBe("waiting");
    expect(orderStatus({ lines: [line("s1", 2, { reservedQty: 1, shippedQty: 1 })] })).toBe("partly-shipped");
    expect(orderStatus({ lines: [line("s1", 2, { shippedQty: 2 })] })).toBe("shipped");
    expect(orderStatus({ lines: [line("s1", 2, { shippedQty: 1, cancelledQty: 1 }), line("s2", 1, { cancelledQty: 1 })] })).toBe("shipped");
    expect(orderStatus({ lines: [line("s1", 2, { cancelledQty: 2 })] })).toBe("cancelled");
  });
});
