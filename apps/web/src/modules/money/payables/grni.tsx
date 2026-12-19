"use client";

import { convertUnits, formatMinor, rateOn, toMinor, type RateRow } from "@enzi/domain/finance/money";
import { round2, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { DataTable } from "@enzi/ui";

export interface GrniRow {
  id: string;
  poId: string;
  poNumber: string;
  companyId: string;
  supplierId: string;
  lineId: string;
  materialId: string;
  qty: number;
  currency: string;
  valueMinor: number;
  /** Singapore dollars at the newest rate on or before today; undefined when there is no rate. */
  sgdMinor?: number;
}

const OPEN_STATUSES = new Set<PurchaseOrder["status"]>(["draft", "pending-approval", "cancelled"]);

/** Goods received and not yet invoiced: per order line, (received − invoiced) × the rate after discount, before tax. */
export function grniRows(pos: readonly PurchaseOrder[], rates: readonly RateRow[], today: string): GrniRow[] {
  const rows: GrniRow[] = [];
  for (const po of pos) {
    if (OPEN_STATUSES.has(po.status)) continue;
    if (po.kind === "service") continue; // services never touch 2100
    const rate = rateOn(rates, po.currency, "SGD", today);
    for (const l of po.lines) {
      const qty = round2(l.receivedQty - l.invoicedQty);
      if (qty <= 0) continue;
      const valueMinor = toMinor(round2(qty * l.rate * (1 - (l.discountPct ?? 0) / 100)), po.currency);
      rows.push({
        id: l.id,
        poId: po.id,
        poNumber: po.number,
        companyId: po.companyId,
        supplierId: po.supplierId,
        lineId: l.id,
        materialId: l.materialId,
        qty,
        currency: po.currency,
        valueMinor,
        sgdMinor: rate === undefined ? undefined : convertUnits(valueMinor, rate),
      });
    }
  }
  return rows.sort((a, b) => a.poNumber.localeCompare(b.poNumber) || a.lineId.localeCompare(b.lineId));
}

export function Grni({
  rows,
  loading,
  supplierName,
  materialLabel,
}: {
  rows: GrniRow[];
  loading: boolean;
  supplierName: (id: string) => string;
  materialLabel: (id: string) => string;
}) {
  return (
    <DataTable
      caption="Received, not yet invoiced"
      data={rows}
      loading={loading}
      emptyText="Everything received has been invoiced."
      columns={[
        { id: "po", header: "Order", accessorFn: (r: GrniRow) => r.poNumber },
        { id: "supplier", header: "Supplier", accessorFn: (r: GrniRow) => supplierName(r.supplierId) },
        { id: "line", header: "Line", accessorFn: (r: GrniRow) => materialLabel(r.materialId) },
        { id: "qty", header: "Qty", accessorFn: (r: GrniRow) => r.qty },
        { id: "value", header: "Value", accessorFn: (r: GrniRow) => `${formatMinor(r.valueMinor, r.currency)} ${r.currency}` },
        {
          id: "sgd",
          header: "In SGD",
          accessorFn: (r: GrniRow) => (r.sgdMinor === undefined ? "No rate" : `${formatMinor(r.sgdMinor, "SGD")} SGD`),
        },
        {
          id: "inr",
          header: "In INR (India book)",
          accessorFn: (r: GrniRow) => (r.companyId === "co-in" && r.currency === "INR" ? `${formatMinor(r.valueMinor, r.currency)} INR` : "—"),
        },
      ]}
    />
  );
}
