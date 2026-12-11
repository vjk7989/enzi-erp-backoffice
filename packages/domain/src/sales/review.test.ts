import { describe, expect, it } from "vitest";
import { ReviewSchema, isNegative, markHandled, type Review } from "./review";

const base = { id: "rev-1", createdAt: "x", updatedAt: "x", customerId: "cus-001", rating: 1, source: "google", text: "Bad", at: "2026-12-01" };
const review = (o: Record<string, unknown> = {}) => ({ ...base, ...o }) as Review;

describe("ReviewSchema", () => {
  it("accepts 1 to 5 and refuses 0, 6 and 2.5", () => {
    for (const r of [1, 5]) expect(ReviewSchema.safeParse(review({ rating: r })).success).toBe(true);
    for (const r of [0, 6, 2.5]) expect(ReviewSchema.safeParse(review({ rating: r })).success).toBe(false);
  });
  it("refuses empty or blank text and trims", () => {
    expect(ReviewSchema.safeParse(review({ text: "" })).success).toBe(false);
    expect(ReviewSchema.safeParse(review({ text: "   " })).success).toBe(false);
    expect(ReviewSchema.parse(review({ text: "  ok " })).text).toBe("ok");
  });
  it("refuses an unknown source", () => {
    expect(ReviewSchema.safeParse(review({ source: "tv" })).success).toBe(false);
  });
});

describe("isNegative", () => {
  it("is true at 1 and 2, false at 3", () => {
    expect([1, 2, 3, 5].map((rating) => isNegative({ rating }))).toEqual([true, true, false, false]);
  });
});

describe("markHandled", () => {
  it("records who, when and the trimmed note", () => {
    const r = markHandled(review(), "  Called back ", "Asha", "2026-12-02");
    expect(r).toMatchObject({ ok: true, review: { handled: { by: "Asha", at: "2026-12-02", note: "Called back" } } });
  });
  it("needs a note", () => {
    expect(markHandled(review(), "  ", "Asha", "2026-12-02").ok).toBe(false);
  });
  it("refuses a review that is not negative", () => {
    expect(markHandled(review({ rating: 3 }), "note", "Asha", "2026-12-02").ok).toBe(false);
  });
  it("refuses a second time", () => {
    const first = markHandled(review(), "one", "Asha", "2026-12-02");
    if (!first.ok) throw new Error("x");
    expect(markHandled(first.review, "two", "Asha", "2026-12-03").ok).toBe(false);
  });
});
