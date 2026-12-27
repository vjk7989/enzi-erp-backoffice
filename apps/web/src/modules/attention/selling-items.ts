import { isNegative, type Review } from "@enzi/domain/sales/review";
import type { Order } from "@enzi/domain/sales/order";
import { daysWithoutNews, type Shipment } from "@enzi/domain/sales/shipment";
import { TENDER_METHODS } from "@enzi/domain/sales/till";
import { formatINR } from "@enzi/ui";
import { recordHref } from "@/src/shell/links";
import type { SessionRow } from "../selling/till/data";
import { addDays, firstWithRole, localDate, make, type Attention, type AttentionData, type Person } from "./engine";
import { policy } from "@enzi/domain/policy";
import { dayCount } from "@enzi/domain/procurement/contract";

export interface SellingData {
  orders?: Order[];
  shipments?: Shipment[];
  reviews?: Review[];
  sessions?: SessionRow[];
  customerName?: (id: string) => string;
}

/** The first active user in the role, else the first active founder, else the first active user. */
const ownerFor = (users: Person[], role: Person["role"]) =>
  firstWithRole(users, role) || firstWithRole(users, "founder") || (users.find((u) => u.status !== "inactive")?.id ?? "");


/** A paid order with a reserved piece still not shipped the policy's days after payment; clears when it ships or the order is cancelled. */
function lateShipmentItems(d: AttentionData & SellingData, today: string): Attention[] {
  return (d.orders ?? []).flatMap((o) => {
    const reserved = o.lines.reduce((n, l) => n + l.reservedQty, 0);
    const days = policy("selling.shipWithinDays");
    const due = addDays(o.payment.paidAt, days);
    if (reserved <= 0 || due > today) return [];
    const href = recordHref("orders", o.id);
    return [
      make(
        {
          id: `order-${o.id}-shipment-late`,
          kind: "shipment-late",
          title: `Order ${o.number} (${formatINR(o.payment.amount)}) paid ${localDate(o.payment.paidAt)}: ${reserved} ${reserved === 1 ? "piece" : "pieces"} not shipped`,
          detail: o.number,
          recordHref: href,
          ownerId: ownerFor(d.users, "warehouse"),
          dueAt: due,
          severity: "warning",
          pill: "Shipment late",
          recordId: o.id,
          ref: o.number,
          body: `Reserved pieces should leave within ${dayCount(days)} of payment. Pick, pack and ship them.`,
          actions: [{ label: "Open the order", variant: "primary", href }],
        },
        today,
      ),
    ];
  });
}

/** A shipment that was not delivered (attempt 1 or 2) or is coming back (RTO): support follows up the day after the last attempt. */
function failedDeliveryItems(d: AttentionData & SellingData, today: string): Attention[] {
  return (d.shipments ?? [])
    .filter((s) => s.status === "undelivered" || s.status === "rto-in-transit")
    .flatMap((s) => {
      const last = s.attempts[s.attempts.length - 1];
      const href = recordHref("shipments", s.id);
      const orderNo = d.orders?.find((o) => o.id === s.orderId)?.number ?? "the order";
      const rto = s.status === "rto-in-transit";
      return [
        make(
          {
            id: `shipment-${s.id}-delivery-failed`,
            kind: "delivery-failed",
            title: rto ? `Shipment ${s.number} for ${orderNo} is coming back after ${s.attempts.length} failed attempts` : `Shipment ${s.number} for ${orderNo} missed delivery (attempt ${s.attempts.length})`,
            detail: s.number,
            recordHref: href,
            ownerId: ownerFor(d.users, "support"),
            dueAt: addDays(last ? last.at : s.shippedAt ?? today, 1),
            severity: rto ? "critical" : "warning",
            pill: rto ? "Coming back" : "Not delivered",
            recordId: s.id,
            ref: s.number,
            body: last ? `Last reason: ${last.reason}. Contact the customer.` : "Contact the customer.",
            actions: [{ label: "Open the shipment", variant: "primary", href }],
          },
          today,
        ),
      ];
    });
}

/** A parcel under way with no news for the policy's days: support asks the courier. Clears on news, delivery or when marked lost. */
function parcelNoNewsItems(d: AttentionData & SellingData, today: string): Attention[] {
  const limit = policy("selling.lostAfterDays");
  return (d.shipments ?? []).flatMap((s) => {
    const quiet = daysWithoutNews(s, today);
    if (quiet === undefined || quiet < limit) return [];
    const href = recordHref("shipments", s.id);
    const orderNo = d.orders?.find((o) => o.id === s.orderId)?.number ?? "the order";
    return [
      make(
        {
          id: `shipment-${s.id}-no-news`,
          kind: "parcel-no-news",
          title: `No news for ${dayCount(quiet)}: ask the courier (shipment ${s.number} for ${orderNo})`,
          detail: s.number,
          recordHref: href,
          ownerId: ownerFor(d.users, "support"),
          dueAt: addDays(today, limit - quiet),
          severity: "warning",
          pill: "No news",
          recordId: s.id,
          ref: s.number,
          body: `Ask ${s.carrier ?? "the courier"} about tracking number ${s.trackingNo ?? "(none)"}. If the parcel is lost, mark it as lost on the shipment.`,
          actions: [{ label: "Open the shipment", variant: "primary", href }],
        },
        today,
      ),
    ];
  });
}

/** A 1 or 2 star review nobody has handled; support replies by the next day. */
function negativeReviewItems(d: AttentionData & SellingData, today: string): Attention[] {
  return (d.reviews ?? [])
    .filter((r) => isNegative(r) && !r.handled)
    .map((r) => {
      const href = recordHref("customers", r.customerId);
      const who = d.customerName?.(r.customerId) ?? "A customer";
      return make(
        {
          id: `review-${r.id}-negative`,
          kind: "review-negative",
          title: `${who} left ${r.rating} ${r.rating === 1 ? "star" : "stars"}: reply and note what was done`,
          detail: who,
          recordHref: href,
          ownerId: ownerFor(d.users, "support"),
          dueAt: addDays(r.at, 1),
          severity: "warning",
          pill: "Negative review",
          recordId: r.id,
          ref: who,
          body: `"${r.text}"`,
          actions: [{ label: "Open the customer", variant: "primary", href }],
        },
        today,
      );
    });
}

/** A closed till session whose count differs from what was expected; finance reviews it by the next day. */
function tillDifferenceItems(d: AttentionData & SellingData, today: string): Attention[] {
  return (d.sessions ?? [])
    .filter((s) => s.status === "closed" && s.counted && s.expected)
    .flatMap((s) => {
      const off = TENDER_METHODS.map((m) => ({ m, by: Math.round((s.counted![m] - s.expected![m]) * 100) / 100 })).filter((x) => x.by !== 0);
      if (off.length === 0) return [];
      const diff = off.reduce((n, x) => n + x.by, 0);
      const href = recordHref("till-sessions", s.id);
      const store = d.locationName?.(s.storeId) ?? "the store";
      return [
        make(
          {
            id: `till-${s.id}-difference`,
            kind: "till-difference",
            title:
              diff === 0
                ? `Methods don't match at ${store} (${off.map((x) => `${x.m.replace("-", " ")} ${x.by < 0 ? "−" : "+"}${formatINR(Math.abs(x.by))}`).join(", ")})`
                : `${store} till closed ${formatINR(Math.abs(diff))} ${diff < 0 ? "short" : "over"}: review the session`,
            detail: store,
            recordHref: href,
            ownerId: ownerFor(d.users, "finance"),
            dueAt: addDays(s.closedAt ?? today, 1),
            severity: "warning",
            pill: "Till difference",
            recordId: s.id,
            ref: store,
            body: s.differenceReason ? `Reason given: ${s.differenceReason}` : "No reason was given.",
            actions: [{ label: "Open the session", variant: "primary", href }],
          },
          today,
        ),
      ];
    });
}

export const sellingItems = (d: AttentionData & SellingData, today: string): Attention[] => [
  ...lateShipmentItems(d, today),
  ...failedDeliveryItems(d, today),
  ...parcelNoNewsItems(d, today),
  ...negativeReviewItems(d, today),
  ...tillDifferenceItems(d, today),
];
