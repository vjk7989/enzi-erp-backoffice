import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import type { BankAccount } from "@enzi/domain/finance/bank-account";
import type { ChartAccount } from "@enzi/domain/finance/books";
import { chartFrom } from "@enzi/domain/finance/chart";
import { expenseAccounts, expenseDraft, expenseProblems, ExpenseSchema, paidFromAccounts, type Expense, type ExpenseInput } from "@enzi/domain/finance/expense";
import { nextNumber } from "@enzi/domain";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { bankRepo } from "../bank/data";
import { accountRepo } from "../chart/data";
import { bookHooks, bookRepo, companyCode, postJournals } from "../data";

export const expenseRepo = createLocalRepository<Expense>({ name: "money-expenses", schema: ExpenseSchema, seed: [], version: 1 });
export const expenseHooks = createEntityHooks("money-expenses", expenseRepo);

export const expenseHref = (id: string) => `/money/expenses/view?id=${id}`;

const ALL = { pageSize: 10_000 } as const;

/** The cash accounts a company can pay an expense from: not one that is another company's bank account. */
export function companyPaidFrom(chart: readonly ChartAccount[], banks: readonly BankAccount[], companyId: string): ChartAccount[] {
  return paidFromAccounts(chart).filter((c) => {
    const linked = banks.filter((b) => b.ledgerCode === c.code);
    return linked.length === 0 || linked.some((b) => b.companyId === companyId);
  });
}

export type ExpenseResult = { ok: true; expense: Expense; journalNumber: string } | { ok: false; error: string };

// postJournals runs in the shared serial queue, so waiting on it from inside that queue would never finish; this one is its own.
let queue: Promise<unknown> = Promise.resolve();

/** Checks the expense, posts its journal, then saves the record. A refusal saves nothing. One at a time, on fresh reads. */
export function recordExpense(input: ExpenseInput, ctx: Ctx): Promise<ExpenseResult> {
  const run = async (): Promise<ExpenseResult> => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can record an expense." };
    const [books, expenses, accounts, banks] = await Promise.all([bookRepo.list(ALL), expenseRepo.list(ALL), accountRepo.list(ALL), bankRepo.list(ALL)]);
    const problems = expenseProblems(input, { today: localToday() });
    const chart = chartFrom(accounts.items);
    const charge = expenseAccounts(chart).map((c) => c.code);
    if (!problems.includes("Choose an expense account.") && input.lines.some((l) => !charge.includes(l.account))) problems.push("Choose an expense account.");
    if (!problems.includes("Choose the account it was paid from.") && !companyPaidFrom(chart, banks.items, input.companyId).some((c) => c.code === input.paidFrom)) problems.push("Choose the account it was paid from.");
    if (problems.length > 0) return { ok: false, error: problems.join(" ") };
    const book = books.items.find((b) => b.companyId === input.companyId);
    if (!book) return { ok: false, error: `No book exists for ${input.companyId}.` };
    const number = nextNumber(`EXP-${companyCode(input.companyId)}`, expenses.items.map((x) => x.number));
    const id = number.toLowerCase();
    const trimmed = { ...input, payee: input.payee.trim(), lines: input.lines.map((l) => ({ ...l, what: l.what.trim() })) };
    const draft = expenseDraft({ ...trimmed, id, number, by: ctx.user.id, createdAt: ctx.at }, book.currency);
    const res = await postJournals([draft], ctx);
    if (!res.ok) return { ok: false, error: res.refusals.map((r) => r.error).join(" ") };
    const journal = res.posted[0];
    if (!journal) return { ok: false, error: "This expense is already posted." };
    const expense = await expenseRepo.createWithId(id, { ...trimmed, number, journalNumber: journal.number, by: ctx.user.id });
    return { ok: true, expense, journalNumber: journal.number };
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}

/** An amount in major units with 2 decimals: "₹53,100.00", "S$85.00". */
export function expenseMoney(amount: number, currency: string): string {
  const grouped = amount.toLocaleString(currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency === "INR" ? "₹" : currency === "SGD" ? "S$" : `${currency} `}${grouped}`;
}

/** The book currency of a company, from the books; INR until they load. */
export function useBookCurrency(companyId: string): string {
  return bookHooks.useList(ALL).data?.items.find((b) => b.companyId === companyId)?.currency ?? "INR";
}
