/** Applying a supplier credit to an invoice outside a run, full settlement, and refunds (E13, ADR-181, ADR-183). Posting happens only in the runner. */
import { z } from "zod";

import { can } from "../access";
import { isRealDate } from "../dates";
import { isoDate, recordFields, type Actor } from "../procurement/requisition";
import type { Book } from "./books";
import { sourceKey } from "./journal";
import { convertUnits, fromMinor, rateOn, type RateRow } from "./money";
import { isOpenCredit, creditsInRuns, invoicesInLiveRuns, type PayableInvoice, type PayableNote, type RunRef } from "./payables";
import type { JournalDraft, PostResult } from "./post-buying";
import { advanceMoney } from "./supplier-advance";

const SG = "co-sg";

/** What the runner needs to post a settlement or a refund: the day it was saved and what it covers. */
export const CreditEventSchema = z.object({
  ...recordFields,
  kind: z.enum(["settlement", "refund"]),
  /** The invoice (settlement) or the credit (refund). */
  subjectId: z.string().min(1),
  date: isoDate,
  creditIds: z.array(z.string()),
});
export type CreditEvent = z.infer<typeof CreditEventSchema>;

/** Names for the sentences; an id stands in when a lookup is not given. */
export interface CreditNames {
  supplier?: (id: string) => string;
  po?: (id: string) => string;
  invoice?: (id: string) => string;
}

const money = (minor: number, ccy: string) => advanceMoney(fromMinor(minor, ccy), ccy);
const msg = (n: CreditNames) => ({
  supplier: n.supplier ?? ((id: string) => id),
  po: n.po ?? ((id: string) => id),
  invoice: n.invoice ?? ((id: string) => id),
  run: (r: RunRef) => (r as RunRef & { number?: string }).number ?? "",
});
const runHolding = (creditId: string, runs: readonly RunRef[]) => runs.find((r) => creditsInRuns([r]).has(creditId));

/** The first sentence that stops this credit being applied to this invoice; undefined when it can be. */
export function applyCreditProblem(
  credit: PayableNote,
  invoice: PayableInvoice,
  credits: readonly PayableNote[],
  runs: readonly RunRef[],
  user: Pick<Actor, "role"> | null | undefined,
  names: CreditNames = {},
): string | undefined {
  const n = msg(names);
  if (!can(user as Actor | null | undefined, "payment.prepare")) return "Only finance or the founder can apply a credit.";
  if (!isOpenCredit(credit)) return `${credit.number} is not an open credit.`;
  if (credit.appliedTo) return `${credit.number} is already applied to ${n.invoice(credit.appliedTo)}.`;
  const held = runHolding(credit.id, runs);
  if (held) return `${credit.number} is in payment run ${n.run(held)}.`;
  if (invoice.status !== "approved") return `${invoice.number} is ${invoice.status}; only an approved invoice takes a credit.`;
  if (invoicesInLiveRuns(runs).has(invoice.id)) return `${invoice.number} is already in a payment run.`;
  if (credit.supplierId !== invoice.supplierId) return `${credit.number} is from ${n.supplier(credit.supplierId)}; ${invoice.number} is from ${n.supplier(invoice.supplierId)}.`;
  if (credit.currency !== invoice.currency) return `${credit.number} is in ${credit.currency}, ${invoice.number} in ${invoice.currency}; nothing is converted.`;
  if (credit.type === "advance" && credit.poId !== invoice.poId) return `${credit.number} is an advance on ${n.po(credit.poId ?? "")}; apply it to an invoice of that order.`;
  const applied = credits.filter((c) => c.appliedTo === invoice.id).reduce((s, c) => s + c.totalMinor, 0);
  const left = invoice.totalMinor - applied;
  if (credit.totalMinor > left) {
    return `${credit.number} (${money(credit.totalMinor, credit.currency)}) is more than the ${money(Math.max(left, 0), invoice.currency)} left on ${invoice.number}. Apply it to a larger invoice, take it in a payment run with more invoices, or record a refund.`;
  }
  return undefined;
}

/** True when the credits applied to the invoice, with this one, cover it exactly. */
export const settlesInvoice = (credit: PayableNote, invoice: PayableInvoice, credits: readonly PayableNote[]): boolean =>
  credits.filter((c) => c.appliedTo === invoice.id && c.id !== credit.id).reduce((s, c) => s + c.totalMinor, credit.totalMinor) === invoice.totalMinor;

/**
 * The Singapore FX difference of a fully settled invoice: d = what the invoice stands at in the book plus what its credits stand at
 * (credits are debits, so negative). d > 0 is Dr 2000 / Cr 4900, d < 0 is Dr 6900 / Cr 2000, d = 0 posts nothing.
 */
export function postCreditSettlement(a: { invoice: Pick<PayableInvoice, "id" | "number">; invoiceBookedMinor: number; creditsBookedMinor: number; date: string; books: readonly Book[] }): PostResult {
  if (!a.books.some((b) => b.companyId === SG)) return { refusal: `There is no book for ${SG}.` };
  const d = a.invoiceBookedMinor + a.creditsBookedMinor;
  if (d === 0) return { drafts: [] };
  const lines = d > 0 ? [{ account: "2000", debit: d, credit: 0 }, { account: "4900", debit: 0, credit: d }] : [{ account: "6900", debit: -d, credit: 0 }, { account: "2000", debit: 0, credit: -d }];
  const draft: JournalDraft = { companyId: SG, date: a.date, source: { type: "credit-settlement", id: a.invoice.id, key: sourceKey("credit-settlement", a.invoice.id) }, memo: `${a.invoice.number} settled by credits`, lines };
  return { drafts: [draft] };
}

/** The first sentence that stops this refund; undefined when it can be recorded. `posted` is whether the credit is in the books. */
export function refundProblem(
  credit: PayableNote,
  date: string,
  runs: readonly RunRef[],
  user: Pick<Actor, "role"> | null | undefined,
  today: string,
  posted: boolean,
  names: CreditNames = {},
): string | undefined {
  const n = msg(names);
  if (!can(user as Actor | null | undefined, "payment.prepare")) return "Only finance or the founder can record a refund.";
  if (!isOpenCredit(credit)) return `${credit.number} is not an open credit.`;
  if (credit.appliedTo) return `${credit.number} is already applied to ${n.invoice(credit.appliedTo)}.`;
  const held = runHolding(credit.id, runs);
  if (held) return `${credit.number} is in payment run ${n.run(held)}.`;
  if (!isRealDate(date) || date > today) return "The refund date cannot be after today.";
  if (!posted) return `Post ${credit.number} first (Money › Overview → Post new events).`;
  return undefined;
}

/** Dr 1100 at the refund-date rate / Cr 2000 at what the credit stands at, the difference on 4900 or 6900. `bookedMinor` is the credit's debit on 2000, as a positive number. */
export function postRefund(a: { credit: Pick<PayableNote, "id" | "number" | "currency" | "totalMinor">; bookedMinor: number; date: string; rates: readonly RateRow[]; books: readonly Book[] }): PostResult {
  const book = a.books.find((b) => b.companyId === SG);
  if (!book) return { refusal: `There is no book for ${SG}.` };
  const { credit } = a;
  const fx = credit.currency === book.currency ? {} : { fx: { currency: credit.currency, amount: credit.totalMinor } };
  let bank = credit.totalMinor;
  if (credit.currency !== book.currency) {
    const r = rateOn(a.rates, credit.currency, book.currency, a.date);
    if (r === undefined) return { refusal: `Add the ${credit.currency}→${book.currency} rate for ${a.date}` };
    bank = convertUnits(credit.totalMinor, r);
  }
  const d = bank - a.bookedMinor;
  const lines = [
    { account: "1100", debit: bank, credit: 0, ...fx },
    ...(d < 0 ? [{ account: "6900", debit: -d, credit: 0 }] : []),
    { account: "2000", debit: 0, credit: a.bookedMinor, ...fx },
    ...(d > 0 ? [{ account: "4900", debit: 0, credit: d }] : []),
  ];
  const draft: JournalDraft = { companyId: SG, date: a.date, source: { type: "vendor-refund", id: credit.id, key: sourceKey("vendor-refund", credit.id) }, memo: `Refund of ${credit.number}`, lines };
  return { drafts: [draft] };
}
