import { describe, expect, it } from "vitest";

import { depositDue, quarterOf, TdsSchema, tdsFor, type TdsSectionCode } from "./tds";

const today = "2026-12-22";
const kavya = { name: "Kavya", country: "India", pan: "ABCCE1234F", tdsSection: "194C" as TdsSectionCode };
const bill = (id: string, base: number, date = "2026-11-28") => ({ id, date, base });
const run = (base: number, earlier: Parameters<typeof tdsFor>[0]["earlier"] = [], supplier: Parameters<typeof tdsFor>[0]["supplier"] = kavya) =>
  tdsFor({ supplier, companyId: "co-in", doc: bill("new", base), earlier, today })!;
const taxed = (id: string, base: number) => ({ ...bill(id, base), tds: run(base) });

describe("tdsFor", () => {
  it("applies only to an Indian supplier with a section, in co-in", () => {
    const args = { doc: bill("new", 252000), earlier: [], today };
    expect(tdsFor({ ...args, supplier: kavya, companyId: "co-sg" })).toBeUndefined();
    expect(tdsFor({ ...args, supplier: { ...kavya, country: "Singapore" }, companyId: "co-in" })).toBeUndefined();
    expect(tdsFor({ ...args, supplier: { ...kavya, tdsSection: undefined }, companyId: "co-in" })).toBeUndefined();
  });

  it("taxes one large bill by the PAN's 4th letter", () => {
    expect(run(252000)).toMatchObject({ pct: 2, amount: 5040, deductedOn: today, note: "194C at 2 %: ₹2,52,000 is over ₹30,000 in one bill." });
    for (const pan of ["ABCPE1234F", "ABCHE1234F"]) expect(run(252000, [], { ...kavya, pan }).pct).toBe(1);
  });

  it("starts above 30,000 in one bill", () => {
    expect(run(30000)).toMatchObject({
      amount: 0,
      note: "194C: ₹30,000 in one bill and ₹30,000 this year are under ₹30,000 and ₹1,00,000; nothing deducted.",
    });
    expect(run(30001).amount).toBe(600);
  });

  it("never deducts more than the bill's own value", () => {
    const earlier = [bill("a", 29000), bill("b", 29000), bill("c", 29000)];
    expect(run(14000, earlier, { ...kavya, pan: undefined })).toMatchObject({
      taxedBase: 101000,
      amount: 14000,
      caughtUp: ["a", "b", "c"],
      note: "No PAN for Kavya, so 194C is deducted at 20 %. 194C at 20 %: Kavya has ₹1,01,000 this year, over ₹1,00,000; 3 earlier bills taken in. Capped at this bill's value; ₹6,200 not deducted.",
    });
  });

  it("catches up undeducted bills of the same year once", () => {
    const earlier = [taxed("a", 40000), bill("b", 25000), bill("c", 20000), bill("old", 90000, "2026-03-31")];
    const first = run(20000, earlier);
    expect(first).toMatchObject({
      taxedBase: 65000,
      amount: 1300,
      caughtUp: ["b", "c"],
      note: "194C at 2 %: Kavya has ₹1,05,000 this year, over ₹1,00,000; 2 earlier bills taken in.",
    });
    expect(run(10000, [...earlier, { ...bill("d", 20000), tds: first }])).toMatchObject({ taxedBase: 10000, caughtUp: [] });
    expect(run(20000, [bill("first-day", 90000, "2026-04-01")]).caughtUp).toEqual(["first-day"]);
  });

  it("says bill for one caught-up bill", () => {
    expect(run(20000, [bill("a", 90000)]).note).toBe("194C at 2 %: Kavya has ₹1,10,000 this year, over ₹1,00,000; 1 earlier bill taken in.");
  });

  it("taxes only the part over 50 lakh under 194Q", () => {
    const goods = { ...kavya, tdsSection: "194Q" as const };
    expect(run(200000, [bill("a", 4900000)], goods)).toMatchObject({
      taxedBase: 100000,
      amount: 100,
      caughtUp: [],
      note: "194Q at 0.1 %: Kavya has ₹51,00,000 this year; the ₹1,00,000 over ₹50,00,000 is taxed.",
    });
    expect(run(200000, [], goods)).toMatchObject({ amount: 0, note: "194Q: ₹2,00,000 bought from Kavya this year, under ₹50,00,000; nothing deducted." });
  });

  it("uses the no-PAN rate and says so", () => {
    const none = { ...kavya, pan: undefined };
    expect(run(40000, [], none)).toMatchObject({ pct: 20, amount: 8000 });
    expect(run(40000, [], none).note).toBe("No PAN for Kavya, so 194C is deducted at 20 %. 194C at 20 %: ₹40,000 is over ₹30,000 in one bill.");
    expect(run(200000, [bill("a", 4900000)], { ...none, tdsSection: "194Q" })).toMatchObject({ pct: 5, amount: 5000 });
  });

  it("adds no PAN prefix when nothing is deducted", () => {
    expect(run(20000, [], { ...kavya, pan: undefined }).note).toMatch(/^194C: .*nothing deducted\.$/);
  });

  it("taxes 194J once the year is over 50,000", () => {
    const fees = { ...kavya, tdsSection: "194J-professional" as const };
    expect(run(50000, [], fees)).toMatchObject({ amount: 0, note: "194J: ₹50,000 this year is under ₹50,000; nothing deducted." });
    expect(run(50001, [], fees)).toMatchObject({ pct: 10, amount: 5000 });
  });

  it("builds a record the schema accepts", () => {
    expect(TdsSchema.parse(run(252000))).toEqual(run(252000));
  });
});

describe("dates", () => {
  it("names the quarter", () => {
    expect(quarterOf("2026-12-22")).toEqual({ fy: "2627", q: 3, label: "Q3 2026-27 (Oct–Dec)" });
    expect([quarterOf("2026-04-01").q, quarterOf("2027-03-31").q]).toEqual([1, 4]);
  });

  it("gives the deposit date", () => {
    expect(depositDue("2026-12-22")).toBe("2027-01-07");
    expect(depositDue("2027-03-15")).toBe("2027-04-30");
    expect(depositDue("2026-09-30")).toBe("2026-10-07");
  });
});
