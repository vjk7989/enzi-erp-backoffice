// SB1.2 edges: supplier price lists. Date boundaries, month/year ends, minQty tiers, overlaps, open ranges.
import { describe, expect, it } from "vitest";
import { localToday } from "../dates";
import { agreedRate, findOverlap, PriceListInputSchema, PriceListSchema, priceStatus, type PriceListEntry } from "./price-list";

const e = (o: Partial<PriceListEntry> & { id: string }): PriceListEntry => ({
  createdAt: "x", updatedAt: "x", supplierId: "s1", materialId: "m1", rate: 100, currency: "INR", validFrom: "2026-01-01", ...o,
});
const rate = (lists: PriceListEntry[], date: string, qty?: number) => agreedRate(lists, "s1", "m1", date, qty)?.id ?? null;

describe("agreedRate: date boundaries", () => {
  const year = [e({ id: "y25", validFrom: "2025-01-01", validTo: "2025-12-31" }), e({ id: "y26", validFrom: "2026-01-01", validTo: "2026-12-31" })];
  it("hands over exactly at the year end", () => {
    expect(rate(year, "2025-12-31")).toBe("y25");
    expect(rate(year, "2026-01-01")).toBe("y26");
    expect(rate(year, "2026-12-31")).toBe("y26");
    expect(rate(year, "2027-01-01")).toBeNull();
  });

  it("hands over at month ends, including February in leap and non-leap years", () => {
    const feb = [e({ id: "jan", validFrom: "2028-01-01", validTo: "2028-02-29" }), e({ id: "mar", validFrom: "2028-03-01", validTo: "2028-03-31" })];
    expect(rate(feb, "2028-02-28")).toBe("jan");
    expect(rate(feb, "2028-02-29")).toBe("jan");
    expect(rate(feb, "2028-03-01")).toBe("mar");
    expect(rate(feb, "2028-03-31")).toBe("mar");
    expect(rate(feb, "2028-04-01")).toBeNull();
    const nonLeap = [e({ id: "f", validFrom: "2027-02-01", validTo: "2027-02-28" })];
    expect(rate(nonLeap, "2027-02-28")).toBe("f");
    expect(rate(nonLeap, "2027-03-01")).toBeNull();
  });

  it("a single-day rate (from = to) applies on that day only", () => {
    const one = [e({ id: "d", validFrom: "2026-06-15", validTo: "2026-06-15" })];
    expect(rate(one, "2026-06-14")).toBeNull();
    expect(rate(one, "2026-06-15")).toBe("d");
    expect(rate(one, "2026-06-16")).toBeNull();
  });

  it("an open-ended rate applies far into the future", () => {
    expect(rate([e({ id: "o" })], "2099-12-31")).toBe("o");
  });

  it("a newer bounded rate wins only inside its window; the older open rate comes back after it ends", () => {
    const l = [e({ id: "open", rate: 100, validFrom: "2026-01-01" }), e({ id: "promo", rate: 90, validFrom: "2026-03-01", validTo: "2026-03-31" })];
    expect(rate(l, "2026-02-28")).toBe("open");
    expect(rate(l, "2026-03-01")).toBe("promo");
    expect(rate(l, "2026-03-31")).toBe("promo");
    expect(rate(l, "2026-04-01")).toBe("open");
  });

  it("a scheduled rate does not apply before it starts", () => {
    const l = [e({ id: "now" }), e({ id: "next", validFrom: "2027-01-01" })];
    expect(rate(l, "2026-12-31")).toBe("now");
    expect(rate(l, "2027-01-01")).toBe("next");
  });

  it("uses the local calendar day: 23:59 on 31 Dec and 00:00 on 1 Jan pick different years", () => {
    const year2 = [e({ id: "y26", validFrom: "2026-01-01", validTo: "2026-12-31" }), e({ id: "y27", validFrom: "2027-01-01" })];
    expect(rate(year2, localToday(new Date(2026, 11, 31, 23, 59, 59)))).toBe("y26");
    expect(rate(year2, localToday(new Date(2027, 0, 1, 0, 0, 0)))).toBe("y27");
  });
});

describe("agreedRate: minQty tiers", () => {
  const tiers = [e({ id: "base", rate: 100 }), e({ id: "t1000", rate: 90, minQty: 1000 })];
  it("the tier applies at exactly its minimum and not one below", () => {
    expect(rate(tiers, "2026-02-01", 1000)).toBe("t1000");
    expect(rate(tiers, "2026-02-01", 999)).toBe("base");
    expect(rate(tiers, "2026-02-01", 999.999)).toBe("base");
    expect(rate(tiers, "2026-02-01", 1000.001)).toBe("t1000");
  });
  it("a decimal minimum is matched exactly", () => {
    const d = [e({ id: "base" }), e({ id: "half", minQty: 2.5 })];
    expect(rate(d, "2026-02-01", 2.5)).toBe("half");
    expect(rate(d, "2026-02-01", 2.49)).toBe("base");
  });
  it("quantity 0 gets only the no-minimum entry", () => {
    expect(rate(tiers, "2026-02-01", 0)).toBe("base");
    expect(rate([e({ id: "t", minQty: 1 })], "2026-02-01", 0)).toBeNull();
  });
  it("no quantity: only entries without minQty, even if a tier is newer", () => {
    const l = [e({ id: "base", validFrom: "2026-01-01" }), e({ id: "t", validFrom: "2026-06-01", minQty: 10 })];
    expect(rate(l, "2026-07-01")).toBe("base");
    expect(rate(l, "2026-07-01", undefined)).toBe("base");
  });
  it("the latest validFrom wins before the higher minimum", () => {
    const l = [e({ id: "oldTier", rate: 80, validFrom: "2026-01-01", minQty: 1000 }), e({ id: "newBase", rate: 95, validFrom: "2026-06-01" })];
    expect(rate(l, "2026-07-01", 5000)).toBe("newBase");
    expect(rate(l, "2026-05-31", 5000)).toBe("oldTier");
  });
  it("on the same validFrom the highest reached tier wins, whatever the list order", () => {
    const l = [e({ id: "t500", minQty: 500 }), e({ id: "base" }), e({ id: "t100", minQty: 100 })];
    expect(rate(l, "2026-02-01", 750)).toBe("t500");
    expect(rate([...l].reverse(), "2026-02-01", 750)).toBe("t500");
    expect(rate(l, "2026-02-01", 499)).toBe("t100");
  });
  it("an ended tier falls back to the base rate", () => {
    const l = [e({ id: "base" }), e({ id: "t", minQty: 100, validTo: "2026-06-30" })];
    expect(rate(l, "2026-06-30", 200)).toBe("t");
    expect(rate(l, "2026-07-01", 200)).toBe("base");
  });
});

describe("agreedRate: other inputs", () => {
  it("does not reorder or change the list it is given", () => {
    const l = [e({ id: "a", validFrom: "2026-01-01" }), e({ id: "b", validFrom: "2026-05-01" })];
    const copy = structuredClone(l);
    agreedRate(l, "s1", "m1", "2026-06-01");
    expect(l).toEqual(copy);
  });
  it("returns the entry with its currency, so callers can refuse a mismatch", () => {
    const r = agreedRate([e({ id: "u", currency: "USD", rate: 4.9 })], "s1", "m1", "2026-02-01");
    expect(r).toMatchObject({ currency: "USD", rate: 4.9 });
  });
  it("does not match on an empty supplier or material", () => {
    const l = [e({ id: "a" })];
    expect(agreedRate(l, "", "m1", "2026-02-01")).toBeNull();
    expect(agreedRate(l, "s1", "", "2026-02-01")).toBeNull();
  });
  it("supplier and material match exactly (case and prefix)", () => {
    const l = [e({ id: "a" })];
    expect(agreedRate(l, "S1", "m1", "2026-02-01")).toBeNull();
    expect(agreedRate(l, "s", "m1", "2026-02-01")).toBeNull();
  });
});

describe("findOverlap", () => {
  const cand = { supplierId: "s1", materialId: "m1" };
  it("a missing minQty counts as 0 on both sides", () => {
    expect(findOverlap([e({ id: "a" })], { ...cand, validFrom: "2026-02-01", minQty: 0 })?.id).toBe("a");
    expect(findOverlap([e({ id: "a", minQty: 0 })], { ...cand, validFrom: "2026-02-01" })?.id).toBe("a");
  });
  it("the same tier clashes, a different tier does not", () => {
    const l = [e({ id: "t", minQty: 1000 })];
    expect(findOverlap(l, { ...cand, validFrom: "2026-02-01", minQty: 1000 })?.id).toBe("t");
    expect(findOverlap(l, { ...cand, validFrom: "2026-02-01", minQty: 999 })).toBeUndefined();
    expect(findOverlap(l, { ...cand, validFrom: "2026-02-01" })).toBeUndefined();
  });
  it("two open-ended ranges always clash, whichever starts first", () => {
    expect(findOverlap([e({ id: "o", validFrom: "2027-01-01" })], { ...cand, validFrom: "2026-01-01" })?.id).toBe("o");
    expect(findOverlap([e({ id: "o", validFrom: "2026-01-01" })], { ...cand, validFrom: "2027-01-01" })?.id).toBe("o");
  });
  it("an open candidate clashes with a later scheduled bounded rate", () => {
    expect(findOverlap([e({ id: "s", validFrom: "2027-01-01", validTo: "2027-03-31" })], { ...cand, validFrom: "2026-01-01" })?.id).toBe("s");
  });
  it("a bounded candidate ending the day before an open rate starts is clear; ending on its start clashes", () => {
    const l = [e({ id: "o", validFrom: "2027-01-01" })];
    expect(findOverlap(l, { ...cand, validFrom: "2026-01-01", validTo: "2026-12-31" })).toBeUndefined();
    expect(findOverlap(l, { ...cand, validFrom: "2026-01-01", validTo: "2027-01-01" })?.id).toBe("o");
  });
  it("a candidate inside or around an existing range clashes", () => {
    const l = [e({ id: "a", validFrom: "2026-03-01", validTo: "2026-03-31" })];
    expect(findOverlap(l, { ...cand, validFrom: "2026-03-10", validTo: "2026-03-20" })?.id).toBe("a");
    expect(findOverlap(l, { ...cand, validFrom: "2026-02-01", validTo: "2026-04-30" })?.id).toBe("a");
    expect(findOverlap(l, { ...cand, validFrom: "2026-03-31", validTo: "2026-03-31" })?.id).toBe("a");
    expect(findOverlap(l, { ...cand, validFrom: "2026-02-28", validTo: "2026-02-28" })).toBeUndefined();
  });
  it("an edited entry still clashes with its neighbours", () => {
    const l = [e({ id: "a", validFrom: "2026-01-01", validTo: "2026-06-30" }), e({ id: "b", validFrom: "2026-07-01" })];
    expect(findOverlap(l, { ...cand, id: "a", validFrom: "2026-01-01", validTo: "2026-07-01" })?.id).toBe("b");
    expect(findOverlap(l, { ...cand, id: "a", validFrom: "2026-01-01", validTo: "2026-06-30" })).toBeUndefined();
  });
  it("an empty list never clashes", () => {
    expect(findOverlap([], { ...cand, validFrom: "2026-01-01" })).toBeUndefined();
  });
});

describe("priceStatus", () => {
  it("a single-day rate is active on its day, scheduled before and ended after", () => {
    const p = { validFrom: "2026-12-10", validTo: "2026-12-10" };
    expect(priceStatus(p, "2026-12-09")).toBe("scheduled");
    expect(priceStatus(p, "2026-12-10")).toBe("active");
    expect(priceStatus(p, "2026-12-11")).toBe("expired");
  });
  it("crosses the year end cleanly", () => {
    const p = { validFrom: "2026-01-01", validTo: "2026-12-31" };
    expect(priceStatus(p, "2025-12-31")).toBe("scheduled");
    expect(priceStatus(p, "2026-12-31")).toBe("active");
    expect(priceStatus(p, "2027-01-01")).toBe("expired");
  });
  it("ending a rate today (validTo = today) keeps it active today", () => {
    expect(priceStatus({ validFrom: "2026-01-01", validTo: "2026-12-10" }, "2026-12-10")).toBe("active");
  });
  it("an open rate starting tomorrow is scheduled", () => {
    expect(priceStatus({ validFrom: "2026-12-11" }, "2026-12-10")).toBe("scheduled");
  });
});

describe("price list schemas", () => {
  const ok = { supplierId: "s", materialId: "m", rate: 1, currency: "INR", validFrom: "2026-01-01" };
  it("accepts a decimal rate and a same-day range", () => {
    expect(PriceListInputSchema.safeParse({ ...ok, rate: 7.85 }).success).toBe(true);
    expect(PriceListInputSchema.safeParse({ ...ok, validTo: "2026-01-01" }).success).toBe(true);
  });
  it("refuses a negative or NaN rate", () => {
    expect(PriceListInputSchema.safeParse({ ...ok, rate: -1 }).success).toBe(false);
    expect(PriceListInputSchema.safeParse({ ...ok, rate: NaN }).success).toBe(false);
  });
  it("refuses a minQty of 0 or below", () => {
    expect(PriceListInputSchema.safeParse({ ...ok, minQty: 0 }).success).toBe(false);
    expect(PriceListInputSchema.safeParse({ ...ok, minQty: -5 }).success).toBe(false);
    expect(PriceListInputSchema.safeParse({ ...ok, minQty: 0.5 }).success).toBe(true);
  });
  it.each(["2026-1-01", "01-01-2026", "2026/01/01", "", "2026-01-01T00:00"])("refuses the date %j", (d) => {
    expect(PriceListInputSchema.safeParse({ ...ok, validFrom: d }).success).toBe(false);
  });
  it("points the end-before-start error at validTo", () => {
    const r = PriceListInputSchema.safeParse({ ...ok, validFrom: "2026-01-02", validTo: "2026-01-01" });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0].path).toEqual(["validTo"]);
  });
  it("the stored schema applies the same end-after-start rule", () => {
    expect(PriceListSchema.safeParse({ ...ok, id: "x", createdAt: "x", updatedAt: "x", validTo: "2025-12-31" }).success).toBe(false);
  });
  it("an empty supplier or material is refused", () => {
    expect(PriceListInputSchema.safeParse({ ...ok, supplierId: "" }).success).toBe(false);
    expect(PriceListInputSchema.safeParse({ ...ok, materialId: "" }).success).toBe(false);
  });
});
