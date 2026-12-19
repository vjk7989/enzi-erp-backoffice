import type { ChartAccount } from "./books";
import { amountText } from "./chart";
import { isReversed, sourceKey, type Journal, type JournalLine, type NewJournal } from "./journal";
import { toMinor } from "./money";

export const OPENING_SOURCE = "opening-balance";

/** One form row: the account code and the typed amounts (text, as entered). */
export type OpeningRow = { account: string; debit: string; credit: string };

const byCode = (x: { code: string }, y: { code: string }) => (x.code < y.code ? -1 : x.code > y.code ? 1 : 0);
const AMOUNT = /^\d+(\.\d{1,2})?$/;
const BALANCE_TYPES = ["asset", "liability", "equity"];
const label = (c: ChartAccount) => `${c.code} ${c.name}`;

/** The accounts the form lists: active, not a heading, asset, liability or equity, sorted by code. */
export function openingAccounts(chart: readonly ChartAccount[]): ChartAccount[] {
  const headings = new Set(chart.flatMap((c) => (c.parentCode ? [c.parentCode] : [])));
  return chart.filter((c) => c.status !== "retired" && !headings.has(c.code) && BALANCE_TYPES.includes(c.type)).sort(byCode);
}

/** Whole minor units of a typed amount, or undefined when the text is not an amount. Blank is 0. */
function minorOf(text: string, currency: string): number | undefined {
  if (text === "") return 0;
  if (!AMOUNT.test(text)) return undefined;
  try {
    return toMinor(Number(text), currency);
  } catch {
    return undefined;
  }
}

/** The opening journal of a book as a draft (the caller adds `by` and `at`), or every problem in one list (R1.1-R1.5). */
export function openingDraft(
  input: { companyId: string; currency: string; date: string; n: number; rows: readonly OpeningRow[] },
  chart: readonly ChartAccount[],
): { draft: Omit<NewJournal, "by" | "at"> } | { problems: string[] } {
  const { companyId, currency, date, n } = input;
  const headings = new Set(chart.flatMap((c) => (c.parentCode ? [c.parentCode] : [])));
  const rows = input.rows
    .map((r) => ({ account: r.account.trim(), debit: r.debit.trim(), credit: r.credit.trim() }))
    .filter((r) => r.debit !== "" || r.credit !== "")
    .sort((x, y) => byCode({ code: x.account }, { code: y.account }));
  const problems: string[] = [];
  const lines: JournalLine[] = [];
  for (const r of rows) {
    const acc = chart.find((c) => c.code === r.account);
    if (!acc) {
      problems.push(`Account ${r.account} is not in the chart.`);
      continue;
    }
    if (headings.has(acc.code)) {
      problems.push(`${label(acc)} is a heading; enter its accounts.`);
      continue;
    }
    if (!BALANCE_TYPES.includes(acc.type)) {
      problems.push(`${label(acc)} is ${acc.type === "income" ? "an income" : "an expense"} account; opening balances use asset, liability and equity accounts.`);
      continue;
    }
    if (acc.status === "retired") {
      problems.push(`${label(acc)} is retired.`);
      continue;
    }
    const debit = minorOf(r.debit, currency);
    const credit = minorOf(r.credit, currency);
    if (debit === undefined || credit === undefined) {
      problems.push(`${label(acc)}: enter an amount like 50000 or 50000.50.`);
      continue;
    }
    if (debit > 0 && credit > 0) {
      problems.push(`${label(acc)}: enter a debit or a credit, not both.`);
      continue;
    }
    if (debit > 0 || credit > 0) lines.push({ account: acc.code, debit, credit });
  }
  if (problems.length > 0) return { problems };
  if (lines.length === 0) return { problems: ["Enter at least one opening balance."] };
  const debits = lines.reduce((s, l) => s + l.debit, 0);
  const credits = lines.reduce((s, l) => s + l.credit, 0);
  if (debits !== credits)
    return { problems: [`Debits ${amountText(debits, currency)} and credits ${amountText(credits, currency)} differ by ${amountText(Math.abs(debits - credits), currency)}. Opening balances must balance.`] };
  return {
    draft: {
      companyId,
      date,
      source: { type: OPENING_SOURCE, id: companyId, key: sourceKey(OPENING_SOURCE, companyId, String(n)) },
      memo: "Opening balances",
      lines,
    },
  };
}

const openingsOf = (journals: readonly Journal[], companyId: string) =>
  journals.filter((j) => j.companyId === companyId && j.source !== "manual" && j.source.type === OPENING_SOURCE);

/** The opening journal of the book that is not reversed, if any. */
export function openingJournal(journals: readonly Journal[], companyId: string): Journal | undefined {
  return openingsOf(journals, companyId).find((j) => !isReversed(j, journals));
}

/** How many opening journals the book has had, reversed ones included. */
export function openingCount(journals: readonly Journal[], companyId: string): number {
  return openingsOf(journals, companyId).length;
}
