import { z } from "zod";
import { isoDate, recordFields } from "../procurement/requisition";

export const REVIEW_SOURCES = ["website", "google", "instagram"] as const;
export type ReviewSource = (typeof REVIEW_SOURCES)[number];

export const ReviewSchema = z.object({
  ...recordFields,
  customerId: z.string().min(1),
  rating: z.number().int("Pick 1 to 5 stars").min(1, "Pick 1 to 5 stars").max(5, "Pick 1 to 5 stars"),
  source: z.enum(REVIEW_SOURCES),
  text: z.string().trim().min(1, "Write what the customer said"),
  orderId: z.string().min(1).optional(),
  at: isoDate,
  handled: z.object({ by: z.string().min(1), at: isoDate, note: z.string().min(1) }).optional(),
});
export type Review = z.infer<typeof ReviewSchema>;

/** 1 or 2 stars. */
export const isNegative = (r: Pick<Review, "rating">) => r.rating <= 2;

export type HandleResult = { ok: true; review: Review } | { ok: false; error: string };

export function markHandled(review: Review, note: string, by: string, at: string): HandleResult {
  if (!isNegative(review)) return { ok: false, error: "Only negative reviews need handling" };
  if (review.handled) return { ok: false, error: "This review is already handled" };
  const n = note.trim();
  if (!n) return { ok: false, error: "Write a note on what was done" };
  return { ok: true, review: { ...review, handled: { by, at, note: n } } };
}
