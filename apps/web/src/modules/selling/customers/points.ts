import { localToday } from "@enzi/domain/dates";
import { waitingPoints, type PointEntry, type PointStart } from "@enzi/domain/sales/loyalty";
import type { Order } from "@enzi/domain/sales/order";
import type { Shipment } from "@enzi/domain/sales/shipment";
import { formatDate } from "@enzi/ui";

const deliveredOn = (s: Shipment) => localToday(new Date([...s.history].reverse().find((h) => h.text === "Delivered")?.at ?? s.updatedAt));

/** A till reference starts on its own day; a web order on its last delivery day, once every shipment is delivered, came back or was lost; an order
 *  we do not have (old demo entries) on the entry's day. */
export function pointStartFrom(orders: readonly Pick<Order, "id" | "number" | "lines">[], shipments: readonly Shipment[]): PointStart {
  return (e) => {
    const order = orders.find((o) => o.number === e.ref);
    if (!order) return e.at; // a till receipt number is never an order number
    if (order.lines.some((l) => l.qty - l.cancelledQty - l.shippedQty > 0)) return null; // pieces still to be sent
    const own = shipments.filter((s) => s.orderId === order.id);
    if (own.some((s) => s.status !== "delivered" && s.status !== "rto-received" && s.status !== "lost")) return null;
    return own.filter((s) => s.status === "delivered").map(deliveredOn).sort().at(-1) ?? null;
  };
}

/** "126 from 17 Dec · 50 after delivery": one part per first usable day, earliest first, undated last; "" when nothing waits. */
export function waitingText(entries: readonly PointEntry[], customerId: string, today: string, startOf: PointStart): string {
  const byDay = new Map<string | null, number>();
  for (const w of waitingPoints(entries, customerId, today, startOf)) byDay.set(w.from, (byDay.get(w.from) ?? 0) + w.points);
  return [...byDay]
    .sort(([a], [b]) => (a ?? "9999").localeCompare(b ?? "9999"))
    .map(([from, points]) => `${points} ${from ? `from ${formatDate(from)}` : "after delivery"}`)
    .join(" · ");
}
