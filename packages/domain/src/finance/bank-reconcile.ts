import { z } from "zod";

import type { BankAccount } from "./bank-account";
import { bankEntries, type BankEntry, type BankLine } from "./bank-match";
import type { Journal } from "./journal";
import { formatMinor } from "./money";

export const BankReconciliationSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  accountId: z.string().min(1),
  /** The statement end date. */
  endDate: z.iso.date(),
  /** The typed closing balance, in signed whole minor units. */
  closingMinor: z.number().int(),
  status: z.enum(["finished", "undone"]),
  finishedBy: z.string().min(1),
  finishedAt: z.string().min(1),
  undoneBy: z.string().min(1).optional(),
  undoneAt: z.string().min(1).optional(),
});
export type BankReconciliation = z.infer<typeof BankReconciliationSchema>;

type Account = Pick<BankAccount, "id" | "companyId" | "ledgerCode" | "startOn">;
type Statement = Pick<BankReconciliation, "endDate" | "closingMinor">;

export interface ReconcileFigures {
  startingMinor: number;
  clearedMinor: number;
  /** Closing less cleared; a finish needs 0. */
  differenceMinor: number;
  /** The books' balance on the end date, once the difference is 0. */
  bookMinor: number;
  /** Entries up to the end date that no statement line up to then shows. */
  notAtBank: BankEntry[];
  /** Entries dated after the end date that a statement line up to then already shows. */
  bankAhead: BankEntry[];
}

const sum = (items: readonly { amountMinor: number }[]) => items.reduce((s, x) => s + x.amountMinor, 0);
const isOpening = (j: Journal | undefined) => j !== undefined && j.source !== "manual" && j.source.type === "opening-balance";

/** The figures of a reconciliation (E23 R9). `lines` are the stored statement lines; other accounts' are ignored. */
export function reconcileFigures(account: Account, journals: readonly Journal[], lines: readonly BankLine[], { endDate, closingMinor }: Statement): ReconcileFigures {
  const own = journals.filter((j) => j.companyId === account.companyId);
  const byNumber = new Map(own.map((j) => [j.number, j]));
  // The ledger before the start date, plus opening balances and their reversals whatever their date.
  const startingMinor = own
    .filter((j) => j.date < account.startOn || isOpening(j) || (j.reversalOf !== undefined && isOpening(byNumber.get(j.reversalOf))))
    .flatMap((j) => j.lines)
    .reduce((s, l) => (l.account === account.ledgerCode ? s + l.debit - l.credit : s), 0);

  const stored = lines.filter((l) => l.accountId === account.id);
  const cleared = stored.filter((l) => l.match && l.date <= endDate);
  const matched = new Set(stored.flatMap((l) => l.match?.journals ?? []));
  const shown = new Set(cleared.flatMap((l) => l.match!.journals));
  // As the books stood on the end date: a later reversal does not hide an entry that was then still out.
  const upToEnd = bankEntries(account, own.filter((j) => j.date <= endDate), matched);
  const notAtBank = upToEnd.filter((e) => !shown.has(e.journal));
  const bankAhead = bankEntries(account, own, matched).filter((e) => e.date > endDate && shown.has(e.journal));

  // "+ 0" turns -0 into 0.
  const clearedMinor = startingMinor + sum(cleared) + 0;
  return {
    startingMinor: startingMinor + 0,
    clearedMinor,
    differenceMinor: closingMinor - clearedMinor + 0,
    bookMinor: closingMinor + sum(notAtBank) - sum(bankAhead) + 0,
    notAtBank,
    bankAhead,
  };
}

/** The account's latest finished reconciliation, if any. */
const latest = (all: readonly BankReconciliation[], accountId: string) =>
  all.filter((r) => r.accountId === accountId && r.status === "finished").sort((a, b) => b.endDate.localeCompare(a.endDate))[0];

/** Every sentence that stops this statement from being finished (none when it can be). */
export function finishProblems(
  account: Account,
  journals: readonly Journal[],
  lines: readonly BankLine[],
  all: readonly BankReconciliation[],
  statement: Statement,
  { today }: { today: string },
): string[] {
  const { endDate } = statement;
  const out: string[] = [];
  const { differenceMinor } = reconcileFigures(account, journals, lines, statement);
  if (differenceMinor !== 0) out.push(`The difference is ${formatMinor(differenceMinor, "INR")}; it must be 0.`);
  const unmatched = lines.filter((l) => l.accountId === account.id && !l.match && l.date <= endDate).length;
  if (unmatched === 1) out.push(`1 statement line up to ${endDate} is not matched.`);
  if (unmatched > 1) out.push(`${unmatched} statement lines up to ${endDate} are not matched.`);
  const last = latest(all, account.id);
  if (last && endDate <= last.endDate) out.push(`The end date must be after ${last.endDate}, the last reconciled date.`);
  if (endDate > today) out.push("The end date cannot be after today.");
  return out;
}

/** One sentence when this reconciliation cannot be undone, else undefined. `periodOpen` is for the month holding its end date. */
export function undoProblem(rec: BankReconciliation, all: readonly BankReconciliation[], { periodOpen }: { periodOpen: boolean }): string | undefined {
  if (rec.status === "undone") return "This reconciliation is already undone.";
  if (latest(all, rec.accountId)?.id !== rec.id) return "Only the latest reconciliation can be undone.";
  if (!periodOpen) return `The month holding ${rec.endDate} is closed.`;
  return undefined;
}
