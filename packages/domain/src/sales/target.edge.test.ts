// E35.6 edge: progress and SalesTargetSchema at their limits. Amounts worked out by hand.
import { describe, expect, it } from "vitest";
import { progress, SalesTargetSchema } from "./target";

describe("progress (edges)", () => {
  it.each([
    ["nothing sold", 500_000, 0, 0, 500_000],
    ["one rupee short", 1000, 999, 99.9, 1],
    ["exactly reached", 1000, 1000, 100, 0],
    ["one rupee over", 1000, 1001, 100.1, 0],
    ["more returned than sold, beyond the target", 1000, -2500, -250, 3500],
    ["paise", 1000.5, 250.25, 25, 750.25], // 250.25 / 1000.50 = 25.012%
    ["rounds to one decimal", 300, 100, 33.3, 200],
    ["1,000 crore", 10_000_000_000, 1, 0, 9_999_999_999],
  ])("%s", (_, target, sold, pct, left) => {
    const p = progress(target, sold)!;
    expect(p.pct).toBeCloseTo(pct, 10);
    expect(p.left).toBe(left);
  });
});

describe("SalesTargetSchema (edges)", () => {
  const row = { id: "2028-02:W", createdAt: "x", updatedAt: "x", place: "W", month: "2028-02", amount: 0.01 };
  it("takes one paisa, a very large amount and both ends of the year", () => {
    for (const good of [{}, { amount: 1e12 }, { month: "2028-01" }, { month: "2028-12" }]) expect(SalesTargetSchema.safeParse({ ...row, ...good }).success, JSON.stringify(good)).toBe(true);
  });
  it.each([{ amount: -1 }, { amount: "500" }, { amount: Infinity }, { amount: null }, { amount: undefined }, { month: "2028-00" }, { month: "2028-2" }, { month: "2028-02-29" }, { month: "" }, { place: "" }, { place: "CN" }])("refuses %j", (bad) => {
    expect(SalesTargetSchema.safeParse({ ...row, ...bad }).success).toBe(false);
  });
});
