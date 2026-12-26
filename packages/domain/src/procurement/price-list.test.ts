import { describe, expect, it } from "vitest";
import { agreedRate, findOverlap, PriceListInputSchema, priceStatus, supplierMoq, type PriceListEntry } from "./price-list";

const e = (o: Partial<PriceListEntry> & { id: string }): PriceListEntry => ({
  createdAt: "x", updatedAt: "x", supplierId: "s1", materialId: "m1", rate: 100, currency: "INR", validFrom: "2026-01-01", ...o,
});

describe("agreedRate", () => {
  const lists = [e({ id: "a", rate: 100, validFrom: "2026-01-01", validTo: "2026-06-30" }), e({ id: "b", rate: 110, validFrom: "2026-07-01" })];
  it("includes both boundary days", () => {
    expect(agreedRate(lists, "s1", "m1", "2026-01-01")?.id).toBe("a");
    expect(agreedRate(lists, "s1", "m1", "2026-06-30")?.id).toBe("a");
    expect(agreedRate(lists, "s1", "m1", "2026-07-01")?.id).toBe("b");
  });
  it("is null before the first start", () => expect(agreedRate(lists, "s1", "m1", "2025-12-31")).toBeNull());
  it("is null after an expired list", () => expect(agreedRate([lists[0]], "s1", "m1", "2026-07-01")).toBeNull());
  it("is null for another supplier or material", () => {
    expect(agreedRate(lists, "s2", "m1", "2026-02-01")).toBeNull();
    expect(agreedRate(lists, "s1", "m2", "2026-02-01")).toBeNull();
  });
  it("the latest validFrom wins when entries overlap", () => {
    const o = [e({ id: "old", rate: 90, validFrom: "2026-01-01" }), e({ id: "new", rate: 95, validFrom: "2026-03-01" })];
    expect(agreedRate(o, "s1", "m1", "2026-04-01")?.id).toBe("new");
    expect(agreedRate(o, "s1", "m1", "2026-02-01")?.id).toBe("old");
  });
  it("respects minQty tiers", () => {
    const t = [e({ id: "base", rate: 100 }), e({ id: "t100", rate: 90, minQty: 100 }), e({ id: "t500", rate: 80, minQty: 500 })];
    expect(agreedRate(t, "s1", "m1", "2026-02-01", 99)?.id).toBe("base");
    expect(agreedRate(t, "s1", "m1", "2026-02-01", 100)?.id).toBe("t100");
    expect(agreedRate(t, "s1", "m1", "2026-02-01", 499)?.id).toBe("t100");
    expect(agreedRate(t, "s1", "m1", "2026-02-01", 500)?.id).toBe("t500");
  });
  it("without a quantity only entries with no minimum apply", () => {
    expect(agreedRate([e({ id: "t", minQty: 10 })], "s1", "m1", "2026-02-01")).toBeNull();
    expect(agreedRate([e({ id: "t", minQty: 10 }), e({ id: "b" })], "s1", "m1", "2026-02-01")?.id).toBe("b");
  });
  it("is null for an empty list", () => expect(agreedRate([], "s1", "m1", "2026-02-01")).toBeNull());
});

describe("findOverlap", () => {
  const existing = [e({ id: "a", validFrom: "2026-01-01", validTo: "2026-06-30" })];
  const cand = { supplierId: "s1", materialId: "m1" };
  it("finds a clash and touches on the boundary day", () => {
    expect(findOverlap(existing, { ...cand, validFrom: "2026-06-30" })?.id).toBe("a");
    expect(findOverlap(existing, { ...cand, validFrom: "2026-07-01" })).toBeUndefined();
    expect(findOverlap(existing, { ...cand, validFrom: "2025-01-01", validTo: "2026-01-01" })?.id).toBe("a");
    expect(findOverlap(existing, { ...cand, validFrom: "2025-01-01", validTo: "2025-12-31" })).toBeUndefined();
  });
  it("an open-ended entry clashes with anything after its start", () => {
    expect(findOverlap([e({ id: "o" })], { ...cand, validFrom: "2030-01-01" })?.id).toBe("o");
  });
  it("different minQty, supplier or material never clash", () => {
    expect(findOverlap(existing, { ...cand, validFrom: "2026-02-01", minQty: 50 })).toBeUndefined();
    expect(findOverlap(existing, { ...cand, supplierId: "s2", validFrom: "2026-02-01" })).toBeUndefined();
    expect(findOverlap(existing, { ...cand, materialId: "m2", validFrom: "2026-02-01" })).toBeUndefined();
  });
  it("ignores the entry being edited", () => {
    expect(findOverlap(existing, { ...cand, id: "a", validFrom: "2026-02-01" })).toBeUndefined();
  });
});

describe("PriceListInputSchema", () => {
  const ok = { supplierId: "s", materialId: "m", rate: 1, currency: "INR", validFrom: "2026-01-01" };
  it("rejects an end before the start and a zero rate", () => {
    expect(PriceListInputSchema.safeParse(ok).success).toBe(true);
    expect(PriceListInputSchema.safeParse({ ...ok, validTo: "2025-12-31" }).success).toBe(false);
    expect(PriceListInputSchema.safeParse({ ...ok, rate: 0 }).success).toBe(false);
  });
});

describe("priceStatus", () => {
  const p = { validFrom: "2026-03-01", validTo: "2026-03-31" };
  it("is scheduled, active (both boundary days) or expired", () => {
    expect(priceStatus(p, "2026-02-28")).toBe("scheduled");
    expect(priceStatus(p, "2026-03-01")).toBe("active");
    expect(priceStatus(p, "2026-03-31")).toBe("active");
    expect(priceStatus(p, "2026-04-01")).toBe("expired");
    expect(priceStatus({ validFrom: "2026-03-01" }, "2030-01-01")).toBe("active");
  });
});

describe("supplierMoq", () => {
  const row = (o: Partial<PriceListEntry>): PriceListEntry => ({ id: "p", createdAt: "x", updatedAt: "x", supplierId: "s", materialId: "m", rate: 1, currency: "INR", validFrom: "2026-01-01", ...o });
  it("takes the largest among the rows in force, ignoring expired and future ones", () => {
    const rows = [row({ moq: 300 }), row({ moq: 500, minQty: 1000 }), row({ moq: 900, validTo: "2026-05-31" }), row({ moq: 800, validFrom: "2026-07-01" }), row({ moq: 700, supplierId: "other" })];
    expect(supplierMoq(rows, "s", "m", "2026-06-15")).toBe(500);
  });
  it("is undefined when no row in force has one", () => expect(supplierMoq([row({}), row({ moq: 9, validTo: "2026-01-31" })], "s", "m", "2026-06-15")).toBeUndefined());
});
