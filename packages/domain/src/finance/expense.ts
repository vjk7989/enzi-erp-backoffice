import { z } from "zod";

import { isRealDate } from "../dates";
import { round2 } from "../procurement/purchase-order";
import type { ChartAccount } from "./books";
import { sourceKey, type JournalLine, type NewJournal } from "./journal";
import { toMinor } from "./money";

/** E2 GST slabs. */
export const GST_SLABS = [0, 5, 18, 40] as const;

const SG = "co-sg";
const CLEARING = ["1110", "1120", "1130", "1140"];
const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7;

export const ExpenseLineSchema = z.object({
  account: z.string().regex(/^\d{4}$/, "Choose an expense account."),
  what: z.string().trim().min(1, "Say what it was for."),
  /** Before GST, in the book currency. */
  amount: z.number().gt(0, "Enter an amount above zero.").refine(twoDecimals, "Use at most 2 decimals."),
  gstPct: z.number().refine((n) => (GST_SLABS as readonly number[]).includes(n), "Choose a GST rate of 0, 5, 18 or 40."),
});
export type ExpenseLine = z.infer<typeof ExpenseLineSchema>;

const fields = {
  companyId: z.string().min(1),
  date: z.string().refine(isRealDate, "Choose the date."),
  payee: z.string().trim().min(1, "Say who was paid.").max(80, "Say who was paid."),
  reference: z.string().optional(),
  paidFrom: z.string().regex(/^\d{4}$/, "Choose the account it was paid from."),
  storeId: z.string().min(1).optional(),
  lines: z.array(ExpenseLineSchema).min(1, "Add at least one line."),
};

export const ExpenseSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  number: z.string().min(1),
  ...fields,
  journalNumber: z.string().min(1),
  by: z.string().min(1),
});
export type Expense = z.infer<typeof ExpenseSchema>;

/** What the form fills in; the number, journal and user are added when it is recorded. */
export const ExpenseInputSchema = z.object(fields);
export type ExpenseInput = z.infer<typeof ExpenseInputSchema>;

const gstOf = (l: Pick<ExpenseLine, "amount" | "gstPct">) => round2((l.amount * l.gstPct) / 100);

/** Amount before GST, GST and the total paid, each rounded to 2 decimals (line GST is rounded line by line). */
export function expenseTotals(e: Pick<ExpenseInput, "lines">): { amount: number; gst: number; total: number } {
  const amount = round2(e.lines.reduce((s, l) => s + l.amount, 0));
  const gst = round2(e.lines.reduce((s, l) => s + gstOf(l), 0));
  return { amount, gst, total: round2(amount + gst) };
}

/** Every sentence that stops this expense from being recorded (none when it can be). */
export function expenseProblems(input: ExpenseInput, { today }: { today: string }): string[] {
  const found = ExpenseInputSchema.safeParse(input);
  const out = found.success ? [] : found.error.issues.map((i) => i.message);
  if (isRealDate(input.date) && input.date > today) out.push("An expense cannot be dated after today.");
  if (input.companyId === SG) {
    if (input.lines.some((l) => l.gstPct > 0)) out.push("Singapore expenses carry no GST.");
    if (input.storeId) out.push("Only an India expense can name a store.");
  }
  return [...new Set(out)];
}

const headingsOf = (chart: readonly ChartAccount[]) => new Set(chart.flatMap((c) => (c.parentCode ? [c.parentCode] : [])));

/** The accounts an expense line can be charged to: active, not a heading, operating expenses. */
export function expenseAccounts(chart: readonly ChartAccount[]): ChartAccount[] {
  const headings = headingsOf(chart);
  return chart.filter((c) => c.status !== "retired" && !headings.has(c.code) && c.type === "expense" && c.subType === "operating-expense");
}

/** The accounts an expense can be paid from: active cash accounts, never a till or a clearing account. */
export function paidFromAccounts(chart: readonly ChartAccount[]): ChartAccount[] {
  const headings = headingsOf(chart);
  return chart.filter((c) => c.status !== "retired" && !headings.has(c.code) && c.subType === "cash" && !CLEARING.includes(c.code));
}

/** The journal for a recorded expense: one debit per line, then GST input, then one credit that equals the debits. */
export function expenseDraft(
  e: Pick<Expense, "id" | "number" | "companyId" | "date" | "payee" | "paidFrom" | "storeId" | "lines" | "by" | "createdAt">,
  currency: string,
): NewJournal {
  const lines: JournalLine[] = e.lines.map((l) => ({
    account: l.account,
    debit: toMinor(l.amount, currency),
    credit: 0,
    memo: l.what,
    ...(e.storeId ? { locationId: e.storeId } : {}),
  }));
  const gst = toMinor(expenseTotals(e).gst, currency);
  if (gst > 0) lines.push({ account: "1400", debit: gst, credit: 0 });
  const paid = lines.reduce((s, l) => s + l.debit, 0);
  lines.push({ account: e.paidFrom, debit: 0, credit: paid });
  return {
    companyId: e.companyId,
    date: e.date,
    source: { type: "expense", id: e.id, key: sourceKey("expense", e.id) },
    memo: `${e.number} ${e.payee}`,
    lines,
    by: e.by,
    at: e.createdAt,
  };
}
