/** A supplier advance: a part of a sent order paid before the invoice (E13, ADR-179). It is a debit on Trade payables, posted in the Singapore book. */
import { z } from "zod";

import { can } from "../access";
import { isRealDate } from "../dates";
import { poStatusLabel, poTotals, round2, type PurchaseOrder } from "../procurement/purchase-order";
import { HistoryEntrySchema, isoDate, recordFields, type Actor } from "../procurement/requisition";
import type { Book } from "./books";
import { sourceKey } from "./journal";
import { convertUnits, rateOn, toMinor, type RateRow } from "./money";
import type { JournalDraft, PostResult } from "./post-buying";

export const ADVANCE_STATUSES = ["open", "used", "refunded"] as const;

export const AdvanceSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^ADV-\d+$/),
  poId: z.string().min(1),
  supplierId: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Major units of the order's currency. */
  amount: z.number().positive(),
  paidOn: isoDate,
  /** Missing when the paid-on month was already closed: the journal is not in the books. */
  journalNumber: z.string().min(1).optional(),
  status: z.enum(ADVANCE_STATUSES),
  appliedTo: z.string().optional(),
  history: z.array(HistoryEntrySchema),
});
export type Advance = z.infer<typeof AdvanceSchema>;

/** The percent in "30% advance, 70% on shipment"; 0 when the terms have none or it is above 100. */
export function advancePct(terms: string): number {
  const m = /(\d{1,3}(?:\.\d+)?)\s*%\s*advance/i.exec(terms);
  const pct = m ? Number(m[1]) : 0;
  return pct > 100 ? 0 : pct;
}

/** What the terms ask as an advance, in the order's currency. */
export const advanceDue = (po: Pick<PurchaseOrder, "lines" | "charges" | "fxRate" | "paymentTerms">): number =>
  round2((poTotals(po).total * advancePct(po.paymentTerms)) / 100);

/** The statuses in which the order is out with the supplier. */
const OUT = ["sent", "confirmed", "in-production", "shipped", "partly-received"] as const;

const SYMBOL: Record<string, string> = { INR: "₹", SGD: "S$", EUR: "€", USD: "$" };
/** "€5,044.50", "₹1,95,300.00". */
export function advanceMoney(amount: number, currency: string): string {
  const grouped = amount.toLocaleString(currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${SYMBOL[currency] ?? `${currency} `}${grouped}`;
}

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7;

/** The first sentence that stops this advance, in the order the rules are checked; undefined when it can be recorded. */
export function advanceProblems(
  po: Pick<PurchaseOrder, "id" | "number" | "kind" | "status" | "currency" | "lines" | "charges" | "fxRate" | "paymentTerms">,
  amount: number,
  paidOn: string,
  existing: readonly Pick<Advance, "poId" | "amount" | "status">[],
  today: string,
  user: Pick<Actor, "role"> | null | undefined,
): string | undefined {
  if (!can(user as Actor | null | undefined, "payment.prepare")) return "Only finance or the founder can record an advance.";
  if (advancePct(po.paymentTerms) === 0) return `${po.number} has no advance in its terms (${po.paymentTerms}).`;
  if (!(OUT as readonly string[]).includes(po.status)) {
    return `${po.number} is ${poStatusLabel(po).toLowerCase()}; an advance is paid only on an order that is out with the supplier.`;
  }
  if (!(amount > 0) || !twoDecimals(amount)) return "Enter the advance paid, above zero.";
  if (!isRealDate(paidOn) || paidOn > today) return "The payment date cannot be after today.";
  const due = advanceDue(po);
  const paid = round2(existing.filter((a) => a.poId === po.id && a.status !== "refunded").reduce((s, a) => s + a.amount, 0));
  const left = round2(due - paid);
  if (amount > left) {
    const c = po.currency;
    return `${po.number} has ${advanceMoney(due, c)} of advance in its terms and ${advanceMoney(paid, c)} paid; ${advanceMoney(amount, c)} is more than the ${advanceMoney(Math.max(left, 0), c)} left.`;
  }
  return undefined;
}

/** Dr 2000 (with the order's currency) / Cr 1100 in the Singapore book, both at the paid-on rate. */
export function postAdvance(a: { advance: Pick<Advance, "id" | "number" | "supplierId" | "currency" | "amount" | "paidOn">; rates: readonly RateRow[]; books: readonly Book[] }): PostResult {
  const { advance } = a;
  const book = a.books.find((b) => b.companyId === "co-sg");
  if (!book) return { refusal: "There is no book for co-sg." };
  const foreign = toMinor(advance.amount, advance.currency);
  const r = rateOn(a.rates, advance.currency, book.currency, advance.paidOn);
  if (r === undefined) return { refusal: `Add the ${advance.currency}→${book.currency} rate for ${advance.paidOn}` };
  const booked = convertUnits(foreign, r);
  const draft: JournalDraft = {
    companyId: "co-sg",
    date: advance.paidOn,
    source: { type: "supplier-advance", id: advance.id, key: sourceKey("supplier-advance", advance.id) },
    memo: `Advance ${advance.number} to ${advance.supplierId}`,
    lines: [
      { account: "2000", debit: booked, credit: 0, ...(advance.currency === book.currency ? {} : { fx: { currency: advance.currency, amount: foreign } }) },
      { account: "1100", debit: 0, credit: booked },
    ],
  };
  return { drafts: [draft] };
}
