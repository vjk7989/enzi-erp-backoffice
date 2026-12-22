import { describe, expect, it } from "vitest";

import { STARTER_CHART } from "./books";
import { bookPeriods } from "./calendar";
import { comparePeriod, compareStatements, periodRange } from "./compare";
import type { Journal } from "./journal";

const periods = [...bookPeriods("co-in", 4, 2026), ...bookPeriods("co-sg", 4, 2025), ...bookPeriods("co-sg", 4, 2026)];
const today = "2026-12-22";

const sale = (date: string, amount: number): Journal => ({
  number: `JE-${date}`,
  companyId: "co-in",
  date,
  periodId: "p",
  source: "manual",
  memo: "",
  lines: [
    { account: "1100", debit: amount, credit: 0 },
    { account: "4000", debit: 0, credit: amount },
  ],
  by: "u",
  at: `${date}T05:00:00Z`,
});

describe("periodRange and comparePeriod", () => {
  it("gives the month, quarter and year that hold the anchor", () => {
    expect(periodRange(periods, "co-in", "month", today)).toEqual({ label: "2026-12", from: "2026-12-01", to: "2026-12-31" });
    expect(periodRange(periods, "co-in", "quarter", today)).toEqual({ label: "Q3 FY 2627", from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange(periods, "co-sg", "year", today)).toEqual({ label: "Fiscal year 2627", from: "2026-04-01", to: "2027-03-31" });
    expect(periodRange(periods, "co-in", "month", "2025-01-01")).toBeNull();
  });
  it("previous crosses the fiscal year; last year takes the same slot; a missing one is null", () => {
    expect(comparePeriod(periods, "co-sg", "month", "2026-04-15", "previous")?.label).toBe("2026-03");
    expect(comparePeriod(periods, "co-in", "month", "2026-04-15", "previous")).toBeNull();
    expect(comparePeriod(periods, "co-sg", "quarter", today, "last-year")).toEqual({ label: "Q3 FY 2526", from: "2025-10-01", to: "2025-12-31" });
    expect(comparePeriod(periods, "co-in", "year", today, "last-year")).toBeNull();
  });
});

describe("compareStatements", () => {
  const journals = [sale("2026-11-10", 200), sale("2026-12-10", 300)];
  const nov = { from: "2026-11-01", to: "2026-11-30" };
  const dec = { from: "2026-12-01", to: "2026-12-31" };

  it("works change, % and % of revenue; the balance sheet is as at the end and balances", () => {
    const c = compareStatements(journals, STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.revenue).toEqual({ current: 300, previous: 200, change: 100, changePct: 50, pctOfRevenue: 100 });
    expect(c.balanceSheet.assets).toEqual({ current: 500, previous: 200, change: 300, changePct: 150 });
    expect(c.balanceSheet.difference.current).toBe(0);
    expect(c.balanceSheet.difference.previous).toBe(0);
  });
  it("previous 0 and revenue 0 give null, never -0", () => {
    const c = compareStatements([], STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.result).toEqual({ current: 0, previous: 0, change: 0, changePct: null, pctOfRevenue: null });
    expect(Object.is(c.pnl.result.change, 0)).toBe(true);
  });
  it("a missing range gives null values", () => {
    const c = compareStatements(journals, STARTER_CHART, "co-in", dec, null);
    expect(c.balanceSheet.assets).toEqual({ current: 500, previous: null, change: null, changePct: null });
  });
});
