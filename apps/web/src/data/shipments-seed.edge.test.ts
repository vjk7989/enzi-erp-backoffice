// S3.3.3 edge: the shipment domain against the real seed — every seeded reserved web order can be picked, packed and shipped
// against the real seed ledger (opening + transfers + receipts + order reservations), and the guard accepts every sale.
import { OrderSchema, orderStatus, type Order } from "@enzi/domain/sales/order";
import { confirmPicked, createShipment, nextShipmentNumber, packShipment, pickList, shipShipment, type Shipment } from "@enzi/domain/sales/shipment";
import { MovementSchema, onHand, validateMovementBatch, type Movement, type NewMovement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import seed from "./seed/selling/orders.json";
import orderMoves from "./seed/selling/order-movements.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import transferMoves from "./seed/stock/transfer-movements.json";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, by: "Warehouse" };
const stamp = <T extends object>(r: T) => ({ ...r, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
const orders: Order[] = seed.map((o) => OrderSchema.parse(stamp(o)));
const ledger0: Movement[] = [...opening, ...transferMoves, ...receiptMoves, ...orderMoves].map((m) => MovementSchema.parse(stamp(m)));
let n = 0;
const add = (l: readonly Movement[], ms: readonly NewMovement[]) => [...l, ...ms.map((m) => ({ ...m, id: `mv-shp-${++n}`, createdAt: AT, updatedAt: AT }))];
const reservedLines = (o: Order) => o.lines.filter((l) => l.reservedQty > 0).map((l) => ({ skuId: l.skuId, qty: l.reservedQty }));
const ship = { carrier: "Delhivery", trackingNo: "DLV-1", shippedAt: "2026-12-11" };
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as never as { error: string }).error);
  return r as Extract<T, { ok: true }>;
};

/** Create -> picked -> packed -> shipped for `lines` of `o` against `ledger`. */
function fulfil(o: Order, lines: { skuId: string; qty: number }[], ledger: Movement[], shipments: Shipment[]) {
  const c = ok(createShipment(o, lines, shipments, ledger, { ...ctx, id: `shp-${o.id}-${shipments.length}`, number: nextShipmentNumber(shipments.map((s) => s.number)) }));
  let s = c.shipment;
  s = { ...s, ...ok(confirmPicked(s, ctx)).patch };
  s = { ...s, ...ok(packShipment(s, o, ctx)).patch };
  const r = ok(shipShipment(s, o, ledger, ship, ctx));
  return { pick: c.pickList, s: { ...s, ...r.patch }, r };
}

describe("shipments on the seeded web orders", () => {
  const withReservation = orders.filter((o) => reservedLines(o).length > 0);

  it("the seed has reserved orders to ship", () => {
    expect(withReservation.length).toBeGreaterThan(0);
  });

  it("every reserved seeded order ships in full on its own against the real ledger, and the guard accepts the sales", () => {
    for (const o of withReservation) {
      const lines = reservedLines(o);
      const { pick, s, r } = fulfil(o, lines, ledger0, []);
      expect(pick.reduce((a, p) => a + p.qty, 0), o.id).toBe(lines.reduce((a, l) => a + l.qty, 0));
      expect(s.status).toBe("shipped");
      expect(validateMovementBatch(ledger0, r.movements), o.id).toEqual([]);
      expect(r.movements.every((m) => m.kind === "sale" && m.state === "reserved" && m.refType === "sales-order" && m.refId === o.id)).toBe(true);
      const after = add(ledger0, r.movements);
      const mine = after.filter((m) => m.refType === "sales-order" && m.refId === o.id);
      for (const l of lines) expect(onHand(mine, { skuId: l.skuId, state: "reserved" }), `${o.id} ${l.skuId}`).toBe(0);
      const patched = { ...o, lines: r.orderPatch!.lines };
      expect(patched.lines.every((l) => l.reservedQty === 0), o.id).toBe(true);
      expect(["shipped", "partly-shipped"]).toContain(orderStatus(patched, [s]));
    }
  });

  it("shipping all reserved seeded orders one after another never takes reserved stock below zero", () => {
    let ledger = ledger0;
    for (const o of withReservation) {
      const { r } = fulfil(o, reservedLines(o), ledger, []);
      expect(validateMovementBatch(ledger, r.movements), o.id).toEqual([]);
      ledger = add(ledger, r.movements);
    }
    for (const o of withReservation) {
      for (const l of reservedLines(o)) expect(onHand(ledger, { skuId: l.skuId, locationId: "loc-bhiwandi", ownerId: "co-in", state: "reserved" }), l.skuId).toBeGreaterThanOrEqual(0);
    }
  });

  it("a partial shipment of 1 piece of a seeded order leaves the rest to ship, and refuses one more than reserved", () => {
    const o = withReservation[0];
    const first = reservedLines(o)[0];
    const { s, r } = fulfil(o, [{ skuId: first.skuId, qty: 1 }], ledger0, []);
    expect(r.movements.reduce((a, m) => a + m.qty, 0)).toBe(-1);
    const patched = { ...o, lines: r.orderPatch!.lines };
    const ledger = add(ledger0, r.movements);
    const rest = first.qty - 1;
    const more = createShipment(patched, [{ skuId: first.skuId, qty: rest + 1 }], [s], ledger, { ...ctx, id: "x", number: "SHP-000002" });
    expect(more.ok).toBe(false);
    if (rest > 0) expect(pickList(patched, [{ skuId: first.skuId, qty: rest }], ledger)).not.toBeNull();
  });

  it("does not change the seed data it reads", () => {
    const snap = JSON.stringify([orders, ledger0]);
    for (const o of withReservation.slice(0, 3)) fulfil(o, reservedLines(o), ledger0, []);
    expect(JSON.stringify([orders, ledger0])).toBe(snap);
  });
});
