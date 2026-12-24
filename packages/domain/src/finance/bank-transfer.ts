import { isRealDate } from "../dates";
import type { BankAccount } from "./bank-account";
import type { Book } from "./books";
import { sourceKey, type NewJournal } from "./journal";
import { toMinor } from "./money";

export type TransferInput = {
  date: string;
  fromId: string;
  toId: string;
  /** Amount sent, in the from-account's book currency. */
  amount: number;
  /** Amount received, in the to-account's book currency; used only across companies. */
  received?: number;
};

export type TransferContext = {
  today: string;
  /** `TRF-000001`. */
  number: string;
  accounts: readonly BankAccount[];
  books: readonly Book[];
  by: string;
  at: string;
};

const SG = "co-sg";
const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7;
const amountProblem = (n: number) =>
  !(n > 0) ? "Enter an amount above zero." : !twoDecimals(n) ? "Use at most 2 decimals." : undefined;
/** The intercompany account a company settles: 1250 receivable in SG, 2500 payable in IN. */
const icAccount = (companyId: string) => (companyId === SG ? "1250" : "2500");

/**
 * The journals for a transfer: one within a company; across companies one per book, sender first,
 * settling 1250/2500 at the amounts actually sent and received.
 */
export function transferDrafts(
  input: TransferInput,
  { today, number, accounts, books, by, at }: TransferContext,
): { ok: true; drafts: NewJournal[] } | { ok: false; error: string } {
  const refuse = (error: string) => ({ ok: false as const, error });
  const from = accounts.find((a) => a.id === input.fromId);
  const to = accounts.find((a) => a.id === input.toId);
  if (!from || !to) return refuse("Choose both accounts.");
  if (from.id === to.id) return refuse("Choose two different accounts.");
  if (!isRealDate(input.date)) return refuse("Choose the date.");
  if (input.date > today) return refuse("A transfer cannot be dated after today.");
  const across = from.companyId !== to.companyId;
  if (across && input.received === undefined) return refuse("Enter the amount received.");
  const received = across ? input.received! : input.amount;
  const problem = amountProblem(input.amount) ?? amountProblem(received);
  if (problem) return refuse(problem);

  const draft = (companyId: string, debit: string, credit: string, amount: number, step?: string): NewJournal => {
    const currency = books.find((b) => b.companyId === companyId)!.currency;
    const minor = toMinor(amount, currency);
    return {
      companyId,
      date: input.date,
      source: { type: "bank-transfer", id: number, key: sourceKey("bank-transfer", number, step) },
      memo: `${number} ${from.name} to ${to.name}`,
      lines: [
        { account: debit, debit: minor, credit: 0 },
        { account: credit, debit: 0, credit: minor },
      ],
      by,
      at,
    };
  };
  if (!across) return { ok: true, drafts: [draft(from.companyId, to.ledgerCode, from.ledgerCode, input.amount)] };
  const step = (companyId: string) => (companyId === SG ? "sg" : "in");
  return {
    ok: true,
    drafts: [
      draft(from.companyId, icAccount(from.companyId), from.ledgerCode, input.amount, step(from.companyId)),
      draft(to.companyId, to.ledgerCode, icAccount(to.companyId), received, step(to.companyId)),
    ],
  };
}
