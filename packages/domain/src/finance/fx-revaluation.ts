/** Unrealised FX on open foreign-currency supplier payables in the Singapore book (E24 R5-R7, ADR-230, ADR-231). */
import { sourceKey, type Journal } from "./journal";
import { convertUnits, rateOn, type RateRow } from "./money";
import type { PayableInvoice, PayableNote, RunRef } from "./payables";
import { PAYING_COMPANY } from "./payment-run";
import type { JournalDraft } from "./post-buying";
import type { CreditEvent } from "./vendor-credit";

export const REVALUATION_SOURCE = "fx-revaluation";
const BOOK_CURRENCY = "SGD";

export type RevaluationType = "supplier-invoice" | "jobber-bill" | "debit-note";
/** A payment run with the day it was paid. */
export type DatedRun = RunRef & { paidOn?: string };

/** One open document. A credit has negative amounts. */
export interface OpenPayable {
  type: RevaluationType;
  id: string;
  number: string;
  supplierId: string;
  currency: string;
  /** What we owe, in minor units of `currency`. */
  foreignMinor: number;
  /** What account 2000 holds for it on the as-of date, in SGD minor units. */
  bookedMinor: number;
}

/**
 * The documents revalued on `asOf`: foreign-currency supplier invoices, jobber bills, debit notes and credited credit note requests that are
 * on account 2000 (`booked` answers for that day) and still open. Settled means in a paid run, or a settlement or refund event, dated on or
 * before `asOf`; a document marked paid or settled with no dated run or event counts as settled. Advances and goods returns are left out.
 */
export function openForeignPayables(a: {
  invoices: readonly PayableInvoice[];
  jobberBills: readonly PayableInvoice[];
  notes: readonly PayableNote[];
  runs: readonly DatedRun[];
  creditEvents: readonly Pick<CreditEvent, "kind" | "subjectId" | "creditIds" | "date">[];
  booked: (type: RevaluationType, id: string) => number | undefined;
  asOf: string;
}): OpenPayable[] {
  const settled = (id: string, marked: boolean) => {
    const dates = [
      ...a.runs.filter((r) => r.status === "paid" && r.items.some((i) => i.invoiceIds.includes(id) || i.creditNoteIds.includes(id))).flatMap((r) => (r.paidOn ? [r.paidOn] : [])),
      ...a.creditEvents.filter((e) => e.subjectId === id || e.creditIds.includes(id)).map((e) => e.date),
    ];
    return dates.length > 0 ? dates.some((d) => d <= a.asOf) : marked;
  };
  const out: OpenPayable[] = [];
  const add = (type: RevaluationType, d: PayableInvoice | PayableNote, sign: 1 | -1, marked: boolean) => {
    if (d.currency === BOOK_CURRENCY || settled(d.id, marked)) return;
    const bookedMinor = a.booked(type, d.id);
    if (bookedMinor === undefined || (bookedMinor === 0 && d.totalMinor === 0)) return;
    out.push({ type, id: d.id, number: d.number, supplierId: d.supplierId, currency: d.currency, foreignMinor: sign * d.totalMinor + 0, bookedMinor });
  };
  for (const i of a.invoices) add("supplier-invoice", i, 1, i.status === "paid");
  for (const b of a.jobberBills) add("jobber-bill", b, 1, b.status === "paid");
  for (const n of a.notes) {
    if (n.type === "debit-note" || (n.type === "credit-note-request" && n.credited)) add("debit-note", n, -1, n.status === "settled");
  }
  return out;
}

export interface RevaluedPayable extends OpenPayable {
  valueMinor: number;
  differenceMinor: number;
}

export interface CurrencyRevaluation {
  currency: string;
  foreignMinor: number;
  bookedMinor: number;
  /** Absent when nothing in this currency is open any more. */
  rate?: number;
  rateDate?: string;
  valueMinor: number;
  /** Value less booked: above zero means we owe more. */
  differenceMinor: number;
  /** What this month's earlier revaluations posted. */
  postedMinor: number;
  toPostMinor: number;
}

export type Revaluation = { ok: true; currencies: CurrencyRevaluation[]; items: RevaluedPayable[] } | { ok: false; error: string };

/** The day of the rate `rateOn` uses: the latest direct row on or before `date`, else the latest reverse row. */
function rateDateOf(rates: readonly RateRow[], from: string, to: string, date: string): string | undefined {
  const latest = (a: string, b: string) => rates.filter((r) => r.from === a && r.to === b && r.date <= date).map((r) => r.date).sort().pop();
  return latest(from, to) ?? latest(to, from);
}

/** This month's revaluation journals (not their reversals, which are manual). */
export const revaluationJournals = (journals: readonly Journal[], periodId: string): Journal[] =>
  journals.filter((j) => j.companyId === PAYING_COMPANY && j.source !== "manual" && j.source.type === REVALUATION_SOURCE && j.source.id === periodId);

/** Values the open items at the rate on `asOf` and takes off what `posted` (this month's revaluation journals) already holds, per currency. */
export function revalue(a: { items: readonly OpenPayable[]; posted: readonly Journal[]; rates: readonly RateRow[]; asOf: string }): Revaluation {
  const posted = new Map<string, number>();
  for (const l of a.posted.flatMap((j) => j.lines)) {
    if (l.account === "2000" && l.fx) posted.set(l.fx.currency, (posted.get(l.fx.currency) ?? 0) + l.credit - l.debit);
  }
  const items: RevaluedPayable[] = [];
  const currencies: CurrencyRevaluation[] = [];
  for (const currency of [...new Set([...a.items.map((i) => i.currency), ...posted.keys()])].sort()) {
    const own = a.items.filter((i) => i.currency === currency);
    let rate: number | undefined;
    if (own.length > 0) {
      rate = rateOn(a.rates, currency, BOOK_CURRENCY, a.asOf);
      if (rate === undefined) return { ok: false, error: `Add the ${currency}→${BOOK_CURRENCY} rate for ${a.asOf}.` };
    }
    const sum = { foreignMinor: 0, bookedMinor: 0, valueMinor: 0 };
    for (const i of own) {
      const valueMinor = convertUnits(i.foreignMinor, rate!);
      items.push({ ...i, valueMinor, differenceMinor: valueMinor - i.bookedMinor });
      sum.foreignMinor += i.foreignMinor;
      sum.bookedMinor += i.bookedMinor;
      sum.valueMinor += valueMinor;
    }
    const differenceMinor = sum.valueMinor - sum.bookedMinor;
    const postedMinor = posted.get(currency) ?? 0;
    currencies.push({
      currency,
      ...sum,
      ...(rate === undefined ? {} : { rate, rateDate: rateDateOf(a.rates, currency, BOOK_CURRENCY, a.asOf)! }),
      differenceMinor,
      postedMinor,
      toPostMinor: differenceMinor - postedMinor,
    });
  }
  return { ok: true, currencies, items };
}

/**
 * The period's `n`th revaluation, dated `date`: we owe more is Dr 6900 / Cr 2000, less is Dr 2000 / Cr 4900, per currency.
 * Undefined when there is nothing to post.
 */
export function revaluationDraft(a: { periodId: string; date: string; n: number; currencies: readonly CurrencyRevaluation[] }): JournalDraft | undefined {
  const lines = a.currencies.flatMap(({ currency, toPostMinor: d }) => {
    if (d === 0) return [];
    const fx = { currency, amount: 0 };
    const amount = Math.abs(d);
    return [
      { account: d > 0 ? "6900" : "2000", debit: amount, credit: 0, fx },
      { account: d > 0 ? "2000" : "4900", debit: 0, credit: amount, fx },
    ];
  });
  if (lines.length === 0) return undefined;
  return {
    companyId: PAYING_COMPANY,
    date: a.date,
    source: { type: REVALUATION_SOURCE, id: a.periodId, key: sourceKey(REVALUATION_SOURCE, a.periodId, String(a.n)) },
    memo: `Unrealised FX on open payables, ${a.periodId}`,
    lines,
  };
}
