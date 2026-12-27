import { z } from "zod";

export const ActivitySchema = z.object({
  id: z.string().min(1),
  /** e.g. "supplier", "contract", "purchase-order". */
  recordType: z.string().min(1),
  recordId: z.string().min(1),
  /** ISO timestamp of the event. */
  at: z.iso.datetime({ offset: true }),
  /** Who did it: a user name. */
  by: z.string().min(1),
  /** One sentence, e.g. "Put on hold: late twice in March". */
  text: z.string().min(1),
  // Stamped by the repository; not part of the logged event.
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Activity = z.infer<typeof ActivitySchema>;

/** Newest first. An invalid date sorts last; equal times keep their order. Does not mutate the input. */
export function newestFirst<T extends { at: string }>(items: readonly T[]): T[] {
  const time = (x: T) => {
    const t = Date.parse(x.at);
    return Number.isNaN(t) ? -Infinity : t;
  };
  return items
    .map((item, i) => ({ item, i, t: time(item) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : b.t - a.t))
    .map((x) => x.item);
}

export const ATTENTION_KINDS = [
  "short-delivery",
  "late-po",
  "quotes-to-award",
  "sample-awaiting",
  "invoice-difference",
  "contract-expiring",
  "requisition-awaiting",
  "return-unacknowledged",
  "approval-waiting",
  "count-difference",
  "count-due",
  "transfer-short",
  "stock-out",
  "receipt-claim",
  "shipment-late",
  "delivery-failed",
  "parcel-no-news",
  "review-negative",
  "till-difference",
  "pick-short",
  "putaway-waiting",
  "arrival-documents-missing",
  "techpack-awaiting",
  "production-late",
  "inspection-due",
  "reinspection-needed",
  "payment-approval",
  "payment-overdue",
  "posting-exception",
  "bank-unverified",
  "settlement-unmatched",
  "receivable-overdue",
  "action-late",
  "action-check",
  "incoming-shipment",
] as const;
export const ATTENTION_SEVERITIES = ["info", "warning", "critical"] as const;

/** One row of Today / Needs attention. */
export interface AttentionItem {
  id: string;
  kind: (typeof ATTENTION_KINDS)[number];
  title: string;
  detail: string;
  recordHref: string;
  ownerId: string;
  /** ISO date or timestamp. */
  dueAt: string;
  severity: (typeof ATTENTION_SEVERITIES)[number];
}
