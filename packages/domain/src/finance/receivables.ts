/** What business customers owe (E26.6, ADR-267, ADR-269): open invoices, receipts, write-offs and the statement. Money in paise. */
import { z } from "zod";

import { can } from "../access";
import { isRealDate } from "../dates";
import { isoDate, recordFields, type Actor } from "../procurement/requisition";
import type { CreditNote, TaxInvoice } from "../sales/invoice";
import type { BankAccount } from "./bank-account";
import type { TrialRow } from "./journal";
import type { LiabilityCheck } from "./liabilities";
import { fromMinor, toMinor } from "./money";
import { advanceMoney } from "./supplier-advance";

/** Trade receivables in the India book. */
const RECEIVABLES = "1200";
/** Where a write-off goes; it moves no money through a bank. */
export const BAD_DEBTS = "6600";

const minor = z.number().int().positive();
const allocation = z.object({ invoiceId: z.string().min(1), amountMinor: minor });
export type Allocation = z.infer<typeof allocation>;

export const CustomerReceiptSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  customerId: z.string().min(1),
  kind: z.enum(["receipt", "write-off"]),
  on: isoDate,
  amountMinor: minor,
  ledgerCode: z.string().min(1),
  reference: z.string().optional(),
  note: z.string().optional(),
  allocations: z.array(allocation),
  cancelled: z.object({ on: isoDate, reason: z.string().min(1), by: z.string() }).optional(),
});
export type CustomerReceipt = z.infer<typeof CustomerReceiptSchema>;

/** A stored tax invoice as receivables read it; only a business one has a customer and a due date. */
export type ReceivableInvoice = TaxInvoice & { refType: string; customerId?: string; dueOn?: string };

export type OpenInvoice = { id: string; number: string; customerId: string; date: string; dueOn: string; totalMinor: number; creditedMinor: number; receivedMinor: number; openMinor: number };

const paise = (rupees: number) => toMinor(rupees, "INR");
const money = (m: number) => advanceMoney(fromMinor(m, "INR"), "INR");
const sum = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((s, r) => s + of(r), 0);
const live = (receipts: readonly CustomerReceipt[]) => receipts.filter((r) => !r.cancelled);
const business = (invoices: readonly ReceivableInvoice[]) =>
  invoices.filter((i): i is ReceivableInvoice & { customerId: string; dueOn: string } => i.refType === "business-delivery" && !!i.customerId && !!i.dueOn);

/** Business invoices with what is open: total less credit notes less receipts used on them. Cancelled receipts do not count. Overdue first, then due date, then number. */
export function openInvoices(invoices: readonly ReceivableInvoice[], notes: readonly CreditNote[], receipts: readonly CustomerReceipt[], today: string): OpenInvoice[] {
  const used = live(receipts).flatMap((r) => r.allocations);
  const overdue = (i: OpenInvoice) => i.openMinor > 0 && i.dueOn < today;
  return business(invoices)
    .map((i) => {
      const totalMinor = paise(i.totals.total);
      const creditedMinor = sum(notes.filter((n) => n.originalInvoiceNumber === i.number), (n) => paise(n.totals.total));
      const receivedMinor = sum(used.filter((a) => a.invoiceId === i.id), (a) => a.amountMinor);
      return { id: i.id, number: i.number, customerId: i.customerId, date: i.date, dueOn: i.dueOn, totalMinor, creditedMinor, receivedMinor, openMinor: totalMinor - creditedMinor - receivedMinor };
    })
    .sort((a, b) => Number(overdue(b)) - Number(overdue(a)) || a.dueOn.localeCompare(b.dueOn) || a.number.localeCompare(b.number));
}

/** Money received and not used on an invoice; a write-off has none, and neither has a cancelled receipt. */
export function unusedMinor(r: CustomerReceipt): number {
  return r.kind === "write-off" || r.cancelled ? 0 : r.amountMinor - sum(r.allocations, (a) => a.amountMinor);
}

/** Open invoices less unused money. May be negative: the customer is ahead. The sum over all customers is the balance of 1200. */
export function owedMinor(customerId: string, open: readonly OpenInvoice[], receipts: readonly CustomerReceipt[]): number {
  return sum(open.filter((i) => i.customerId === customerId), (i) => i.openMinor) - sum(receipts.filter((r) => r.customerId === customerId), unusedMinor);
}

/** The suggestion in the form: oldest due first until the money is used up. `open` holds one customer's invoices. */
export function oldestFirst(amountMinor: number, open: readonly OpenInvoice[]): Allocation[] {
  let left = amountMinor;
  const out: Allocation[] = [];
  for (const i of [...open].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.number.localeCompare(b.number))) {
    const take = Math.min(left, i.openMinor);
    if (take <= 0) continue;
    out.push({ invoiceId: i.id, amountMinor: take });
    left -= take;
  }
  return out;
}

export type ReceiptDraft = Pick<CustomerReceipt, "customerId" | "kind" | "on" | "amountMinor" | "ledgerCode" | "reference" | "note" | "allocations">;

export type ReceiptCheck = {
  user: Pick<Actor, "role"> | null | undefined;
  today: string;
  /** Every customer's open invoices, without the receipt being checked. */
  open: readonly OpenInvoice[];
  bankAccounts: readonly Pick<BankAccount, "companyId" | "ledgerCode">[];
};

/**
 * First problem or undefined (R12, R14): no right, amount, date after today, bank account not in rupees for India, invoice of another customer, over what is open or received;
 *  a write-off: reason, one invoice, its whole open amount.
 */
export function receiptProblem(r: ReceiptDraft, ctx: ReceiptCheck): string | undefined {
  const writeOff = r.kind === "write-off";
  const user = ctx.user as Actor | null | undefined;
  if (writeOff && !can(user, "journal.control")) return "Only the founder can write off an amount.";
  if (!writeOff && !can(user, "money.post")) return "Only finance or the founder can record a receipt.";
  if (writeOff && !r.note?.trim()) return "Say why this is written off.";
  if (writeOff && r.allocations.length !== 1) return "A write-off is for one invoice.";
  if (!Number.isInteger(r.amountMinor) || r.amountMinor <= 0) return writeOff ? "Nothing is open on this invoice." : "Enter an amount above zero.";
  if (!isRealDate(r.on) || r.on > ctx.today) return "The date cannot be after today.";
  if (!writeOff && !ctx.bankAccounts.some((b) => b.companyId === "co-in" && b.ledgerCode === r.ledgerCode)) return "Pick a rupee bank account of the India company.";
  const seen = new Set<string>();
  for (const a of r.allocations) {
    const invoice = ctx.open.find((i) => i.id === a.invoiceId);
    if (!invoice) return "That invoice was not found.";
    if (invoice.customerId !== r.customerId) return `${invoice.number} belongs to another customer.`;
    if (seen.has(a.invoiceId)) return `${invoice.number} is listed twice.`;
    seen.add(a.invoiceId);
    if (!Number.isInteger(a.amountMinor) || a.amountMinor <= 0) return `Enter an amount above zero for ${invoice.number}.`;
    if (a.amountMinor > invoice.openMinor) return `${money(a.amountMinor)} is more than the ${money(Math.max(invoice.openMinor, 0))} open on ${invoice.number}.`;
    if (writeOff && (a.amountMinor !== invoice.openMinor || r.amountMinor !== invoice.openMinor)) return `A write-off closes the whole ${money(invoice.openMinor)} open on ${invoice.number}.`;
  }
  if (sum(r.allocations, (a) => a.amountMinor) > r.amountMinor) return `The invoices take more than the ${money(r.amountMinor)} received.`;
  return undefined;
}

/**
 * Before a credit note: takes the excess off this invoice's receipts, newest first, so no invoice is ever below zero. The money becomes unused again.
 * Gives each changed receipt with all its allocations. A write-off is not money, so it is never taken off.
 */
export function freeForCredit(invoice: OpenInvoice, noteMinor: number, receipts: readonly CustomerReceipt[]): { receiptId: string; allocations: Allocation[] }[] {
  let excess = noteMinor - invoice.openMinor;
  const out: { receiptId: string; allocations: Allocation[] }[] = [];
  for (const r of live(receipts).filter((x) => x.kind === "receipt").sort((a, b) => b.on.localeCompare(a.on) || b.number.localeCompare(a.number))) {
    const used = r.allocations.find((a) => a.invoiceId === invoice.id);
    if (!used || excess <= 0) continue;
    const take = Math.min(excess, used.amountMinor);
    excess -= take;
    const allocations = r.allocations.map((a) => (a === used ? { ...a, amountMinor: a.amountMinor - take } : a)).filter((a) => a.amountMinor > 0);
    out.push({ receiptId: r.id, allocations });
  }
  return out;
}

export type CustomerStatementKind = "invoice" | "credit-note" | "receipt" | "write-off" | "cancellation";
export type CustomerStatementRow = { date: string; kind: CustomerStatementKind; reference: string; debit: number; credit: number };

const RANK: Record<CustomerStatementKind, number> = { invoice: 0, "credit-note": 1, receipt: 2, "write-off": 2, cancellation: 3 };

/**
 * Rows for runningStatement (side "debit"): invoices raise, credit notes, receipts and write-offs lower, a cancelled receipt raises again on its day.
 * In order: date, then on one day invoice, credit note, receipt or write-off, cancellation, then number.
 */
export function customerStatementRows(customerId: string, invoices: readonly ReceivableInvoice[], notes: readonly CreditNote[], receipts: readonly CustomerReceipt[]): CustomerStatementRow[] {
  const mine = business(invoices).filter((i) => i.customerId === customerId);
  const numbers = new Set(mine.map((i) => i.number));
  const paid = receipts.filter((r) => r.customerId === customerId);
  const row = (date: string, kind: CustomerStatementKind, reference: string, debit: number, credit: number) => ({ date, kind, reference, debit, credit });
  return [
    ...mine.map((i) => row(i.date, "invoice", i.number, paise(i.totals.total), 0)),
    ...notes.filter((n) => numbers.has(n.originalInvoiceNumber)).map((n) => row(n.date, "credit-note", n.number, 0, paise(n.totals.total))),
    ...paid.map((r) => row(r.on, r.kind, r.number, 0, r.amountMinor)),
    ...paid.flatMap((r) => (r.cancelled ? [row(r.cancelled.on, "cancellation", r.number, r.amountMinor, 0)] : [])),
  ].sort((a, b) => a.date.localeCompare(b.date) || RANK[a.kind] - RANK[b.kind] || a.reference.localeCompare(b.reference));
}

/** 1200 in the books against the sum of owedMinor. */
export function receivableCheck(rows: readonly TrialRow[], open: readonly OpenInvoice[], receipts: readonly CustomerReceipt[]): LiabilityCheck {
  const gl = rows.find((r) => r.code === RECEIVABLES)?.closing ?? 0;
  const subledger = sum(open, (i) => i.openMinor) - sum(receipts, unusedMinor);
  return { gl, subledger, difference: gl - subledger + 0 };
}
