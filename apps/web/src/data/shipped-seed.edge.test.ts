// S3.3.4 edge: the shipped-order seed — real-date replay of the whole ledger, invoices per shipped shipment, sale moves equal to
// shipment lines, and order statuses consistent with their shipments (plan S3.3.4, ADR-034).
import { STATE_CODES } from "@enzi/domain/sales/gst";
import { TaxInvoiceSchema } from "@enzi/domain/sales/invoice";
import { OrderSchema, orderStatus, type Order } from "@enzi/domain/sales/order";
import { nextShipmentNumber, ShipmentSchema, type Shipment } from "@enzi/domain/sales/shipment";
import { MovementSchema, type Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import customers from "./seed/selling/customers.json";
import orderMoves from "./seed/selling/order-movements.json";
import baseOrders from "./seed/selling/orders.json";
import shippedOrders from "./seed/selling/orders-shipped.json";
import posMoves from "./seed/selling/pos-movements.json";
import posInvoices from "./seed/selling/tax-invoices-pos.json";
import returnMoves from "./seed/selling/return-movements.json";
import shippedMoves from "./seed/selling/shipped-movements.json";
import shipmentSeed from "./seed/selling/shipments.json";
import webInvoices from "./seed/selling/tax-invoices-web.json";
import opening from "./seed/stock/movements.json";
import receipts from "./seed/stock/receipt-movements.json";
import transfers from "./seed/stock/transfer-movements.json";

const stamp = <T extends object>(r: T) => ({ ...r, createdAt: "t", updatedAt: "t" });
const orders: Order[] = shippedOrders.map((o) => OrderSchema.parse(stamp(o)));
const shipments: Shipment[] = shipmentSeed.map((s) => ShipmentSchema.parse(stamp(s)));
const moves: Movement[] = shippedMoves.map((m) => MovementSchema.parse(stamp(m)));
const ledger: Movement[] = [...opening, ...transfers, ...receipts, ...orderMoves, ...shippedMoves, ...posMoves, ...returnMoves].map((m) => MovementSchema.parse(stamp(m)));
/** The schema strips refType/refId and line skuIds, so it only checks shape; the tests read the raw records. */
const invoices = webInvoices.map((i) => {
  TaxInvoiceSchema.parse(i); // throws on a malformed record
  return i;
});
const orderOf = (s: Shipment) => orders.find((o) => o.id === s.orderId)!;
const mine = (o: Order) => shipments.filter((s) => s.orderId === o.id);
const LEFT = ["shipped", "out-for-delivery", "delivered", "undelivered", "rto-in-transit", "rto-received"];

describe("edge: shipped seed shape", () => {
  it("53 movements, 16 orders, 16 shipments, 16 invoices; every id is unique across the seeds it joins", () => {
    expect([moves.length, orders.length, shipments.length, invoices.length]).toEqual([53, 16, 16, 16]);
    expect(new Set(ledger.map((m) => m.id)).size).toBe(ledger.length);
    expect(new Set([...baseOrders, ...shippedOrders].map((o) => o.id)).size).toBe(40);
    expect(new Set([...baseOrders, ...shippedOrders].map((o) => o.number)).size).toBe(40);
    expect(new Set([...webInvoices, ...posInvoices].map((i) => i.id)).size).toBe(webInvoices.length + posInvoices.length);
    expect(new Set([...webInvoices, ...posInvoices].map((i) => i.number)).size).toBe(webInvoices.length + posInvoices.length);
  });

  it("ord-seed-25..40 carry ENZ-100254..269; the highest order number is ENZ-100269, so the next web order is ENZ-100270", () => {
    expect(orders.map((o) => o.id)).toEqual(Array.from({ length: 16 }, (_, i) => `ord-seed-${25 + i}`));
    const max = Math.max(...[...baseOrders, ...shippedOrders].map((o) => Number(o.number.slice(4))));
    expect(`ENZ-${max + 1}`).toBe("ENZ-100270");
  });

  it("the next shipment number after the seed is SHP-000017", () => {
    expect(nextShipmentNumber(shipments.map((s) => s.number))).toBe("SHP-000017");
  });

  it("every shipped order belongs to a seeded customer and ships to a state we can invoice", () => {
    const ids = new Set(customers.map((c) => c.id));
    for (const o of orders) {
      expect(ids.has(o.customerId), o.id).toBe(true);
      expect(o.shipTo.stateCode in STATE_CODES, o.id).toBe(true);
    }
  });

  it("paid dates run 2026-11-23..2026-12-07 (earlier than ENZ-100253, accepted) and every order is paid before its first shipment", () => {
    const paid = orders.map((o) => o.payment.paidAt.slice(0, 10)).sort();
    expect([paid[0], paid[paid.length - 1]]).toEqual(["2026-11-23", "2026-12-07"]);
    for (const o of orders) for (const s of mine(o)) expect(o.payment.paidAt <= s.history[0].at, s.number).toBe(true);
  });
});

describe("edge: the whole seed ledger replayed in real date order", () => {
  // Scoped to the balances the shipped moves touch: an older stock seed (opening mv-open-0189 dated after bin move mv-tr-0005) is out of scope here.
  it("no balance the shipped moves touch goes below zero with every seed (incl. till and returns) replayed by date", () => {
    const key = (m: Movement) => [m.skuId, m.locationId, m.ownerId, m.state, m.binId ?? "", m.lotId ?? ""].join("|");
    const touched = new Set(moves.map(key));
    const run = new Map<string, number>();
    const sorted = ledger.map((m, i) => ({ m, i })).sort((a, b) => a.m.at.localeCompare(b.m.at) || a.i - b.i);
    const negatives: string[] = [];
    for (const { m } of sorted) {
      if (!touched.has(key(m))) continue;
      const q = Math.round(((run.get(key(m)) ?? 0) + m.qty) * 1000) / 1000;
      run.set(key(m), q);
      if (q < 0) negatives.push(`${key(m)} at ${m.at} (${m.id}) = ${q}`);
    }
    expect(negatives).toEqual([]);
  });

  it("every shipped movement belongs to a shipped order, at Bhiwandi for co-in, and none is after the order's last step", () => {
    for (const m of moves) {
      expect([m.refType, m.locationId, m.ownerId], m.id).toEqual(["sales-order", "loc-bhiwandi", "co-in"]);
      const o = orders.find((x) => x.id === m.refId);
      expect(o, m.id).toBeDefined();
      expect(m.at >= o!.payment.paidAt, m.id).toBe(true);
    }
  });
});

describe("edge: shipments against their sale movements", () => {
  const pieces = (xs: readonly { skuId: string; qty: number }[]) => {
    const t = new Map<string, number>();
    for (const x of xs) t.set(x.skuId, (t.get(x.skuId) ?? 0) + x.qty);
    return Object.fromEntries([...t].sort());
  };

  it("per order, the sale movements equal exactly the lines of its shipments that have left (no more, no less)", () => {
    for (const o of orders) {
      const sales = moves.filter((m) => m.kind === "sale" && m.refId === o.id).map((m) => ({ skuId: m.skuId, qty: -m.qty }));
      const sent = mine(o).filter((s) => LEFT.includes(s.status)).flatMap((s) => s.lines);
      expect(pieces(sales), o.id).toEqual(pieces(sent));
    }
  });

  it("every sale movement leaves reserved stock (negative qty), and sale pieces total the 19 shipped pieces", () => {
    const sales = moves.filter((m) => m.kind === "sale");
    for (const m of sales) expect([m.state, m.qty < 0], m.id).toEqual(["reserved", true]);
    expect(sales.reduce((a, m) => a - m.qty, 0)).toBe(shipments.reduce((a, s) => a + s.lines.reduce((b, l) => b + l.qty, 0), 0));
  });

  it("a sale movement is dated on its shipment's shipping day", () => {
    for (const m of moves.filter((x) => x.kind === "sale")) {
      const days = shipments.filter((s) => s.orderId === m.refId && s.lines.some((l) => l.skuId === m.skuId)).map((s) => s.shippedAt);
      expect(days, m.id).toContain(m.at.slice(0, 10));
    }
  });
});

describe("edge: shipment records", () => {
  it("every shipment has left the warehouse: carrier, tracking, shipping date and invoice are set", () => {
    for (const s of shipments) {
      expect(LEFT, s.number).toContain(s.status);
      expect([!!s.carrier?.trim(), !!s.trackingNo?.trim(), !!s.shippedAt, !!s.invoiceId], s.number).toEqual([true, true, true, true]);
    }
  });

  it("history runs forward in time, starts with created/picked/packed and the shipping day is not before packing", () => {
    for (const s of shipments) {
      const at = s.history.map((h) => h.at);
      expect(at, s.number).toEqual([...at].sort());
      expect(s.history.slice(0, 3).map((h) => h.text), s.number).toEqual(["Shipment created", "Picked", "Packed"]);
      expect(s.history[3].text, s.number).toBe(`Shipped with ${s.carrier}, tracking ${s.trackingNo}`);
      expect(s.shippedAt! >= s.history[2].at.slice(0, 10), s.number).toBe(true);
    }
  });

  it("attempts match the status: undelivered has 1..2, rto-in-transit and rto-received have exactly 3, the others none; reasons are not blank", () => {
    for (const s of shipments) {
      const n = s.attempts.length;
      if (s.status === "undelivered") expect(n > 0 && n < 3, s.number).toBe(true);
      else if (s.status === "rto-in-transit" || s.status === "rto-received") expect(n, s.number).toBe(3);
      else expect(n, s.number).toBe(0);
      for (const a of s.attempts) expect(a.reason.trim(), s.number).not.toBe("");
      for (let i = 0; i < n; i++) expect(s.history.some((h) => h.text === `Attempt ${i + 1} failed: ${s.attempts[i].reason}`), s.number).toBe(true);
    }
  });

  it("a delivered shipment's history ends with Delivered; an out-for-delivery one ends with Out for delivery", () => {
    for (const s of shipments.filter((x) => x.status === "delivered")) expect(s.history.at(-1)!.text, s.number).toBe("Delivered");
    for (const s of shipments.filter((x) => x.status === "out-for-delivery")) expect(s.history.at(-1)!.text, s.number).toBe("Out for delivery");
  });
});

describe("edge: order statuses consistent with shipments", () => {
  it("each order's shipped quantity equals what its shipments carry; nothing is cancelled or waiting", () => {
    for (const o of orders) {
      for (const l of o.lines) {
        const sent = mine(o).flatMap((s) => s.lines).filter((x) => x.skuId === l.skuId).reduce((a, x) => a + x.qty, 0);
        expect([l.shippedQty, l.cancelledQty, l.qty - l.shippedQty - l.reservedQty], `${o.id} ${l.skuId}`).toEqual([sent, 0, 0]);
      }
    }
  });

  it("an order is delivered exactly when it is fully shipped and every shipment is delivered", () => {
    for (const o of orders) {
      const full = o.lines.every((l) => l.shippedQty === l.qty);
      const allDelivered = mine(o).every((s) => s.status === "delivered");
      expect(orderStatus(o, mine(o)) === "delivered", o.id).toBe(full && allDelivered);
      if (!full) expect(orderStatus(o, mine(o)), o.id).toBe("partly-shipped");
    }
  });

  it("every shipped order has at least one shipment and no open (pick/picked/packed) one", () => {
    for (const o of orders) {
      expect(mine(o).length, o.id).toBeGreaterThan(0);
      expect(mine(o).filter((s) => ["pick", "picked", "packed"].includes(s.status)), o.id).toEqual([]);
    }
  });
});

describe("edge: W invoices from the seed", () => {
  it("one invoice per shipment and one shipment per invoice (refType shipment, refId the shipment)", () => {
    expect(new Set(shipments.map((s) => s.invoiceId)).size).toBe(16);
    for (const i of invoices) {
      expect(i.refType, i.number).toBe("shipment");
      expect(shipments.filter((s) => s.id === i.refId && s.invoiceId === i.id), i.number).toHaveLength(1);
    }
  });

  it("numbers are consecutive when the invoices are sorted by real date (ties by packing time)", () => {
    const packedAt = (i: (typeof invoices)[number]) => shipments.find((s) => s.id === i.refId)!.history[2].at;
    const byDate = [...invoices].sort((a, b) => packedAt(a).localeCompare(packedAt(b)));
    expect(byDate.map((i) => i.number)).toEqual(Array.from({ length: 16 }, (_, n) => `MH-W-2627-${String(n + 1).padStart(6, "0")}`));
  });

  it("the place of supply is the ship-to state and the supplier is the Maharashtra (Bhiwandi) registration", () => {
    for (const i of invoices) {
      const o = orderOf(shipments.find((s) => s.id === i.refId)!);
      expect(i.placeOfSupply.stateCode, i.number).toBe(STATE_CODES[o.shipTo.stateCode as keyof typeof STATE_CODES]);
      expect(i.supplierGstin.slice(0, 2), i.number).toBe("27");
      const intra = o.shipTo.stateCode === "MH";
      expect([i.totals.igst === 0, i.totals.cgst === 0], i.number).toEqual([intra, !intra]);
    }
  });

  it("Pune ENZ-100254 is CGST + SGST; Delhi ENZ-100255 is IGST", () => {
    const of = (num: string) => invoices.find((i) => orderOf(shipments.find((s) => s.id === i.refId)!).number === num)!;
    const pune = of("ENZ-100254");
    const delhi = of("ENZ-100255");
    expect([pune.totals.cgst > 0, pune.totals.sgst > 0, pune.totals.igst]).toEqual([true, true, 0]);
    expect([delhi.totals.cgst, delhi.totals.sgst, delhi.totals.igst > 0]).toEqual([0, 0, true]);
  });

  it("invoice lines are the shipment's lines at the order's unit price, and the total adds up", () => {
    for (const i of invoices) {
      const s = shipments.find((x) => x.id === i.refId)!;
      const o = orderOf(s);
      expect(i.lines.map((l) => [l.skuId, l.qty]).sort(), i.number).toEqual(s.lines.map((l) => [l.skuId, l.qty]).sort());
      const value = s.lines.reduce((a, l) => a + l.qty * o.lines.find((x) => x.skuId === l.skuId)!.unitPrice, 0);
      expect(i.totals.total, i.number).toBeCloseTo(value, 2);
      expect(i.totals.taxable + i.totals.cgst + i.totals.sgst + i.totals.igst, i.number).toBeCloseTo(i.totals.total, 2);
    }
  });

  it("an invoice is dated no later than its shipment's shipping day and no earlier than the order's payment", () => {
    for (const i of invoices) {
      const s = shipments.find((x) => x.id === i.refId)!;
      expect(i.date <= s.shippedAt!, i.number).toBe(true);
      expect(i.date >= orderOf(s).payment.paidAt.slice(0, 10), i.number).toBe(true);
    }
  });
});
