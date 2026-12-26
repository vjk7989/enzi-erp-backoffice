import { localToday } from "@enzi/domain/dates";
import type { PointStart } from "@enzi/domain/sales/loyalty";
import type { Order } from "@enzi/domain/sales/order";
import type { Shipment } from "@enzi/domain/sales/shipment";

const deliveredOn = (s: Shipment) => localToday(new Date([...s.history].reverse().find((h) => h.text === "Delivered")?.at ?? s.updatedAt));

/** A till reference starts on its own day; a web order on its last delivery day, once every shipment is delivered or came back; an order
 *  we do not have (old demo entries) on the entry's day. */
export function pointStartFrom(orders: readonly Pick<Order, "id" | "number" | "lines">[], shipments: readonly Shipment[]): PointStart {
  return (e) => {
    const order = orders.find((o) => o.number === e.ref);
    if (!order) return e.at; // a till receipt number is never an order number
    if (order.lines.some((l) => l.qty - l.cancelledQty - l.shippedQty > 0)) return null; // pieces still to be sent
    const own = shipments.filter((s) => s.orderId === order.id);
    if (own.some((s) => s.status !== "delivered" && s.status !== "rto-received")) return null;
    return own.filter((s) => s.status === "delivered").map(deliveredOn).sort().at(-1) ?? null;
  };
}
