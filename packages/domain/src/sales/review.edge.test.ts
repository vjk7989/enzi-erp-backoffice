import { describe, expect, it } from "vitest";
import { REVIEW_SOURCES, ReviewSchema, isNegative, markHandled, type Review } from "./review";

const base = { id: "rev-9", createdAt: "x", updatedAt: "x", customerId: "cus-003", rating: 2, source: "google", text: "Late", at: "2026-12-01" };
const review = (o: Record<string, unknown> = {}) => ({ ...base, ...o }) as Review;
const ok = (o: Record<string, unknown>) => ReviewSchema.safeParse(review(o)).success;
const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === "object") {
    Object.values(v).forEach(deepFreeze);
    Object.freeze(v);
  }
  return v;
};

describe("ReviewSchema edges", () => {
  it("accepts every whole rating 1..5 and refuses both sides of each limit", () => {
    for (const r of [1, 2, 3, 4, 5]) expect(ok({ rating: r }), String(r)).toBe(true);
    for (const r of [0, 6, -1, 0.999, 5.001, 2.5]) expect(ok({ rating: r }), String(r)).toBe(false);
  });
  it("refuses a numeric string, NaN, Infinity, null and a missing rating", () => {
    for (const r of ["3", "", NaN, Infinity, null, undefined]) expect(ok({ rating: r }), String(r)).toBe(false);
  });
  it("says 'Pick 1 to 5 stars' for a bad rating", () => {
    const res = ReviewSchema.safeParse(review({ rating: 0 }));
    expect(res.success).toBe(false);
    if (!res.success) expect(res.error.issues[0]?.message).toBe("Pick 1 to 5 stars");
  });
  it("refuses empty, whitespace-only, tab/newline text and a missing text; trims kept text", () => {
    for (const t of ["", " ", "\t\n ", undefined]) expect(ok({ text: t }), JSON.stringify(t)).toBe(false);
    expect(ReviewSchema.parse(review({ text: "\n Good \t" })).text).toBe("Good");
  });
  it("accepts exactly the three sources and refuses unknown, wrong-case and empty ones", () => {
    expect(REVIEW_SOURCES).toEqual(["website", "google", "instagram"]);
    for (const s of REVIEW_SOURCES) expect(ok({ source: s })).toBe(true);
    for (const s of ["tv", "Google", "", undefined]) expect(ok({ source: s }), String(s)).toBe(false);
  });
  it("refuses a date not in YYYY-MM-DD form", () => {
    for (const at of ["2026-1-1", "01-12-2026", "2026/12/01", "2026-12-01T00:00:00Z", "", undefined]) expect(ok({ at }), String(at)).toBe(false);
  });
  it("records: a well-formed but impossible calendar date passes the schema (format check only)", () => {
    expect(ok({ at: "2026-02-30" })).toBe(true);
    expect(ok({ at: "2026-13-45" })).toBe(true);
  });
  it("keeps orderId optional but refuses an empty one", () => {
    expect(ok({ orderId: undefined })).toBe(true);
    expect(ok({ orderId: "ord-seed-01" })).toBe(true);
    expect(ok({ orderId: "" })).toBe(false);
  });
  it("records: the schema does not check that the order belongs to the customer", () => {
    // ord-seed-06 is cus-035's order; the schema has no access to orders, the UI picker is the guard.
    expect(ok({ customerId: "cus-003", orderId: "ord-seed-06" })).toBe(true);
  });
  it("refuses an empty customer and an incomplete handled block", () => {
    expect(ok({ customerId: "" })).toBe(false);
    expect(ok({ handled: { by: "Neha", at: "2026-12-02", note: "" } })).toBe(false);
    expect(ok({ handled: { by: "", at: "2026-12-02", note: "Called" } })).toBe(false);
    expect(ok({ handled: { by: "Neha", at: "2 Dec", note: "Called" } })).toBe(false);
    expect(ok({ handled: { by: "Neha", note: "Called" } })).toBe(false);
  });
});

describe("isNegative edges", () => {
  it("is true at 2 and false at 3 (the boundary)", () => {
    expect(isNegative({ rating: 2 })).toBe(true);
    expect(isNegative({ rating: 3 })).toBe(false);
  });
  it("is true at 1 and false at 4 and 5", () => {
    expect([1, 4, 5].map((rating) => isNegative({ rating }))).toEqual([true, false, false]);
  });
});

describe("markHandled edges", () => {
  it("refuses positive and neutral reviews (3, 4, 5) with the not-negative error", () => {
    for (const rating of [3, 4, 5]) {
      const res = markHandled(review({ rating }), "Called", "Neha", "2026-12-02");
      expect(res, String(rating)).toEqual({ ok: false, error: "Only negative reviews need handling" });
    }
  });
  it("handles at the boundary rating 2 and at 1", () => {
    for (const rating of [1, 2]) expect(markHandled(review({ rating }), "Called", "Neha", "2026-12-02").ok, String(rating)).toBe(true);
  });
  it("refuses a second handling and keeps the first one", () => {
    const first = markHandled(review(), "Called back", "Neha", "2026-12-02");
    if (!first.ok) throw new Error(first.error);
    const second = markHandled(first.review, "Again", "Sujith", "2026-12-03");
    expect(second).toEqual({ ok: false, error: "This review is already handled" });
    expect(first.review.handled).toEqual({ by: "Neha", at: "2026-12-02", note: "Called back" });
  });
  it("refuses an empty, space, tab or newline note", () => {
    for (const note of ["", " ", "\t", "\n  \t"]) {
      expect(markHandled(review(), note, "Neha", "2026-12-02"), JSON.stringify(note)).toEqual({ ok: false, error: "Write a note on what was done" });
    }
  });
  it("checks negative first, then already handled, then the note", () => {
    const positiveHandled = review({ rating: 5, handled: { by: "A", at: "2026-12-01", note: "x" } });
    expect(markHandled(positiveHandled, "", "Neha", "2026-12-02")).toMatchObject({ error: "Only negative reviews need handling" });
    const negHandled = review({ handled: { by: "A", at: "2026-12-01", note: "x" } });
    expect(markHandled(negHandled, " ", "Neha", "2026-12-02")).toMatchObject({ error: "This review is already handled" });
  });
  it("keeps every other field and returns a schema-valid review", () => {
    const r = review({ orderId: "ord-seed-05", text: "Size ran small" });
    const res = markHandled(r, "  Exchanged ", "Neha Kulkarni", "2026-12-04");
    if (!res.ok) throw new Error(res.error);
    expect(res.review).toEqual({ ...r, handled: { by: "Neha Kulkarni", at: "2026-12-04", note: "Exchanged" } });
    expect(ReviewSchema.safeParse(res.review).success).toBe(true);
  });
  it("never mutates its input (frozen review, success and failure paths)", () => {
    const r = deepFreeze(review());
    const snapshot = JSON.stringify(r);
    const res = markHandled(r, "Called", "Neha", "2026-12-02");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.review).not.toBe(r);
    markHandled(r, " ", "Neha", "2026-12-02");
    markHandled(deepFreeze(review({ rating: 4 })), "Called", "Neha", "2026-12-02");
    expect(JSON.stringify(r)).toBe(snapshot);
    expect(r.handled).toBeUndefined();
  });
  it("records: by and at are not checked, so an empty actor yields a review the schema refuses", () => {
    const res = markHandled(review(), "Called", "", "not a date");
    expect(res.ok).toBe(true);
    if (res.ok) expect(ReviewSchema.safeParse(res.review).success).toBe(false);
  });
});
