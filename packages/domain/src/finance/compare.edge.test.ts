// E22.1 edges (R1, R2): month/quarter/year ranges at their ends, previous and last-year across fiscal years and companies,
// change and % with zero and negative denominators, no -0, and the balance sheet as at `to` built the same way as the
// Balance sheet tab (TB from the earliest period start to `to`, result to date).
import { describe, expect, it } from "vitest";

import { STARTER_CHART } from "./books";
import { bookPeriods } from "./calendar";
import { comparePeriod, compareStatements, periodRange } from "./compare";
import { trialBalance, type Journal, type JournalLine } from "./journal";
import { balanceSheet, profitAndLoss } from "./statements";

const today = "2026-12-22";
const periods = [...bookPeriods("co-in", 4, 2026), ...bookPeriods("co-sg", 4, 2025), ...bookPeriods("co-sg", 4, 2026)];

const L = (account: string, debit: number, credit: number): JournalLine => ({ account, debit, credit });
let seq = 0;
const je = (date: string, lines: JournalLine[], companyId = "co-in"): Journal => ({
  number: `JE-${++seq}`,
  companyId,
  date,
  periodId: "p",
  source: "manual",
  memo: "",
  lines,
  by: "u",
  at: `${date}T05:00:00Z`,
});
const sale = (date: string, amount: number, companyId = "co-in") => je(date, [L("1100", amount, 0), L("4000", 0, amount)], companyId);

const dec = { from: "2026-12-01", to: "2026-12-31" };
const nov = { from: "2026-11-01", to: "2026-11-30" };

describe("R1 periodRange", () => {
  it("month: both ends of the fiscal year belong to their own month (co-in, April start)", () => {
    expect(periodRange(periods, "co-in", "month", "2026-04-01")).toEqual({ label: "2026-04", from: "2026-04-01", to: "2026-04-30" });
    expect(periodRange(periods, "co-in", "month", "2027-03-31")).toEqual({ label: "2027-03", from: "2027-03-01", to: "2027-03-31" });
    expect(periodRange(periods, "co-in", "month", "2027-04-01")).toBeNull();
    expect(periodRange(periods, "co-in", "month", "2026-03-31")).toBeNull();
  });

  it("quarter: periods 1-3, 4-6, 7-9, 10-12 in start order; Q3 FY 2627 is 2026-10-01..2026-12-31 at both edges", () => {
    expect(periodRange(periods, "co-in", "quarter", "2026-04-01")).toEqual({ label: "Q1 FY 2627", from: "2026-04-01", to: "2026-06-30" });
    expect(periodRange(periods, "co-in", "quarter", "2026-09-30")).toEqual({ label: "Q2 FY 2627", from: "2026-07-01", to: "2026-09-30" });
    expect(periodRange(periods, "co-in", "quarter", "2026-10-01")).toEqual({ label: "Q3 FY 2627", from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange(periods, "co-in", "quarter", "2026-12-31")).toEqual({ label: "Q3 FY 2627", from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange(periods, "co-in", "quarter", "2027-01-01")).toEqual({ label: "Q4 FY 2627", from: "2027-01-01", to: "2027-03-31" });
  });

  it("year: the fiscal year for each company; co-sg FY 2526 is its own year", () => {
    expect(periodRange(periods, "co-in", "year", today)).toEqual({ label: "Fiscal year 2627", from: "2026-04-01", to: "2027-03-31" });
    expect(periodRange(periods, "co-sg", "year", "2026-03-31")).toEqual({ label: "Fiscal year 2526", from: "2025-04-01", to: "2026-03-31" });
  });

  it("quarters follow the company's fiscal start, not the calendar (January start)", () => {
    const jan = bookPeriods("co-sg", 1, 2026);
    expect(periodRange(jan, "co-sg", "quarter", "2026-12-22")).toMatchObject({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange(jan, "co-sg", "quarter", "2026-03-31")).toMatchObject({ from: "2026-01-01", to: "2026-03-31" });
  });

  it("null when there is no period: empty list, unknown company, empty anchor", () => {
    expect(periodRange([], "co-in", "month", today)).toBeNull();
    expect(periodRange(periods, "co-xx", "year", today)).toBeNull();
    expect(periodRange(periods, "co-in", "quarter", "")).toBeNull();
  });
});

describe("R1 comparePeriod", () => {
  it("previous of April is March of the year before, across the fiscal year, for each basis", () => {
    expect(comparePeriod(periods, "co-sg", "month", "2026-04-01", "previous")).toEqual({ label: "2026-03", from: "2026-03-01", to: "2026-03-31" });
    expect(comparePeriod(periods, "co-sg", "quarter", "2026-04-01", "previous")).toEqual({ label: "Q4 FY 2526", from: "2026-01-01", to: "2026-03-31" });
    expect(comparePeriod(periods, "co-sg", "year", today, "previous")).toEqual({ label: "Fiscal year 2526", from: "2025-04-01", to: "2026-03-31" });
    expect(comparePeriod(periods, "co-in", "month", "2026-12-22", "previous")).toEqual({ label: "2026-11", from: "2026-11-01", to: "2026-11-30" });
  });

  it("previous is null when nothing comes before; another company's earlier year does not count", () => {
    expect(comparePeriod(periods, "co-in", "month", "2026-04-30", "previous")).toBeNull();
    expect(comparePeriod(periods, "co-in", "quarter", "2026-05-15", "previous")).toBeNull();
    expect(comparePeriod(periods, "co-sg", "month", "2025-04-01", "previous")).toBeNull();
  });

  it("last-year takes the same slot of FY − 1, or null when there is no earlier FY or no anchor period", () => {
    expect(comparePeriod(periods, "co-sg", "month", today, "last-year")).toEqual({ label: "2025-12", from: "2025-12-01", to: "2025-12-31" });
    expect(comparePeriod(periods, "co-sg", "year", today, "last-year")).toEqual({ label: "Fiscal year 2526", from: "2025-04-01", to: "2026-03-31" });
    expect(comparePeriod(periods, "co-in", "month", today, "last-year")).toBeNull();
    expect(comparePeriod(periods, "co-in", "quarter", today, "last-year")).toBeNull();
    expect(comparePeriod(periods, "co-in", "month", "2030-01-01", "previous")).toBeNull();
    expect(comparePeriod([], "co-in", "month", today, "last-year")).toBeNull();
  });
});

describe("R2 compareStatements", () => {
  it("a fall gives a negative change and %; % is one decimal", () => {
    const c = compareStatements([sale("2026-11-10", 300), sale("2026-12-10", 100)], STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.revenue).toMatchObject({ current: 100, previous: 300, change: -200, changePct: -66.7 });
  });

  it("% is worked over |previous|, so a loss turning into a profit is a positive %", () => {
    const js = [je("2026-11-05", [L("6100", 100, 0), L("1100", 0, 100)]), sale("2026-12-05", 50)];
    const c = compareStatements(js, STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.result).toMatchObject({ current: 50, previous: -100, change: 150, changePct: 150 });
  });

  it("previous = 0 gives changePct null but still a change", () => {
    const c = compareStatements([sale("2026-12-10", 400)], STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.revenue).toEqual({ current: 400, previous: 0, change: 400, changePct: null, pctOfRevenue: 100 });
  });

  it("% of revenue for each P&L line; never for margin %; null for every line when revenue is 0", () => {
    const js = [je("2026-12-05", [L("1100", 1000, 0), L("4000", 0, 1000)]), je("2026-12-05", [L("5000", 400, 0), L("1300", 0, 400)])];
    const c = compareStatements(js, STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.cogs.pctOfRevenue).toBe(40);
    expect(c.pnl.grossMargin.pctOfRevenue).toBe(60);
    expect(c.pnl.marginPct).toMatchObject({ current: 60, previous: null, change: null, pctOfRevenue: null });

    const noRevenue = compareStatements([je("2026-12-05", [L("6100", 70, 0), L("1100", 0, 70)])], STARTER_CHART, "co-in", dec, nov);
    for (const k of Object.keys(noRevenue.pnl) as (keyof typeof noRevenue.pnl)[]) expect(noRevenue.pnl[k].pctOfRevenue).toBeNull();
    expect(noRevenue.pnl.expenses).toMatchObject({ current: 70, previous: 0, change: 70, changePct: null });
  });

  it("never -0: equal values, a tiny fall that rounds to 0 %, and an empty book", () => {
    const same = compareStatements([sale("2026-11-10", 500), sale("2026-12-10", 500)], STARTER_CHART, "co-in", dec, nov);
    expect(Object.is(same.pnl.revenue.change, 0)).toBe(true);
    expect(Object.is(same.pnl.revenue.changePct, 0)).toBe(true);
    expect(Object.is(same.pnl.marginPct.change, 0)).toBe(true);

    const tiny = compareStatements([sale("2026-11-10", 1_000_000), sale("2026-12-10", 999_999)], STARTER_CHART, "co-in", dec, nov);
    expect(tiny.pnl.revenue.change).toBe(-1);
    expect(Object.is(tiny.pnl.revenue.changePct, 0)).toBe(true);

    const empty = compareStatements([], STARTER_CHART, "co-in", dec, nov);
    for (const c of [...Object.values(empty.pnl), ...Object.values(empty.balanceSheet)]) {
      for (const v of [c.current, c.previous, c.change, c.changePct]) if (v !== null) expect(Object.is(v, -0)).toBe(false);
    }
  });

  it("range ends are inclusive for the P&L; the day before `from` and the day after `to` are left out", () => {
    const js = [sale("2026-11-30", 1), sale("2026-12-01", 10), sale("2026-12-31", 100), sale("2027-01-01", 1000)];
    const c = compareStatements(js, STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.revenue.current).toBe(110);
    expect(c.pnl.revenue.previous).toBe(1);
  });

  it("only the chosen company counts", () => {
    const c = compareStatements([sale("2026-12-10", 100), sale("2026-12-10", 9999, "co-sg")], STARTER_CHART, "co-in", dec, nov);
    expect(c.pnl.revenue.current).toBe(100);
    expect(c.balanceSheet.assets.current).toBe(100);
  });

  it("a null range gives null on that side for every line", () => {
    const c = compareStatements([sale("2026-12-10", 100)], STARTER_CHART, "co-in", null, nov);
    expect(c.pnl.revenue).toEqual({ current: null, previous: 0, change: null, changePct: null, pctOfRevenue: null });
    expect(c.balanceSheet.difference).toEqual({ current: null, previous: 0, change: null, changePct: null });
    const both = compareStatements([], STARTER_CHART, "co-in", null, null);
    expect(both.balanceSheet.assets).toEqual({ current: null, previous: null, change: null, changePct: null });
  });

  describe("balance sheet as at `to` (R2: TB from the earliest period start to `to`, result to date)", () => {
    // Activity in FY 2526 (an earlier fiscal year), in earlier months of FY 2627, before the first period, and after `to`.
    const books: Journal[] = [
      je("2025-01-15", [L("1100", 5000, 0), L("3000", 0, 5000)], "co-sg"), // before the earliest period start
      je("2025-06-01", [L("1300", 2000, 0), L("2000", 0, 2000)], "co-sg"), // buy on credit, FY 2526
      sale("2025-07-10", 900, "co-sg"),
      je("2025-07-10", [L("5000", 600, 0), L("1300", 0, 600)], "co-sg"),
      je("2026-02-20", [L("6100", 50, 0), L("1100", 0, 50)], "co-sg"),
      je("2026-08-01", [L("2000", 1500, 0), L("1100", 0, 1500)], "co-sg"), // pay the supplier, FY 2627
      sale("2026-11-15", 300, "co-sg"),
      je("2026-11-15", [L("5000", 200, 0), L("1300", 0, 200)], "co-sg"),
      sale("2026-12-31", 400, "co-sg"), // on `to`
      sale("2027-01-02", 7777, "co-sg"), // after `to`: left out
    ];
    const asAt = (to: string) => {
      const from = periods.filter((p) => p.companyId === "co-sg").map((p) => p.start).sort()[0]!;
      const rows = trialBalance(books, { companyId: "co-sg", from, to }, STARTER_CHART);
      return balanceSheet(rows, profitAndLoss(rows.map((r) => ({ ...r, opening: 0 })), STARTER_CHART).result, STARTER_CHART);
    };

    it("each BS line equals the Balance sheet tab's figure at `to`, current and previous", () => {
      const c = compareStatements(books, STARTER_CHART, "co-sg", dec, nov);
      const cur = asAt(dec.to);
      const prev = asAt(nov.to);
      for (const k of ["assets", "liabilities", "equity", "currentYearResult", "difference"] as const) {
        expect(c.balanceSheet[k].current, `current ${k}`).toBe(cur[k]);
        expect(c.balanceSheet[k].previous, `previous ${k}`).toBe(prev[k]);
      }
      expect(cur).toEqual({ assets: 6250, liabilities: 500, equity: 5000, currentYearResult: 750, difference: 0 });
    });

    it("quarter vs same quarter last year: the earlier BS is as at its own end, with all activity before it", () => {
      const q = periodRange(periods, "co-sg", "quarter", today)!;
      const ly = comparePeriod(periods, "co-sg", "quarter", today, "last-year")!;
      const c = compareStatements(books, STARTER_CHART, "co-sg", q, ly);
      expect(c.balanceSheet.assets.previous).toBe(asAt(ly.to).assets);
      expect(c.balanceSheet.equity.previous).toBe(5000);
      expect(c.balanceSheet.currentYearResult.previous).toBe(300);
      expect(c.balanceSheet.difference).toMatchObject({ current: 0, previous: 0, change: 0, changePct: null });
    });
  });
});
