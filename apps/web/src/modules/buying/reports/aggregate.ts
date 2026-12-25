import type { Material } from "@enzi/domain";
import {
  PO_STATUSES,
  isCommitted,
  isLate,
  lineRemaining,
  lineSubtotal,
  lineTax,
  poTotals,
  type PoStatus,
  type PurchaseOrder,
} from "@enzi/domain/procurement/purchase-order";
import { returnTotals, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { supplierOrderLines, type Receipt } from "@enzi/domain/procurement/receipt";
import { invoiceSubtotal, matchInvoice, type SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import {
  claimPct,
  leadTimeVarianceDays,
  qcPassPct,
  standing,
  supplierPerformance,
  type SupplierOrderLine,
  type SupplierStanding,
} from "@enzi/domain/procurement/supplier-performance";

export interface ReportFilter {
  /** YYYY-MM-DD, inclusive. */
  from: string;
  /** YYYY-MM-DD, inclusive. */
  to: string;
  /** Buying company id; empty means both companies. */
  companyId: string;
}

const day = (s: string) => s.slice(0, 10);

/** Inclusive on both ends. Dates are YYYY-MM-DD strings, so text order is date order. */
export const inRange = (date: string, from: string, to: string) => day(date) >= from && day(date) <= to;

const forCompany = (po: Pick<PurchaseOrder, "companyId">, companyId: string) => !companyId || po.companyId === companyId;

/** Orders placed in the range for the chosen company. */
export function filterPos(pos: readonly PurchaseOrder[], f: ReportFilter): PurchaseOrder[] {
  return pos.filter((p) => forCompany(p, f.companyId) && inRange(p.orderDate, f.from, f.to));
}

/** Orders that count as spend: not a draft, not waiting for approval, not cancelled. */
const committed = isCommitted;

/* ---------- PO status ---------- */

export interface StatusRow {
  status: PoStatus;
  count: number;
  valueInr: number;
}

/** One row per status in lifecycle order, with zero rows kept so the table always has the same shape. */
export function poStatusSummary(pos: readonly PurchaseOrder[]): StatusRow[] {
  return PO_STATUSES.map((status) => {
    const of = pos.filter((p) => p.status === status);
    return { status, count: of.length, valueInr: of.reduce((s, p) => s + poTotals(p).totalInr, 0) };
  });
}

/* ---------- late orders ---------- */

export interface LateRow {
  po: PurchaseOrder;
  daysLate: number;
}

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Late orders as of `today` for the chosen company (dates do not apply: late is a state, not a period), worst first. */
export function latePos(pos: readonly PurchaseOrder[], today: string, companyId: string): LateRow[] {
  return pos
    .filter((p) => forCompany(p, companyId) && isLate(p, today))
    .map((po) => ({
      po,
      daysLate: Math.max(...po.lines.filter((l) => l.dueDate < today && lineRemaining(l) > 0).map((l) => daysBetween(l.dueDate, today))),
    }))
    .sort((a, b) => b.daysLate - a.daysLate || a.po.number.localeCompare(b.po.number));
}

/* ---------- receipts register ---------- */

export interface ReceiptRow {
  receipt: Receipt;
  po: PurchaseOrder | undefined;
}

/** Posted receipts in the range; the company comes from the receipt's order. Newest first. */
export function receiptRegister(receipts: readonly Receipt[], pos: readonly PurchaseOrder[], f: ReportFilter): ReceiptRow[] {
  return receipts
    .filter((r) => r.status === "posted" && inRange(r.receivedOn, f.from, f.to))
    .map((receipt) => ({ receipt, po: pos.find((p) => p.id === receipt.poId) }))
    .filter((r) => !f.companyId || r.po?.companyId === f.companyId)
    .sort((a, b) => b.receipt.receivedOn.localeCompare(a.receipt.receivedOn) || b.receipt.number.localeCompare(a.receipt.number));
}

/* ---------- invoice register ---------- */

export interface InvoiceRow {
  invoice: SupplierInvoice;
  po: PurchaseOrder | undefined;
  /** What the supplier billed (lines at the billed rate), in rupees at the order's rate. */
  billedInr: number;
  /** Over-billed amount from the three-way match in rupees; positive means billed too much. */
  differenceInr: number;
}

/** Invoices dated in the range; the company comes from the invoice's order. Newest first. */
export function invoiceRegister(invoices: readonly SupplierInvoice[], pos: readonly PurchaseOrder[], f: ReportFilter): InvoiceRow[] {
  return invoices
    .filter((i) => inRange(i.invoiceDate, f.from, f.to))
    .map((invoice) => {
      const po = pos.find((p) => p.id === invoice.poId);
      const fx = po?.fxRate ?? 1;
      const difference = po && invoice.status !== "rejected" ? matchInvoice(po, invoice, invoices.filter((o) => o.poId === invoice.poId)).difference : 0;
      return { invoice, po, billedInr: Math.round(invoiceSubtotal(invoice) * fx), differenceInr: Math.round(difference * fx) };
    })
    .filter((r) => !f.companyId || r.po?.companyId === f.companyId)
    .sort((a, b) => b.invoice.invoiceDate.localeCompare(a.invoice.invoiceDate) || b.invoice.number.localeCompare(a.invoice.number));
}

/* ---------- supplier performance ---------- */

export interface SupplierRow {
  supplierId: string;
  orders: number;
  onTimePct: number | null;
  shortPct: number | null;
  spendInr: number;
}

/**
 * Per supplier: orders, on-time %, short % and spend. A line counts once it has goods in or its due date has passed,
 * so an order not yet due is not held against the supplier. Spend is the order totals.
 */
export function supplierRows(
  pos: readonly PurchaseOrder[],
  receipts: readonly Receipt[],
  today: string,
): SupplierRow[] {
  const posted = receipts.filter((r) => r.status === "posted");
  const lastReceived = (poId: string, lineId: string): string | null => {
    const dates = posted.filter((r) => r.poId === poId && r.lines.some((l) => l.poLineId === lineId && l.qty > 0)).map((r) => r.receivedOn);
    return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
  };
  const bySupplier = new Map<string, PurchaseOrder[]>();
  for (const p of pos.filter(committed)) bySupplier.set(p.supplierId, [...(bySupplier.get(p.supplierId) ?? []), p]);

  return [...bySupplier.entries()]
    .map(([supplierId, orders]) => {
      const lines: SupplierOrderLine[] = orders.flatMap((p) =>
        p.lines
          .filter((l) => l.receivedQty > 0 || l.dueDate < today)
          .map((l) => ({
            dueDate: l.dueDate,
            receivedAt: lastReceived(p.id, l.id),
            orderedQty: l.qty,
            receivedQty: l.receivedQty,
            valueInr: Math.round(lineSubtotal(l) * p.fxRate),
          })),
      );
      const perf = supplierPerformance(lines);
      return {
        supplierId,
        orders: orders.length,
        onTimePct: perf.onTimePct,
        shortPct: perf.shortPct,
        spendInr: orders.reduce((s, p) => s + poTotals(p).totalInr, 0),
      };
    })
    .sort((a, b) => b.spendInr - a.spendInr || a.supplierId.localeCompare(b.supplierId));
}

export interface ScorecardRow extends SupplierRow {
  qcPassPct: number | null;
  claimPct: number | null;
  leadVarianceDays: number | null;
  standing: SupplierStanding;
  reason: string;
}

/** `supplierRows` plus QC pass rate, claims, lead-time variance and standing, over the same committed orders. */
export function scorecardRows(
  pos: readonly PurchaseOrder[],
  receipts: readonly Receipt[],
  returns: readonly ReturnNote[],
  today: string,
): ScorecardRow[] {
  return supplierRows(pos, receipts, today).map((row) => {
    const orders = pos.filter((p) => committed(p) && p.supplierId === row.supplierId);
    const ids = new Set(orders.map((p) => p.id));
    const qcLines = receipts.filter((r) => r.status === "posted" && ids.has(r.poId)).flatMap((r) => r.lines);
    const claims = returns.filter((n) => ids.has(n.poId)).reduce((s, n) => s + returnTotals(n).totalInr, 0);
    const claim = claimPct(claims, orders.reduce((s, p) => s + poTotals(p).totalInr, 0));
    const qc = qcPassPct(qcLines);
    return {
      ...row,
      qcPassPct: qc,
      claimPct: claim,
      leadVarianceDays: leadTimeVarianceDays(supplierOrderLines(orders, receipts)),
      ...standing({ orders: row.orders, onTimePct: row.onTimePct, qcPassPct: qc, claimPct: claim }),
    };
  });
}

/* ---------- spend ---------- */

export interface SpendRow {
  key: string;
  spendInr: number;
}

/** Spend by supplier: order totals (charges included) in rupees at each order's own rate. Largest first. */
export function spendBySupplier(pos: readonly PurchaseOrder[]): SpendRow[] {
  const sums = new Map<string, number>();
  for (const p of pos.filter(committed)) sums.set(p.supplierId, (sums.get(p.supplierId) ?? 0) + poTotals(p).totalInr);
  return sorted(sums);
}

/** Spend by material kind: line value plus tax in rupees. Order charges are not split across kinds. */
export function spendByKind(pos: readonly PurchaseOrder[], material: (id: string) => Pick<Material, "kind"> | undefined): SpendRow[] {
  const sums = new Map<string, number>();
  for (const p of pos.filter(committed)) {
    for (const l of p.lines) {
      const kind = material(l.materialId)?.kind ?? "unknown";
      sums.set(kind, (sums.get(kind) ?? 0) + Math.round((lineSubtotal(l) + lineTax(l)) * p.fxRate));
    }
  }
  return sorted(sums);
}

const sorted = (sums: Map<string, number>): SpendRow[] =>
  [...sums.entries()].map(([key, spendInr]) => ({ key, spendInr })).sort((a, b) => b.spendInr - a.spendInr || a.key.localeCompare(b.key));

/* ---------- PO tracking ---------- */

export interface TrackingRow {
  po: PurchaseOrder;
  lineId: string;
  materialId: string;
  ordered: number;
  received: number;
  /** Zero until orders can be cancelled by line. */
  cancelled: number;
  pending: number;
  dueDate: string;
  late: boolean;
}

/** One row per line of every order placed in the range that is not a draft or cancelled; pending = ordered − received − cancelled; late = something pending past its due date. */
export function poTracking(pos: readonly PurchaseOrder[], today: string, f: ReportFilter): TrackingRow[] {
  return filterPos(pos, f)
    .filter(committed)
    .sort((a, b) => a.number.localeCompare(b.number))
    .flatMap((po) =>
      po.lines.map((l) => {
        const pending = lineRemaining(l);
        return { po, lineId: l.id, materialId: l.materialId, ordered: l.qty, received: l.receivedQty, cancelled: l.cancelledQty ?? 0, pending, dueDate: l.dueDate, late: pending > 0 && l.dueDate < today };
      }),
    );
}

/* ---------- returns register ---------- */

export interface ReturnRow {
  note: ReturnNote;
  po: PurchaseOrder | undefined;
  amountInr: number;
  ageDays: number;
}

/** Return notes raised in the range; the company comes from the note's order. Newest first. */
export function returnsRegister(notes: readonly ReturnNote[], pos: readonly PurchaseOrder[], today: string, f: ReportFilter): ReturnRow[] {
  return notes
    .filter((n) => inRange(n.raisedOn, f.from, f.to))
    .map((note) => ({ note, po: pos.find((p) => p.id === note.poId), amountInr: returnTotals(note).totalInr, ageDays: daysBetween(note.raisedOn, today) }))
    .filter((r) => !f.companyId || r.po?.companyId === f.companyId)
    .sort((a, b) => b.note.raisedOn.localeCompare(a.note.raisedOn) || b.note.number.localeCompare(a.note.number));
}
