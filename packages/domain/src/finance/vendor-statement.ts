import type { PayableInvoice, PayableNote } from "./payables";
import type { PaymentRun } from "./payment-run";
import type { CreditEvent } from "./vendor-credit";

type CreditType = Exclude<PayableNote["type"], "goods-return">;
export type StatementKind = "invoice" | CreditType | "payment" | "refund";

export interface StatementRow {
  date: string;
  kind: StatementKind;
  /** The invoice or note number; for a payment, the item's bank reference; for a refund, the refunded credit's number. */
  reference: string;
  /** Minor units. A debit lowers what we owe, a credit raises it. */
  debit: number;
  credit: number;
  /** What we owe after this row. */
  balance: number;
}

export interface VendorStatement {
  opening: number;
  rows: StatementRow[];
  closing: number;
}

export interface StatementInput {
  invoices: readonly (PayableInvoice & { invoiceDate: string })[];
  notes: readonly PayableNote[];
  runs: readonly Pick<PaymentRun, "status" | "currency" | "paidOn" | "items">[];
  /** Saved credit events; only the refunds add a row. */
  events: readonly Pick<CreditEvent, "kind" | "date" | "creditIds">[];
  supplierId: string;
  currency: string;
  from: string;
  to: string;
}

/** A goods return is not money off; a credit note request counts once the supplier has credited it. */
const isDebit = (n: PayableNote): n is PayableNote & { type: CreditType } =>
  (n.status === "acknowledged" || n.status === "settled") && (n.type === "debit-note" || n.type === "advance" || (n.type === "credit-note-request" && n.credited === true));

const RANK = (k: StatementKind) => (k === "invoice" ? 0 : k === "payment" ? 2 : k === "refund" ? 3 : 1);

/**
 * One supplier's account in one currency, built from documents (ADR-217): every invoice but a draft, acknowledged or settled
 * credits, paid runs, and refunds,
 * which put a refunded credit back. Same day: invoices, then notes, then payments, then refunds, then number.
 */
export function vendorStatement({ invoices, notes, runs, events, supplierId, currency, from, to }: StatementInput): VendorStatement {
  const mine = (d: { supplierId: string; currency: string }) => d.supplierId === supplierId && d.currency === currency;
  const debits = notes.filter(isDebit).filter(mine);
  const all: Omit<StatementRow, "balance">[] = [
    ...invoices
      .filter((i) => mine(i) && i.status !== "draft" && i.status !== "rejected")
      .map((i) => ({ date: i.invoiceDate, kind: "invoice" as const, reference: i.number, debit: 0, credit: i.totalMinor })),
    ...debits.map((n) => ({ date: n.raisedOn, kind: n.type, reference: n.number, debit: n.totalMinor, credit: 0 })),
    ...runs
      .filter((r) => r.status === "paid" && r.currency === currency)
      .flatMap((r) =>
        r.items
          .filter((i) => i.supplierId === supplierId)
          .map((i) => ({ date: r.paidOn!, kind: "payment" as const, reference: i.reference, debit: i.amountMinor, credit: 0 })),
      ),
    ...events
      .filter((e) => e.kind === "refund")
      .flatMap((e) =>
        debits.filter((n) => e.creditIds.includes(n.id)).map((n) => ({ date: e.date, kind: "refund" as const, reference: n.number, debit: 0, credit: n.totalMinor })),
      ),
  ].sort((a, b) => a.date.localeCompare(b.date) || RANK(a.kind) - RANK(b.kind) || a.reference.localeCompare(b.reference));

  const opening = all.filter((r) => r.date < from).reduce((s, r) => s + r.credit - r.debit, 0);
  let balance = opening;
  const rows = all.filter((r) => r.date >= from && r.date <= to).map((r) => ({ ...r, balance: (balance += r.credit - r.debit) }));
  return { opening, rows, closing: balance };
}
