import { STARTER_CHART, type ChartAccount } from "./books";
import type { Journal } from "./journal";

export type LedgerRow = {
  date: string;
  number: string;
  memo: string;
  source: Journal["source"];
  debit: number;
  credit: number;
  balance: number;
};

export type Ledger = { opening: number; rows: LedgerRow[]; closing: number };

/**
 * One account: balance before `from`, one row per line from..to in date then number order, balance at `to`.
 * Balances are on the account's normal side (debit for a code the chart does not have), so `closing` matches `trialBalance`.
 * `from > to` gives an empty ledger.
 */
export function generalLedger(
  journals: readonly Journal[],
  chart: readonly ChartAccount[] = STARTER_CHART,
  { companyId, account, from, to }: { companyId: string; account: string; from: string; to: string },
): Ledger {
  if (from > to) return { opening: 0, rows: [], closing: 0 };
  const c = chart.find((x) => x.code === account);
  const sign = !c || c.normal === "debit" ? 1 : -1;
  const mine = journals
    .filter((j) => j.companyId === companyId && j.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
  let opening = 0;
  let balance = 0;
  const rows: LedgerRow[] = [];
  for (const j of mine) {
    for (const l of j.lines) {
      if (l.account !== account) continue;
      balance += sign * (l.debit - l.credit);
      if (j.date < from) opening = balance;
      else rows.push({ date: j.date, number: j.number, memo: j.memo, source: j.source, debit: l.debit, credit: l.credit, balance });
    }
  }
  return { opening, rows, closing: balance };
}
