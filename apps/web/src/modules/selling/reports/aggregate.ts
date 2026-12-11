import { localToday } from "@enzi/domain/dates";
import { RETURN_REASONS, RETURN_TYPES, type CustomerReturn, type ReturnReason, type ReturnType } from "@enzi/domain/sales/customer-return";
import { waitingQty, type Order } from "@enzi/domain/sales/order";
import { TENDER_METHODS } from "@enzi/domain/sales/till";

/** The local calendar day of a timestamp. */
export const dateOf = (iso: string) => localToday(new Date(iso));
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A YYYY-MM-DD date moved by whole days. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
/** Both ends included; an empty end is open. */
export const inRange = (day: string, from: string, to: string) => (from === "" || day >= from) && (to === "" || day <= to);

export const CHANNELS = [
  { key: "W", label: "Web" },
  { key: "BD", label: "Bandra" },
  { key: "KM", label: "Khan Market" },
  { key: "IN", label: "Indiranagar" },
  { key: "JH", label: "Jubilee Hills" },
] as const;
/** "MH-BD-2627-00001" is a Bandra till invoice: the series is the second part. A credit note's own series is CN, so its channel is read from the invoice it credits. */
export const seriesOf = (number: string) => number.split("-")[1] ?? "";

type Doc = { number: string; date: string; supplierGstin: string; lines: readonly { qty: number }[]; totals: { taxable: number; cgst: number; sgst: number; igst: number; total: number } };
export type Invoice = Doc;
export type CreditNote = Doc & { originalInvoiceNumber: string };
const pieces = (d: Doc) => d.lines.reduce((s, l) => s + l.qty, 0);

export interface SalesRow {
  channel: string;
  gross: number;
  credit: number;
  net: number;
  pieces: number;
}

/** Sales per channel for the days in range: invoices minus credit notes, rupees including GST; pieces are invoiced minus credited. */
export function salesByChannel(invoices: readonly Invoice[], notes: readonly CreditNote[], from: string, to: string): SalesRow[] {
  return CHANNELS.map((c) => {
    const inv = invoices.filter((i) => seriesOf(i.number) === c.key && inRange(i.date, from, to));
    const cn = notes.filter((n) => seriesOf(n.originalInvoiceNumber) === c.key && inRange(n.date, from, to));
    const gross = r2(inv.reduce((s, i) => s + i.totals.total, 0));
    const credit = r2(cn.reduce((s, n) => s + n.totals.total, 0));
    return { channel: c.key, gross, credit, net: r2(gross - credit), pieces: inv.reduce((s, i) => s + pieces(i), 0) - cn.reduce((s, n) => s + pieces(n), 0) };
  });
}

/** Per day and channel, only where something was sold or credited; oldest day first. */
export function dailySales(invoices: readonly Invoice[], notes: readonly CreditNote[], from: string, to: string): (SalesRow & { date: string })[] {
  const days = new Set([...invoices.map((i) => i.date), ...notes.map((n) => n.date)].filter((d) => inRange(d, from, to)));
  return [...days]
    .sort()
    .flatMap((date) => salesByChannel(invoices, notes, date, date).filter((r) => r.gross !== 0 || r.credit !== 0).map((r) => ({ ...r, date })));
}

export interface RegisterRow {
  gstin: string;
  kind: "Invoice" | "Credit note";
  number: string;
  date: string;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

/** Every invoice and credit note in range by supplier GSTIN; credit notes carry negative amounts. */
export function invoiceRegister(invoices: readonly Invoice[], notes: readonly CreditNote[], from: string, to: string): RegisterRow[] {
  const row = (d: Doc, kind: RegisterRow["kind"], sign: 1 | -1): RegisterRow => ({
    gstin: d.supplierGstin,
    kind,
    number: d.number,
    date: d.date,
    taxable: r2(sign * d.totals.taxable) + 0,
    cgst: r2(sign * d.totals.cgst) + 0,
    sgst: r2(sign * d.totals.sgst) + 0,
    igst: r2(sign * d.totals.igst) + 0,
    total: r2(sign * d.totals.total) + 0,
  });
  return [...invoices.map((i) => row(i, "Invoice", 1)), ...notes.map((n) => row(n, "Credit note", -1))]
    .filter((r) => inRange(r.date, from, to))
    .sort((a, b) => a.gstin.localeCompare(b.gstin) || a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}

export interface CreditNoteRow {
  number: string;
  date: string;
  originalInvoiceNumber: string;
  taxable: number;
  tax: number;
  total: number;
}

export function creditNoteRegister(notes: readonly CreditNote[], from: string, to: string): CreditNoteRow[] {
  return notes
    .filter((n) => inRange(n.date, from, to))
    .map((n) => ({ number: n.number, date: n.date, originalInvoiceNumber: n.originalInvoiceNumber, taxable: n.totals.taxable, tax: r2(n.totals.total - n.totals.taxable), total: n.totals.total }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
}

const NOT_SHIPPED = ["paid", "reserved", "waiting", "picked", "packed"];
export interface UnshippedRow {
  orderId: string;
  number: string;
  paidOn: string;
  paid: number;
  ageDays: number;
  waiting: number;
  reserved: number;
}

/** Orders with nothing shipped yet, paid in range, oldest first. `status` is the order's status, which the caller works out with its shipments. */
export function unshippedOrders(orders: readonly Order[], status: (o: Order) => string, today: string, from: string, to: string): UnshippedRow[] {
  return orders
    .filter((o) => NOT_SHIPPED.includes(status(o)) && inRange(dateOf(o.payment.paidAt), from, to))
    .map((o) => {
      const live = o.lines.filter((l) => l.cancelledQty < l.qty);
      const paidOn = dateOf(o.payment.paidAt);
      return {
        orderId: o.id,
        number: o.number,
        paidOn,
        paid: r2(o.payment.amount + o.payment.storeCredit),
        ageDays: Math.max(0, daysBetween(paidOn, today)),
        waiting: live.reduce((s, l) => s + waitingQty(l), 0),
        reserved: live.reduce((s, l) => s + l.reservedQty, 0),
      };
    })
    .sort((a, b) => b.ageDays - a.ageDays || a.number.localeCompare(b.number));
}

type ReturnLike = Pick<CustomerReturn, "type" | "status" | "lines" | "orderId"> & { createdAt: string };

/** Returned pieces over shipped pieces in the last `days` days (today included), web returns only (customer-asked and refused delivery; not store, not declined). With nothing shipped the rate is 0, never NaN. */
export function returnsRate(returns: readonly ReturnLike[], shipments: readonly { shippedAt?: string; lines: readonly { qty: number }[] }[], today: string, days = 30) {
  const from = addDays(today, 1 - days);
  const returned = returns
    .filter((r) => r.type !== "store" && r.status !== "declined" && inRange(dateOf(r.createdAt), from, today))
    .reduce((s, r) => s + r.lines.reduce((t, l) => t + l.qty, 0), 0);
  const shipped = shipments.filter((s) => s.shippedAt && inRange(s.shippedAt, from, today)).reduce((n, s) => n + s.lines.reduce((t, l) => t + l.qty, 0), 0);
  return { returned, shipped, rate: shipped === 0 ? 0 : returned / shipped };
}

export interface ReasonRow {
  type: ReturnType;
  reason: ReturnReason;
  pieces: number;
  value: number;
}

/** Pieces and value (at the order's prices, through `priceOf`) per type and reason, for returns made in range and not declined; only combinations that occur. */
export function returnsByReason(returns: readonly ReturnLike[], priceOf: (orderId: string, skuId: string) => number, from: string, to: string): ReasonRow[] {
  const sums = new Map<string, ReasonRow>();
  for (const r of returns.filter((x) => x.status !== "declined" && inRange(dateOf(x.createdAt), from, to))) {
    for (const l of r.lines) {
      const key = `${r.type}|${l.reason}`;
      const hit = sums.get(key) ?? { type: r.type, reason: l.reason, pieces: 0, value: 0 };
      hit.pieces += l.qty;
      hit.value = r2(hit.value + l.qty * priceOf(r.orderId, l.skuId));
      sums.set(key, hit);
    }
  }
  return [...sums.values()].sort((a, b) => RETURN_TYPES.indexOf(a.type) - RETURN_TYPES.indexOf(b.type) || RETURN_REASONS.indexOf(a.reason) - RETURN_REASONS.indexOf(b.reason));
}

type Amounts = Record<(typeof TENDER_METHODS)[number], number>;
type Session = { id: string; storeId: string; openedAt: string; status: string; counted?: Amounts; expected?: Amounts };
const total = (a: Amounts) => r2(TENDER_METHODS.reduce((s, m) => s + a[m], 0));
const differs = (s: Pick<Session, "counted" | "expected">) => !!s.counted && !!s.expected && TENDER_METHODS.some((m) => Math.round((s.counted![m] - s.expected![m]) * 100) !== 0);

/** Closed sessions with a difference that finance has not reviewed yet. */
export const openDifferences = (sessions: readonly Session[]) => sessions.filter((s) => s.status === "closed" && differs(s));

export interface TillRow {
  sessionId: string;
  storeId: string;
  date: string;
  expected: number | "";
  counted: number | "";
  difference: number | "";
  status: string;
}

/** Till sessions opened in range, newest first; amounts are all tender methods together and stay empty until the till is closed. */
export function tillRows(sessions: readonly Session[], from: string, to: string): TillRow[] {
  return sessions
    .filter((s) => inRange(dateOf(s.openedAt), from, to))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
    .map((s) => {
      const closed = s.counted && s.expected;
      return {
        sessionId: s.id,
        storeId: s.storeId,
        date: dateOf(s.openedAt),
        expected: closed ? total(s.expected!) : "",
        counted: closed ? total(s.counted!) : "",
        difference: closed ? r2(total(s.counted!) - total(s.expected!)) : "",
        status: s.status,
      };
    });
}
