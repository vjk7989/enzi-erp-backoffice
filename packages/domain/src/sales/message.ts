import type { Channel, Customer } from "./customer";

export const MESSAGE_EVENTS = [
  "order-confirmed",
  "shipped",
  "out-for-delivery",
  "delivered",
  "return-received",
  "refund-issued",
  "points-expiring",
] as const;
export type MessageEvent = (typeof MESSAGE_EVENTS)[number];

export type Message = {
  at: string;
  customerId: string;
  channel: Channel;
  event: MessageEvent;
  text: string;
  refType: string;
  refId: string;
  status: "demo – not sent";
};

export type MessageCtx = {
  at: string;
  refType: string;
  refId: string;
  orderNumber: string;
  /** Rupees: order total, refund or credit amount. */
  amount?: number;
  carrier?: string;
  trackingNo?: string;
  points?: number;
  expiresOn?: string;
};

const rupees = (n: number | undefined) => {
  if (n === undefined) return "";
  const d = Number.isInteger(n) ? 0 : 2;
  return ` of ₹${n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};

function text(event: MessageEvent, c: MessageCtx): string {
  const o = c.orderNumber;
  switch (event) {
    case "order-confirmed":
      return `Your order ${o}${rupees(c.amount)} is confirmed.`;
    case "shipped":
      return `Your order ${o} has shipped with ${c.carrier ?? "the courier"}${c.trackingNo ? `, tracking ${c.trackingNo}` : ""}.`;
    case "out-for-delivery":
      return `Your order ${o} is out for delivery today.`;
    case "delivered":
      return `Your order ${o} was delivered.`;
    case "return-received":
      return `We received your return for order ${o}.`;
    case "refund-issued":
      return `Store credit${rupees(c.amount)} was added for your return on order ${o}.`;
    case "points-expiring":
      return `${c.points ?? 0} points expire on ${c.expiresOn ?? "soon"}. Use them on your next order.`;
  }
}

/** Preferred channel for a member, WhatsApp for a guest. Null when that channel is not allowed. */
export function buildMessage(event: MessageEvent, customer: Customer, ctx: MessageCtx): Message | null {
  const preferred: Channel = customer.member?.preferredChannel ?? "whatsapp";
  const marketing = event === "points-expiring";
  // Transactional messages fall back to WhatsApp when there is no email; points-expiring needs consent and a usable channel.
  const channel: Channel = preferred === "email" && !customer.email && !marketing ? "whatsapp" : preferred;
  if (marketing && !customer.member?.consent[channel]) return null;
  if (channel === "email" && !customer.email) return null;
  return {
    at: ctx.at,
    customerId: customer.id,
    channel,
    event,
    text: text(event, ctx),
    refType: ctx.refType,
    refId: ctx.refId,
    status: "demo – not sent",
  };
}
