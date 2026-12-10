import { localToday } from "@enzi/domain/dates";
import { isLate, lineRemaining, poTotals, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Requisition } from "@enzi/domain/procurement/requisition";
import { supplierPerformance } from "@enzi/domain/procurement/supplier-performance";

const OPEN = ["sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received"];
const COMMITTED = ["sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received", "received", "closed"];

/** First day of the current buying season: autumn–winter starts 1 Oct, spring–summer 1 Apr. */
export function seasonStart(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  if (month >= 10) return `${year}-10-01`;
  if (month <= 3) return `${year - 1}-10-01`;
  return `${year}-04-01`;
}

const valueInr = (po: PurchaseOrder) => poTotals(po).totalInr;
const sum = (pos: PurchaseOrder[]) => pos.reduce((s, p) => s + valueInr(p), 0);
const count = (pos: PurchaseOrder[], ...statuses: string[]) => pos.filter((p) => statuses.includes(p.status));

export interface LatePo {
  po: PurchaseOrder;
  /** YYYY-MM-DD of the oldest overdue line. */
  dueDate: string;
  daysLate: number;
}

export interface SupplierSpend {
  supplierId: string;
  orders: number;
  spendInr: number;
  shortPct: number | null;
}

export function buyingOverview(
  d: { pos: PurchaseOrder[]; rfqs: Rfq[]; requisitions: Requisition[]; awaitingDecision: number },
  today: string = localToday(),
) {
  const open = d.pos.filter((p) => OPEN.includes(p.status));
  const late: LatePo[] = d.pos
    .filter((p) => isLate(p, today))
    .map((po) => {
      const dueDate = po.lines.filter((l) => l.dueDate < today && lineRemaining(l) > 0).map((l) => l.dueDate).sort()[0];
      const days = Math.round((new Date(`${today}T00:00:00`).getTime() - new Date(`${dueDate}T00:00:00`).getTime()) / 86_400_000);
      return { po, dueDate, daysLate: days };
    })
    .sort((a, b) => b.daysLate - a.daysLate || a.po.number.localeCompare(b.po.number));

  const since = seasonStart(today);
  const committed = d.pos.filter((p) => COMMITTED.includes(p.status) && p.orderDate >= since);

  const bySupplier = new Map<string, PurchaseOrder[]>();
  for (const p of d.pos.filter((x) => COMMITTED.includes(x.status))) bySupplier.set(p.supplierId, [...(bySupplier.get(p.supplierId) ?? []), p]);
  const topSuppliers: SupplierSpend[] = [...bySupplier.entries()]
    .map(([supplierId, pos]) => ({
      supplierId,
      orders: pos.length,
      spendInr: sum(pos),
      shortPct: supplierPerformance(
        pos.flatMap((p) => p.lines.map((l) => ({ dueDate: l.dueDate, receivedAt: null, orderedQty: l.qty, receivedQty: l.receivedQty, valueInr: 0 }))),
      ).shortPct,
    }))
    .sort((a, b) => b.spendInr - a.spendInr)
    .slice(0, 5);

  return {
    openValueInr: sum(open),
    openCount: open.length,
    late,
    awaitingDecision: d.awaitingDecision,
    committedInr: sum(committed),
    committedSince: since,
    pipeline: {
      requisitionsToApprove: d.requisitions.filter((r) => r.status === "submitted").length,
      requisitionsApproved: d.requisitions.filter((r) => r.status === "approved").length,
      quotesOut: d.rfqs.filter((r) => r.status === "sent").length,
      quotesIn: d.rfqs.filter((r) => r.status === "quotes-in").length,
      sentOrConfirmed: count(d.pos, "sent", "materials-issued", "confirmed").length,
      sentOrConfirmedInr: sum(count(d.pos, "sent", "materials-issued", "confirmed")),
      inProduction: count(d.pos, "in-production").length,
      shipped: count(d.pos, "shipped").length,
      partlyReceived: count(d.pos, "partly-received").length,
      received: count(d.pos, "received").length,
    },
    topSuppliers,
  };
}
