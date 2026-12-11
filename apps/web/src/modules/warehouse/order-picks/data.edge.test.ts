// S4.2.5 edge (pure): freeLines, ordersToPick, combinedPickList — from the diff, plan S4.2.5 AC 1-2 and the accepted spec.
import { reserve, type Order } from "@enzi/domain/sales/order";
import type { Shipment, ShipmentStatus } from "@enzi/domain/sales/shipment";
import type { Movement, NewMovement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import { combinedPickList, freeLines, ordersToPick } from "./data";

const AT = "2026-12-11T10:00:00.000Z";
let n = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-op-${++n}`, createdAt: AT, updatedAt: AT });
const stock = (skuId: string, qty: number, over: Partial<NewMovement> = {}): Movement =>
  stamp({ at: AT, skuId, locationId: "loc-bhiwandi", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys", ...over });
const line = (skuId: string, qty: number, over: Partial<Order["lines"][number]> = {}) => ({
  skuId, qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...over,
});
const shipTo = { name: "A", line: "x", city: "Pune", stateCode: "MH", pin: "411001" };
const order = (id: string, number: string, lines: Order["lines"]) => ({ id, number, shipTo, lines }) as unknown as Order;
const ship = (id: string, number: string, orderId: string, lines: { skuId: string; qty: number }[], status: ShipmentStatus = "pick"): Shipment => ({
  id, number, orderId, lines, status, attempts: [], history: [], createdAt: AT, updatedAt: AT,
});

/** Reserves the order's lines against `ledger`; returns the reserved order and the new ledger. */
function reserved(o: Order, ledger: Movement[]) {
  const r = reserve(o, ledger, { at: AT, by: "t" });
  if (!r.ok) throw new Error(r.error);
  return { order: { ...o, lines: r.patch.lines } as Order, ledger: [...ledger, ...r.movements.map(stamp)] };
}
const noZone = () => undefined;
/** The online buffer (2 pieces) kept back, in a bin that sorts after every other one. */
const buffer = (...skus: string[]) => skus.map((s) => stock(s, 2, { binId: "ZZ-99" }));

describe("freeLines", () => {
  it("no shipments: every reserved piece is free, per SKU (two lines of one SKU are summed)", () => {
    const o = order("o1", "ENZ-1", [line("s1", 2, { reservedQty: 2 }), line("s1", 1, { reservedQty: 1 }), line("s2", 1, { reservedQty: 1 })]);
    expect(freeLines(o, [])).toEqual([{ skuId: "s1", qty: 3 }, { skuId: "s2", qty: 1 }]);
  });

  it("only waiting (unreserved) pieces: nothing is free", () => {
    expect(freeLines(order("o1", "ENZ-1", [line("s1", 3)]), [])).toEqual([]);
  });

  it.each(["pick", "picked", "packed"] as const)("a %s shipment holds its pieces", (status) => {
    const o = order("o1", "ENZ-1", [line("s1", 3, { reservedQty: 3 })]);
    expect(freeLines(o, [ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 2 }], status)])).toEqual([{ skuId: "s1", qty: 1 }]);
  });

  it.each(["shipped", "delivered", "undelivered", "rto-in-transit"] as const)("a %s shipment does not hold reserved pieces", (status) => {
    const o = order("o1", "ENZ-1", [line("s1", 3, { reservedQty: 3 })]);
    expect(freeLines(o, [ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 2 }], status)])).toEqual([{ skuId: "s1", qty: 3 }]);
  });

  it("another order's shipment does not count; a fully held SKU drops out (boundary: free = 0); over-held never goes negative", () => {
    const o = order("o1", "ENZ-1", [line("s1", 2, { reservedQty: 2 }), line("s2", 1, { reservedQty: 1 })]);
    expect(freeLines(o, [ship("x", "SHP-9", "o2", [{ skuId: "s1", qty: 2 }])])).toEqual([{ skuId: "s1", qty: 2 }, { skuId: "s2", qty: 1 }]);
    expect(freeLines(o, [ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 2 }])])).toEqual([{ skuId: "s2", qty: 1 }]);
    expect(freeLines(o, [ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 5 }, { skuId: "s2", qty: 1 }])])).toEqual([]);
  });
});

describe("ordersToPick (AC 1)", () => {
  it("empty input gives an empty list", () => {
    expect(ordersToPick([], [])).toEqual([]);
  });

  it("lists reserved orders with their free pieces, oldest number first", () => {
    const a = order("o1", "ENZ-100240", [line("s1", 1, { reservedQty: 1 })]);
    const b = order("o2", "ENZ-100231", [line("s2", 2, { reservedQty: 2 })]);
    expect(ordersToPick([a, b], []).map((x) => [x.order.number, x.lines])).toEqual([
      ["ENZ-100231", [{ skuId: "s2", qty: 2 }]],
      ["ENZ-100240", [{ skuId: "s1", qty: 1 }]],
    ]);
  });

  it("leaves out a cancelled order, a waiting-only order and an order whose reserved pieces are all held by an open shipment", () => {
    const cancelled = order("o1", "ENZ-1", [line("s1", 1, { cancelledQty: 1 })]);
    const waiting = order("o2", "ENZ-2", [line("s1", 2)]);
    const held = order("o3", "ENZ-3", [line("s1", 1, { reservedQty: 1 })]);
    const partly = order("o4", "ENZ-4", [line("s1", 3, { reservedQty: 3 })]);
    const shipments = [ship("a", "SHP-1", "o3", [{ skuId: "s1", qty: 1 }], "packed"), ship("b", "SHP-2", "o4", [{ skuId: "s1", qty: 1 }])];
    expect(ordersToPick([cancelled, waiting, held, partly], shipments).map((x) => [x.order.id, x.lines])).toEqual([["o4", [{ skuId: "s1", qty: 2 }]]]);
  });

  it("a partly cancelled order with reserved pieces left is still listed", () => {
    const o = order("o1", "ENZ-1", [line("s1", 1, { cancelledQty: 1 }), line("s2", 1, { reservedQty: 1 })]);
    expect(ordersToPick([o], []).map((x) => x.lines)).toEqual([[{ skuId: "s2", qty: 1 }]]);
  });

  it("a fully shipped order (nothing reserved any more) is not listed", () => {
    const o = order("o1", "ENZ-1", [line("s1", 1, { shippedQty: 1 })]);
    expect(ordersToPick([o], [ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 1 }], "shipped")])).toEqual([]);
  });
});

describe("combinedPickList (AC 2)", () => {
  it("only shipments in pick; walking order across shipments: zone, rack, bin; unbinned rows last", () => {
    const base = [stock("s1", 2, { binId: "B-02" }), stock("s2", 2, { binId: "A-10" }), stock("s3", 1), stock("s4", 1, { binId: "A-02" }), ...buffer("s1", "s2", "s3", "s4")];
    const r1 = reserved(order("o1", "ENZ-1", [line("s1", 1), line("s3", 1)]), base);
    const r2 = reserved(order("o2", "ENZ-2", [line("s2", 1), line("s4", 1)]), r1.ledger);
    const r3 = reserved(order("o3", "ENZ-3", [line("s1", 1)]), r2.ledger);
    const shipments = [
      ship("a", "SHP-000001", "o1", [{ skuId: "s1", qty: 1 }, { skuId: "s3", qty: 1 }]),
      ship("b", "SHP-000002", "o2", [{ skuId: "s2", qty: 1 }, { skuId: "s4", qty: 1 }]),
      ship("c", "SHP-000003", "o3", [{ skuId: "s1", qty: 1 }], "picked"),
    ];
    const rows = combinedPickList(shipments, [r1.order, r2.order, r3.order], r3.ledger, noZone);
    expect(rows.map((r) => [r.binId ?? null, r.skuId, r.shipmentNumber, r.orderNumber, r.qty])).toEqual([
      ["A-02", "s4", "SHP-000002", "ENZ-2", 1],
      ["A-10", "s2", "SHP-000002", "ENZ-2", 1],
      ["B-02", "s1", "SHP-000001", "ENZ-1", 1],
      [null, "s3", "SHP-000001", "ENZ-1", 1],
    ]);
  });

  it("zone comes before rack: a Z-rack bin in zone A walks before an A-rack bin in zone B; zone is only set when known", () => {
    const base = [stock("s1", 1, { binId: "Z-01" }), stock("s2", 1, { binId: "A-01" }), ...buffer("s1", "s2")];
    const r = reserved(order("o1", "ENZ-1", [line("s1", 1), line("s2", 1)]), base);
    const zones: Record<string, string> = { "Z-01": "A", "A-01": "B" };
    const rows = combinedPickList([ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 1 }, { skuId: "s2", qty: 1 }])], [r.order], r.ledger, (b) => zones[b]);
    expect(rows.map((x) => [x.binId, x.zone])).toEqual([["Z-01", "A"], ["A-01", "B"]]);
    const plain = combinedPickList([ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 1 }])], [r.order], r.ledger, noZone);
    expect("zone" in plain[0]).toBe(false);
  });

  it("the same SKU in two shipments gives two rows with different keys, one per shipment", () => {
    const base = [stock("s1", 5, { binId: "B-01" })];
    const r1 = reserved(order("o1", "ENZ-1", [line("s1", 2)]), base);
    const r2 = reserved(order("o2", "ENZ-2", [line("s1", 1)]), r1.ledger);
    const rows = combinedPickList(
      [ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 2 }]), ship("b", "SHP-2", "o2", [{ skuId: "s1", qty: 1 }])],
      [r1.order, r2.order],
      r2.ledger,
      noZone,
    );
    expect(rows.map((x) => [x.shipmentId, x.binId, x.qty])).toEqual([["a", "B-01", 2], ["b", "B-01", 1]]);
    expect(new Set(rows.map((x) => x.key)).size).toBe(2);
  });

  it("one SKU reserved partly in a bin and partly unbinned: two rows, the binned one first", () => {
    const base = [stock("s1", 1, { binId: "C-01" }), stock("s1", 1), ...buffer("s1")];
    const r = reserved(order("o1", "ENZ-1", [line("s1", 2)]), base);
    const rows = combinedPickList([ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 2 }])], [r.order], r.ledger, noZone);
    expect(rows.map((x) => [x.binId ?? null, x.qty])).toEqual([["C-01", 1], [null, 1]]);
    expect(new Set(rows.map((x) => x.key)).size).toBe(2);
  });

  it("a shipment whose order is missing, or whose reserved stock is gone, gives no rows and does not throw", () => {
    const r = reserved(order("o1", "ENZ-1", [line("s1", 1)]), [stock("s1", 1, { binId: "B-01" })]);
    expect(combinedPickList([ship("a", "SHP-1", "gone", [{ skuId: "s1", qty: 1 }])], [r.order], r.ledger, noZone)).toEqual([]);
    expect(combinedPickList([ship("a", "SHP-1", "o1", [{ skuId: "s1", qty: 1 }])], [r.order], [], noZone)).toEqual([]);
    expect(combinedPickList([], [], [], noZone)).toEqual([]);
  });

  it("does not reorder the caller's shipments array", () => {
    const list = [ship("b", "SHP-2", "x", []), ship("a", "SHP-1", "x", [])];
    combinedPickList(list, [], [], noZone);
    expect(list.map((s) => s.id)).toEqual(["b", "a"]);
  });
});
