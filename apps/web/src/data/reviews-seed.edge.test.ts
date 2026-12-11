// S3.3.2 edge: the reviews seed against the customers and orders seeds.
import { ReviewSchema, isNegative } from "@enzi/domain/sales/review";
import { describe, expect, it } from "vitest";
import customers from "./seed/selling/customers.json";
import orders from "./seed/selling/orders.json";
import reviews from "./seed/selling/reviews.json";

const stamp = <T extends object>(r: T) => ({ ...r, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
const realDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const TODAY = "2026-12-11";

describe("reviews seed edges", () => {
  it("has the 6 specified reviews in customer order cus-003, 031, 007, 012, 003, 035", () => {
    expect(reviews.map((r) => r.customerId)).toEqual(["cus-003", "cus-031", "cus-007", "cus-012", "cus-003", "cus-035"]);
  });
  it("uses unique rev- ids", () => {
    const ids = reviews.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^rev-\d{3}$/);
  });
  it("is stored already trimmed (parsing changes nothing)", () => {
    for (const r of reviews) expect(ReviewSchema.parse(stamp(r)), r.id).toEqual(stamp(r));
  });
  it("has real calendar dates, none after today", () => {
    for (const r of reviews) {
      expect(realDate(r.at), r.id).toBe(true);
      expect(r.at <= TODAY, r.id).toBe(true);
    }
  });
  it("resolves every customer and every order, and each order is the same customer's", () => {
    for (const r of reviews) {
      expect(customers.some((c) => c.id === r.customerId), r.id).toBe(true);
      if ("orderId" in r && r.orderId) {
        const o = orders.find((x) => x.id === r.orderId);
        expect(o, r.id).toBeDefined();
        expect(o?.customerId, r.id).toBe(r.customerId);
      }
    }
  });
  it("is not dated before the linked order was paid", () => {
    for (const r of reviews) {
      if (!("orderId" in r) || !r.orderId) continue;
      const paidAt = orders.find((x) => x.id === r.orderId)?.payment.paidAt;
      expect(paidAt, r.id).toBeDefined();
      expect(r.at >= String(paidAt).slice(0, 10), r.id).toBe(true);
    }
  });
  it("has exactly rev-005 (2 stars, cus-003) and rev-006 (1 star, cus-035) negative, both unhandled", () => {
    const neg = reviews.filter(isNegative);
    expect(neg.map((r) => [r.id, r.customerId, r.rating])).toEqual([
      ["rev-005", "cus-003", 2],
      ["rev-006", "cus-035", 1],
    ]);
    for (const r of reviews) expect("handled" in r, r.id).toBe(false);
  });
  it("covers every source at least once", () => {
    expect(new Set(reviews.map((r) => r.source))).toEqual(new Set(["website", "google", "instagram"]));
  });
});
