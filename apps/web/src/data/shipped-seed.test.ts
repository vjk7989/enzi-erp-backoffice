// S3.3.4: the 16 shipped-state web orders, their shipments, sale movements and W invoices replay validly in real date order.
import { OrderSchema, orderStatus, type Order } from "@enzi/domain/sales/order";
import { ShipmentSchema, type Shipment } from "@enzi/domain/sales/shipment";
import { MovementSchema, onHand, type Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import shippedOrders from "./seed/selling/orders-shipped.json";
import orderMoves from "./seed/selling/order-movements.json";
import shippedMoves from "./seed/selling/shipped-movements.json";
import shipmentSeed from "./seed/selling/shipments.json";
import invoiceSeed from "./seed/selling/tax-invoices-web.json";
import opening from "./seed/stock/movements.json";
import receipts from "./seed/stock/receipt-movements.json";
import transfers from "./seed/stock/transfer-movements.json";

const stamp = <T extends object>(r: T) => ({ ...r, createdAt: "t", updatedAt: "t" });
const orders: Order[] = shippedOrders.map((o) => OrderSchema.parse(stamp(o)));
const shipments: Shipment[] = shipmentSeed.map((s) => ShipmentSchema.parse(stamp(s)));
const base: Movement[] = [...opening, ...transfers, ...receipts, ...orderMoves].map((m) => MovementSchema.parse(stamp(m)));
const moves: Movement[] = shippedMoves.map((m) => MovementSchema.parse(stamp(m)));
const mine = (o: Order) => shipments.filter((s) => s.orderId === o.id);

describe("shipped seed: orders and shipments", () => {
  it("16 orders ENZ-100254..269 and 16 shipments SHP-000001..16, consecutive", () => {
    expect(orders.map((o) => o.number)).toEqual(Array.from({ length: 16 }, (_, i) => `ENZ-${100254 + i}`));
    expect(shipments.map((s) => s.number)).toEqual(Array.from({ length: 16 }, (_, i) => `SHP-${String(i + 1).padStart(6, "0")}`));
  });

  it("covers partly-shipped, shipped, out for delivery, delivered, failed attempt 2 and RTO in transit", () => {
    const status = (st: string) => orders.filter((o) => orderStatus(o, mine(o)) === st).length;
    expect([status("partly-shipped"), status("shipped"), status("delivered")]).toEqual([3, 9, 4]);
    const sh = (st: string) => shipments.filter((s) => s.status === st).length;
    expect([sh("shipped"), sh("out-for-delivery"), sh("delivered"), sh("undelivered"), sh("rto-in-transit")]).toEqual([4, 3, 5, 2, 2]);
    for (const s of shipments.filter((x) => x.status === "undelivered")) expect(s.attempts).toHaveLength(2);
    for (const s of shipments.filter((x) => x.status === "rto-in-transit")) expect(s.attempts).toHaveLength(3);
  });

  it("each order's shipped quantity is what its shipped shipments carry, and reserved matches the ledger", () => {
    for (const o of orders) {
      for (const l of o.lines) {
        const sent = mine(o).flatMap((s) => s.lines).filter((x) => x.skuId === l.skuId).reduce((a, x) => a + x.qty, 0);
        expect(l.shippedQty, `${o.id} ${l.skuId}`).toBe(sent);
        expect(l.qty, o.id).toBe(l.shippedQty + l.reservedQty);
        const ledger = moves.filter((m) => m.refId === o.id && m.skuId === l.skuId && m.state === "reserved");
        expect(onHand(ledger, { state: "reserved" }), `${o.id} ${l.skuId}`).toBe(l.reservedQty);
      }
    }
  });

  it("every shipment has a sale movement per piece shipped, dated with its shipping", () => {
    for (const s of shipments) {
      const sales = moves.filter((m) => m.kind === "sale" && m.refId === s.orderId && m.at.slice(0, 10) === s.shippedAt);
      expect(sales.reduce((a, m) => a - m.qty, 0), s.number).toBeGreaterThanOrEqual(s.lines.reduce((a, l) => a + l.qty, 0));
    }
  });
});

describe("shipped seed: ledger replay in real date order", () => {
  it("no balance these movements touch goes below zero when everything is replayed by date", () => {
    const key = (m: Movement) => [m.skuId, m.locationId, m.ownerId, m.state, m.binId ?? "", m.lotId ?? ""].join("|");
    const touched = new Set(moves.map(key));
    const run = new Map<string, number>();
    const all = [...base, ...moves].map((m, i) => ({ m, i })).sort((a, b) => a.m.at.localeCompare(b.m.at) || a.i - b.i);
    for (const { m } of all) {
      const k = key(m);
      if (!touched.has(k)) continue;
      const q = Math.round(((run.get(k) ?? 0) + m.qty) * 1000) / 1000;
      run.set(k, q);
      expect(q, `${k} at ${m.at} (${m.id})`).toBeGreaterThanOrEqual(0);
    }
  });

  it("no movement is in the future and ids do not clash", () => {
    expect(new Set([...base, ...moves].map((m) => m.id)).size).toBe(base.length + moves.length);
    for (const m of moves) expect(m.at < "2026-12-11T12:00:00.000Z", m.id).toBe(true);
  });
});

describe("shipped seed: W invoices", () => {
  const inv = [...invoiceSeed].sort((a, b) => a.number.localeCompare(b.number));

  it("one invoice per shipment, series W of the Maharashtra registration, consecutive and in date order", () => {
    expect(inv).toHaveLength(16);
    inv.forEach((i, n) => expect(i.number).toBe(`MH-W-2627-${String(n + 1).padStart(6, "0")}`));
    for (let n = 1; n < inv.length; n++) expect(inv[n].date >= inv[n - 1].date).toBe(true);
    for (const s of shipments) expect(inv.find((i) => i.id === s.invoiceId)?.refId, s.number).toBe(s.id);
  });

  it("an invoice is dated the day its shipment was packed", () => {
    for (const s of shipments) {
      const packed = s.history.find((h) => h.text === "Packed")!;
      expect(inv.find((i) => i.id === s.invoiceId)!.date, s.number).toBe(packed.at.slice(0, 10));
    }
  });

  it("Pune (MH) splits CGST + SGST and Delhi (DL) is IGST", () => {
    const of = (city: string) => inv.filter((i) => orders.find((o) => o.id === shipments.find((s) => s.id === i.refId)!.orderId)!.shipTo.city === city);
    expect(of("Pune").length).toBeGreaterThan(0);
    for (const i of of("Pune")) expect([i.totals.cgst > 0, i.totals.sgst > 0, i.totals.igst]).toEqual([true, true, 0]);
    expect(of("Delhi").length).toBeGreaterThan(0);
    for (const i of of("Delhi")) expect([i.totals.cgst, i.totals.sgst, i.totals.igst > 0]).toEqual([0, 0, true]);
  });
});
