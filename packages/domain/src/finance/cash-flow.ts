import { STARTER_CHART, type AccountSubType, type ChartAccount } from "./books";
import type { TrialRow } from "./journal";
import { profitAndLoss } from "./statements";

/** Indirect cash flow in minor units; every line is the effect on cash (positive brings cash in). */
export type CashFlow = {
  result: number;
  receivable: number;
  inventory: number;
  currentAsset: number;
  payable: number;
  tax: number;
  currentLiability: number;
  /** Codes not in the chart that the result does not already count. */
  unclassified: number;
  operating: number;
  fixedAsset: number;
  investing: number;
  longTermLiability: number;
  equity: number;
  financing: number;
  net: number;
  openingCash: number;
  closingCash: number;
  /** Opening cash plus net less closing cash; 0 on balanced books. */
  difference: number;
};

const z = (n: number) => n + 0; // never -0

/** Cash flow of one range from its trial balance rows, by chart sub-type (ADR-215). Cash is sub-type `cash`. */
export function cashFlow(rows: readonly TrialRow[], chart: readonly ChartAccount[] = STARTER_CHART): CashFlow {
  const accountOf = (code: string) => chart.find((c) => c.code === code);
  const move = (list: readonly TrialRow[]) => list.reduce((n, r) => n + (r.closing - r.opening), 0);
  const of = (subType: AccountSubType) => rows.filter((r) => accountOf(r.code)?.subType === subType);
  const unknown = rows.filter((r) => !accountOf(r.code));

  const result = profitAndLoss(rows, chart).result;
  // Assets grow on the debit side and use cash; liabilities and equity grow on the credit side and bring it in.
  const receivable = z(-move(of("receivable")));
  const inventory = z(-move(of("inventory")));
  const currentAsset = z(-move(of("current-asset")));
  const payable = z(move(of("payable")));
  const tax = z(move(of("tax")));
  const currentLiability = z(move(of("current-liability")));
  // Unknown codes are read on the debit side; `profitAndLoss` already counts some of them (6000-6899) in the result.
  const unclassified = z(-move(unknown) - profitAndLoss(unknown, chart).result);
  const operating = z(result + receivable + inventory + currentAsset + payable + tax + currentLiability + unclassified);
  const fixedAsset = z(-move(of("fixed-asset")));
  const investing = fixedAsset;
  const longTermLiability = z(move(of("long-term-liability")));
  const equity = z(move(of("equity")));
  const financing = z(longTermLiability + equity);
  const net = z(operating + investing + financing);
  const openingCash = z(of("cash").reduce((n, r) => n + r.opening, 0));
  const closingCash = z(of("cash").reduce((n, r) => n + r.closing, 0));
  return {
    result,
    receivable,
    inventory,
    currentAsset,
    payable,
    tax,
    currentLiability,
    unclassified,
    operating,
    fixedAsset,
    investing,
    longTermLiability,
    equity,
    financing,
    net,
    openingCash,
    closingCash,
    difference: z(openingCash + net - closingCash),
  };
}
