import { describe, expect, it } from "vitest";

import { depositDue, quarterOf, type Tds, TdsSchema, tdsFor, type TdsSectionCode } from "./tds";

const today = "2026-12-22";
type Args = Parameters<typeof tdsFor>[0];
const supplier = (tdsSection: TdsSectionCode, pan: string | null = "ABCCE1234F") => ({ name: "Kavya", country: "India", pan: pan ?? undefined, tdsSection });
const bill = (id: string, base: number, date = "2026-11-28", tds?: Tds) => ({ id, date, base, ...(tds ? { tds } : {}) });
const run = (s: Args["supplier"], base: number, earlier: Args["earlier"] = [], date = "2026-11-28") =>
  tdsFor({ supplier: s, companyId: "co-in", doc: bill("new", base, date), earlier, today })!;
const c194 = supplier("194C");
/** A record as if an earlier document was deducted on its own. */
const deducted = (amount: number, caughtUp: string[] = []): Tds => ({
  section: "194C", pct: 2, base: amount * 50, taxedBase: amount * 50, amount, caughtUp, deductedOn: "2026-11-01", note: "x",
});

describe("tdsFor edges: who", () => {
  it("returns undefined for co-sg, a non-Indian supplier and no section; a record with amount 0 otherwise", () => {
    const base = { doc: bill("new", 10), earlier: [], today };
    expect(tdsFor({ ...base, supplier: c194, companyId: "co-sg" })).toBeUndefined();
    expect(tdsFor({ ...base, supplier: { ...c194, country: "Italy" }, companyId: "co-in" })).toBeUndefined();
    expect(tdsFor({ ...base, supplier: { name: "Kavya", country: "India", pan: "ABCCE1234F" }, companyId: "co-in" })).toBeUndefined();
    expect(tdsFor({ ...base, supplier: c194, companyId: "co-in" })).toMatchObject({ amount: 0, taxedBase: 0, caughtUp: [], deductedOn: today });
  });
});

describe("tdsFor edges: 194C thresholds", () => {
  it("FY total exactly 1,00,000 deducts nothing; 1,00,001 takes the earlier bill in (k = 1, singular)", () => {
    expect(run(c194, 30000, [bill("e", 70000)])).toMatchObject({
      taxedBase: 0,
      amount: 0,
      caughtUp: [],
      note: "194C: ₹30,000 in one bill and ₹1,00,000 this year are under ₹30,000 and ₹1,00,000; nothing deducted.",
    });
    expect(run(c194, 30001, [bill("e", 70000)])).toMatchObject({
      taxedBase: 100001,
      amount: 2000,
      caughtUp: ["e"],
      note: "194C at 2 %: Kavya has ₹1,00,001 this year, over ₹1,00,000; 1 earlier bill taken in.",
    });
  });

  it("ruling 1: a bill over 30,000 with nothing caught up keeps the one-bill sentence even over the yearly limit", () => {
    expect(run(c194, 40000, [bill("a", 70000, "2026-10-01", deducted(1400))])).toMatchObject({
      taxedBase: 40000,
      amount: 800,
      caughtUp: [],
      note: "194C at 2 %: ₹40,000 is over ₹30,000 in one bill.",
    });
  });

  it("ruling 1: a bill over 30,000 that catches up uses the yearly sentence", () => {
    expect(run(c194, 40000, [bill("e", 70000)])).toMatchObject({
      taxedBase: 110000,
      amount: 2200,
      caughtUp: ["e"],
      note: "194C at 2 %: Kavya has ₹1,10,000 this year, over ₹1,00,000; 1 earlier bill taken in.",
    });
  });

  it("ruling 1 + 3: a bill of 30,000 over the yearly limit with nothing to catch up has no 'taken in' clause", () => {
    expect(run(c194, 30000, [bill("a", 80000, "2026-10-01", deducted(1600))])).toMatchObject({
      taxedBase: 30000,
      amount: 600,
      caughtUp: [],
      note: "194C at 2 %: Kavya has ₹1,10,000 this year, over ₹1,00,000.",
    });
  });
});

describe("tdsFor edges: catch-up", () => {
  it("an earlier document with tds amount 0 counts as undeducted", () => {
    const zero = { ...deducted(0), taxedBase: 0, base: 20000 };
    expect(run(c194, 90000, [bill("z", 20000, "2026-10-01", zero)])).toMatchObject({ taxedBase: 110000, caughtUp: ["z"] });
  });

  it("does not take a document that another document already caught up", () => {
    const earlier = [bill("b", 25000), bill("t", 80000, "2026-10-01", deducted(2100, ["b"])), bill("c", 5000)];
    expect(run(c194, 20000, earlier)).toMatchObject({
      taxedBase: 25000,
      amount: 500,
      caughtUp: ["c"],
      note: "194C at 2 %: Kavya has ₹1,30,000 this year, over ₹1,00,000; 1 earlier bill taken in.",
    });
  });

  it("ignores a 31 March bill for a 1 April document (FY 2526 vs 2627)", () => {
    expect(run(c194, 20000, [bill("old", 90000, "2026-03-31")], "2026-04-01")).toMatchObject({
      taxedBase: 0,
      caughtUp: [],
      note: "194C: ₹20,000 in one bill and ₹20,000 this year are under ₹30,000 and ₹1,00,000; nothing deducted.",
    });
  });

  it("counts a 1 April bill for a 31 March document of the same FY", () => {
    expect(run(c194, 20000, [bill("apr", 90000, "2026-04-01")], "2027-03-31")).toMatchObject({ taxedBase: 110000, caughtUp: ["apr"] });
  });
});

describe("tdsFor edges: 194J and 194Q", () => {
  it("194J has no one-bill rule: exactly 50,000 is 0, 50,001 is taxed", () => {
    const tech = supplier("194J-technical");
    expect(run(tech, 50000)).toMatchObject({ amount: 0, note: "194J: ₹50,000 this year is under ₹50,000; nothing deducted." });
    expect(run(tech, 50001)).toMatchObject({ pct: 2, taxedBase: 50001, amount: 1000, note: "194J at 2 %: Kavya has ₹50,001 this year, over ₹50,000." });
    expect(run(supplier("194J-professional", "ABCPE1234F"), 50001).pct).toBe(10);
  });

  it("194Q: an FY total of exactly 50,00,000 deducts nothing", () => {
    expect(run(supplier("194Q"), 1000000, [bill("e", 4000000)])).toMatchObject({
      taxedBase: 0,
      amount: 0,
      note: "194Q: ₹50,00,000 bought from Kavya this year, under ₹50,00,000; nothing deducted.",
    });
  });

  it("194Q taxes only the part over 50,00,000, capped at the base, with no catch-up", () => {
    expect(run(supplier("194Q"), 300000, [bill("e", 6000000)])).toMatchObject({
      taxedBase: 300000,
      amount: 300,
      caughtUp: [],
      note: "194Q at 0.1 %: Kavya has ₹63,00,000 this year; the ₹3,00,000 over ₹50,00,000 is taxed.",
    });
  });
});

describe("tdsFor edges: PAN and rounding", () => {
  it("uses the PAN's 4th letter: P and H give 1 %, C gives 2 %, also on the yearly path", () => {
    expect(run(supplier("194C", "ABCHE1234F"), 30001).amount).toBe(300);
    expect(run(supplier("194C", "ABCPE1234F"), 20000, [bill("e", 90000)])).toMatchObject({ pct: 1, amount: 1100 });
    expect(run(supplier("194C", "ABCCE1234F"), 30001).pct).toBe(2);
  });

  it("ruling 2: no PAN adds the prefix only when the amount is over 0", () => {
    const noPan = supplier("194C", null);
    expect(run(noPan, 30001)).toMatchObject({
      pct: 20,
      amount: 6000,
      note: "No PAN for Kavya, so 194C is deducted at 20 %. 194C at 20 %: ₹30,001 is over ₹30,000 in one bill.",
    });
    expect(run(noPan, 30000).note).toBe("194C: ₹30,000 in one bill and ₹30,000 this year are under ₹30,000 and ₹1,00,000; nothing deducted.");
    expect(run(supplier("194Q", null), 100).note).toBe("194Q: ₹100 bought from Kavya this year, under ₹50,00,000; nothing deducted.");
    expect(run(supplier("194Q", null), 1000, [bill("e", 5000000)])).toMatchObject({ pct: 5, amount: 50 });
  });

  it("rounds to whole rupees with Math.round: .5 goes up, .48 goes down", () => {
    expect(run(c194, 30025).amount).toBe(601);
    expect(run(c194, 30024).amount).toBe(600);
    expect(run(supplier("194Q"), 1500, [bill("e", 5000000)]).amount).toBe(2);
  });
});

describe("quarterOf and depositDue edges", () => {
  it("quarterOf at the FY and quarter boundaries", () => {
    expect(quarterOf("2027-03-31")).toEqual({ fy: "2627", q: 4, label: "Q4 2026-27 (Jan–Mar)" });
    expect(quarterOf("2026-04-01")).toEqual({ fy: "2627", q: 1, label: "Q1 2026-27 (Apr–Jun)" });
    expect(quarterOf("2026-03-31")).toEqual({ fy: "2526", q: 4, label: "Q4 2025-26 (Jan–Mar)" });
    expect([quarterOf("2026-06-30").q, quarterOf("2026-07-01").q, quarterOf("2026-09-30").q, quarterOf("2026-10-01").q]).toEqual([1, 2, 2, 3]);
  });

  it("depositDue: March is 30 April, December rolls the year, month-ends go to the 7th", () => {
    expect(depositDue("2027-03-01")).toBe("2027-04-30");
    expect(depositDue("2027-03-31")).toBe("2027-04-30");
    expect(depositDue("2026-12-31")).toBe("2027-01-07");
    expect(depositDue("2027-01-31")).toBe("2027-02-07");
    expect(depositDue("2027-02-28")).toBe("2027-03-07");
    expect(depositDue("2026-11-30")).toBe("2026-12-07");
    expect(depositDue("2026-04-30")).toBe("2026-05-07");
  });
});

describe("TdsSchema edges", () => {
  it("parses an amount-0 record from tdsFor and rejects a bad date, a fractional amount or an unknown section", () => {
    const rec = run(c194, 10);
    expect(TdsSchema.parse(rec)).toEqual(rec);
    expect(TdsSchema.safeParse({ ...rec, deductedOn: "22-12-2026" }).success).toBe(false);
    expect(TdsSchema.safeParse({ ...rec, deductedOn: "2026-13-01" }).success).toBe(false);
    expect(TdsSchema.safeParse({ ...rec, amount: 600.5 }).success).toBe(false);
    expect(TdsSchema.safeParse({ ...rec, section: "194H" }).success).toBe(false);
  });
});
