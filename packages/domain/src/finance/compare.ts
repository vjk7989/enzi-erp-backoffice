import { STARTER_CHART, type ChartAccount } from "./books";
import { trialBalance, type Journal } from "./journal";
import { balanceSheet, profitAndLoss, type BalanceSheet, type ProfitAndLoss } from "./statements";

export type CompareBasis = "month" | "quarter" | "year";
export type CompareWith = "previous" | "last-year";
export type CompareRange = { label: string; from: string; to: string };

type PeriodLike = { companyId: string; fiscalYear: number; start: string; end: string };

const two = (n: number) => String(n % 100).padStart(2, "0");

/** Every range of one basis for a company in start order; `slot` is its place in the fiscal year. */
function ranges(periods: readonly PeriodLike[], companyId: string, basis: CompareBasis) {
  const mine = periods.filter((p) => p.companyId === companyId).sort((a, b) => a.start.localeCompare(b.start));
  const size = basis === "month" ? 1 : basis === "quarter" ? 3 : 12;
  return [...new Set(mine.map((p) => p.fiscalYear))].flatMap((fiscalYear) => {
    const year = mine.filter((p) => p.fiscalYear === fiscalYear);
    const fy = `${two(fiscalYear)}${two(fiscalYear + 1)}`;
    return Array.from({ length: Math.ceil(year.length / size) }, (_, slot) => {
      const part = year.slice(slot * size, (slot + 1) * size);
      const from = part[0]!.start;
      const label = basis === "month" ? from.slice(0, 7) : basis === "quarter" ? `Q${slot + 1} FY ${fy}` : `Fiscal year ${fy}`;
      return { fiscalYear, slot, label, from, to: part[part.length - 1]!.end };
    });
  });
}

const plain = (r: CompareRange | undefined): CompareRange | null => (r ? { label: r.label, from: r.from, to: r.to } : null);

/** The month, quarter or fiscal year that holds `anchor` (YYYY-MM-DD); null when no period does. */
export function periodRange(periods: readonly PeriodLike[], companyId: string, basis: CompareBasis, anchor: string): CompareRange | null {
  return plain(ranges(periods, companyId, basis).find((r) => r.from <= anchor && anchor <= r.to));
}

/** The range to compare with: the one just before, or the same slot of the fiscal year before; null when there is none. */
export function comparePeriod(periods: readonly PeriodLike[], companyId: string, basis: CompareBasis, anchor: string, against: CompareWith): CompareRange | null {
  const all = ranges(periods, companyId, basis);
  const i = all.findIndex((r) => r.from <= anchor && anchor <= r.to);
  const cur = all[i];
  if (!cur) return null;
  return plain(against === "previous" ? all[i - 1] : all.find((r) => r.fiscalYear === cur.fiscalYear - 1 && r.slot === cur.slot));
}

export type CompareCell = { current: number | null; previous: number | null; change: number | null; changePct: number | null };
export type PnlCompareCell = CompareCell & { pctOfRevenue: number | null };
export type StatementComparison = {
  pnl: Record<keyof ProfitAndLoss, PnlCompareCell>;
  balanceSheet: Record<keyof BalanceSheet, CompareCell>;
};

const round1 = (n: number) => Math.round(n * 10) / 10 + 0; // never -0

function cell(current: number | null, previous: number | null): CompareCell {
  // Money is whole minor units; rounding also cleans the difference of two margin percentages.
  const change = current === null || previous === null ? null : round1(current - previous);
  const changePct = change === null || !previous ? null : round1((change / Math.abs(previous)) * 100);
  return { current, previous, change, changePct };
}

/** P&L of each range and the balance sheet as at its end, line by line with change and %. A null range gives null values. */
export function compareStatements(
  journals: readonly Journal[],
  chart: readonly ChartAccount[] = STARTER_CHART,
  companyId: string,
  cur: { from: string; to: string } | null,
  prev: { from: string; to: string } | null,
): StatementComparison {
  const pnlOf = (r: typeof cur) => (r ? profitAndLoss(trialBalance(journals, { companyId, ...r }, chart), chart) : null);
  const bsOf = (r: typeof cur) => {
    if (!r) return null;
    // Closing balances do not depend on `from`; the result to date takes them whole, as the books have no year-end close.
    const rows = trialBalance(journals, { companyId, from: r.to, to: r.to }, chart);
    return balanceSheet(rows, profitAndLoss(rows.map((x) => ({ ...x, opening: 0 })), chart).result, chart);
  };
  const [curPnl, prevPnl, curBs, prevBs] = [pnlOf(cur), pnlOf(prev), bsOf(cur), bsOf(prev)];
  const pnlCell = (key: keyof ProfitAndLoss): PnlCompareCell => {
    const current = curPnl?.[key] ?? null;
    const revenue = curPnl?.revenue;
    const pctOfRevenue = key === "marginPct" || current === null || !revenue ? null : round1((current / revenue) * 100);
    return { ...cell(current, prevPnl?.[key] ?? null), pctOfRevenue };
  };
  const bsCell = (key: keyof BalanceSheet) => cell(curBs?.[key] ?? null, prevBs?.[key] ?? null);
  return {
    pnl: {
      revenue: pnlCell("revenue"),
      cogs: pnlCell("cogs"),
      grossMargin: pnlCell("grossMargin"),
      marginPct: pnlCell("marginPct"),
      ppv: pnlCell("ppv"),
      expenses: pnlCell("expenses"),
      fxNet: pnlCell("fxNet"),
      otherIncome: pnlCell("otherIncome"),
      result: pnlCell("result"),
    },
    balanceSheet: {
      assets: bsCell("assets"),
      liabilities: bsCell("liabilities"),
      equity: bsCell("equity"),
      currentYearResult: bsCell("currentYearResult"),
      difference: bsCell("difference"),
    },
  };
}
