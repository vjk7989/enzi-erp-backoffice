import { isoDayMs } from "../dates";
import type { InvoiceStatus } from "../procurement/supplier-invoice";
import type { ReturnNote } from "../procurement/return-note";

/** What a payment run is, as far as payables need to know (the full run lives in payment-run.ts). */
export interface RunRef {
  status: "draft" | "approved" | "file-generated" | "paid" | "cancelled";
  items: readonly { invoiceIds: readonly string[]; creditNoteIds: readonly string[] }[];
}

/** A supplier invoice as payables see it: the total in minor units of its own currency. */
export interface PayableInvoice {
  id: string;
  number: string;
  supplierId: string;
  poId: string;
  dueDate: string;
  status: InvoiceStatus;
  currency: string;
  /** What we owe the supplier: the billed total less any TDS. */
  totalMinor: number;
  /** Set only when TDS was deducted, for display: the billed total and the TDS. */
  grossMinor?: number;
  tdsMinor?: number;
}

/** What to call this payable. A jobber bill has no order behind it (poId is empty). */
export const payableWord = (i: Pick<PayableInvoice, "poId">): "Jobber bill" | "Invoice" => (i.poId === "" ? "Jobber bill" : "Invoice");

/** A debit note as payables see it: a credit of `totalMinor` against what we owe the supplier. */
export interface PayableNote {
  id: string;
  number: string;
  supplierId: string;
  type: ReturnNote["type"] | "advance";
  status: ReturnNote["status"];
  raisedOn: string;
  currency: string;
  totalMinor: number;
  poId?: string;
  /** A credit note request the supplier has credited. */
  credited?: boolean;
  /** The invoice this credit is applied to. */
  appliedTo?: string;
}

/** Runs that still hold their invoices and credits: not yet cancelled and not yet paid. */
export const LIVE_RUN_STATUSES = ["draft", "approved", "file-generated"] as const;
const isLive = (r: RunRef) => (LIVE_RUN_STATUSES as readonly string[]).includes(r.status);

/** Ids of the invoices a run holds: live runs hold them, paid runs spent them; only a cancelled run frees them. */
export function invoicesInLiveRuns(runs: readonly RunRef[]): Set<string> {
  return new Set(runs.filter((r) => isLive(r) || r.status === "paid").flatMap((r) => r.items.flatMap((i) => i.invoiceIds)));
}

/** Ids of the credit notes a run has used up: live runs hold them, paid runs spent them. */
export function creditsInRuns(runs: readonly RunRef[]): Set<string> {
  return new Set(runs.filter((r) => isLive(r) || r.status === "paid").flatMap((r) => r.items.flatMap((i) => i.creditNoteIds)));
}

/** Acknowledged debit notes, credited credit note requests and open advances (an advance is mapped to "acknowledged" while open). */
export const isOpenCredit = (n: Pick<PayableNote, "type" | "status" | "credited">) =>
  n.status === "acknowledged" && (n.type === "debit-note" || n.type === "advance" || (n.type === "credit-note-request" && n.credited === true));

/** Approved invoices with something owed (TDS can take all of it) that no live or paid run holds: overdue first (oldest due date first), then by due date, then number. */
export function paymentsDue(invoices: readonly PayableInvoice[], runs: readonly RunRef[], today: string): PayableInvoice[] {
  const taken = invoicesInLiveRuns(runs);
  const overdue = (i: PayableInvoice) => i.dueDate < today;
  return invoices
    .filter((i) => i.status === "approved" && i.totalMinor !== 0 && !taken.has(i.id))
    .sort((a, b) => Number(overdue(b)) - Number(overdue(a)) || a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number));
}

/** Acknowledged debit notes not yet applied in a run. */
export function openCredits(notes: readonly PayableNote[], runs: readonly RunRef[]): PayableNote[] {
  const used = creditsInRuns(runs);
  return notes.filter((n) => isOpenCredit(n) && !used.has(n.id) && !n.appliedTo);
}

/** What credits applied to this invoice come to, in minor units. */
export const appliedCreditMinor = (invoiceId: string, notes: readonly PayableNote[]): number =>
  notes.filter((n) => n.appliedTo === invoiceId).reduce((s, n) => s + n.totalMinor, 0);

export const AGEING_BUCKETS = ["notDue", "d1to30", "d31to60", "d61to90", "d90plus"] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export type AgeingRow = Record<AgeingBucket, number> & { total: number };
export interface SupplierAgeing extends AgeingRow {
  supplierId: string;
}
export interface CurrencyAgeing {
  currency: string;
  suppliers: SupplierAgeing[];
  totals: AgeingRow;
}

const blank = (): AgeingRow => ({ notDue: 0, d1to30: 0, d31to60: 0, d61to90: 0, d90plus: 0, total: 0 });

/** The bucket of an amount due on `due`, seen on `asOf`. */
export function bucketOf(due: string, asOf: string): AgeingBucket {
  const days = Math.floor((isoDayMs(asOf) - isoDayMs(due)) / 86_400_000);
  if (days <= 0) return "notDue";
  if (days <= 30) return "d1to30";
  if (days <= 60) return "d31to60";
  if (days <= 90) return "d61to90";
  return "d90plus";
}

/** Amounts per party and currency by days past due: currencies in code order, parties in id order. */
export function ageingOf(
  rows: readonly { partyId: string; currency: string; due: string; minor: number }[],
  asOf: string,
): { currency: string; parties: (AgeingRow & { partyId: string })[]; totals: AgeingRow }[] {
  const byCcy = new Map<string, Map<string, AgeingRow>>();
  for (const { partyId, currency, due, minor } of rows) {
    const parties = byCcy.get(currency) ?? new Map<string, AgeingRow>();
    byCcy.set(currency, parties);
    const row = parties.get(partyId) ?? blank();
    parties.set(partyId, row);
    row[bucketOf(due, asOf)] += minor;
    row.total += minor;
  }
  return [...byCcy.keys()].sort().map((currency) => {
    const parties = [...byCcy.get(currency)!].sort(([a], [b]) => a.localeCompare(b)).map(([partyId, row]) => ({ partyId, ...row }));
    const totals = blank();
    for (const p of parties) for (const k of [...AGEING_BUCKETS, "total"] as const) totals[k] += p[k];
    return { currency, parties, totals };
  });
}

/**
 * What we owe each supplier on `asOf`, by days past the due date, per currency. Approved and on-hold invoices count;
 * open debit notes count as negative amounts, aged from the day they were raised. Suppliers in id order.
 */
export function apAgeing(invoices: readonly PayableInvoice[], notes: readonly PayableNote[], asOf: string): CurrencyAgeing[] {
  const rows = [
    ...invoices
      .filter((i) => i.status === "approved" || i.status === "on-hold")
      .map((i) => ({ partyId: i.supplierId, currency: i.currency, due: i.dueDate, minor: i.totalMinor })),
    ...notes.filter(isOpenCredit).map((n) => ({ partyId: n.supplierId, currency: n.currency, due: n.raisedOn, minor: -n.totalMinor })),
  ];
  return ageingOf(rows, asOf).map(({ currency, parties, totals }) => ({
    currency,
    suppliers: parties.map(({ partyId, ...row }) => ({ supplierId: partyId, ...row })),
    totals,
  }));
}
