"use client";

import type { Order } from "@enzi/domain/sales/order";
import type { Shipment, ShipmentStatus } from "@enzi/domain/sales/shipment";
import { DataTable, FilterChips, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, orderHooks } from "../orders/data";
import { useTaxInvoices } from "../tax-invoices/data";
import { shipmentHooks } from "./data";

export const SHIPMENT_STATUS: Record<ShipmentStatus, { label: string; state: string }> = {
  pick: { label: "To pick", state: "picking" },
  picked: { label: "Picked", state: "picking" },
  packed: { label: "Packed", state: "packed" },
  shipped: { label: "Shipped", state: "on the way" },
  "out-for-delivery": { label: "Out for delivery", state: "on the way" },
  delivered: { label: "Delivered", state: "delivered" },
  undelivered: { label: "Failed delivery", state: "to resolve" },
  "rto-in-transit": { label: "RTO in transit", state: "urgent" },
  "rto-received": { label: "RTO received", state: "closed" },
  lost: { label: "Lost by courier", state: "closed" },
};

/** Statuses behind each chip; "To pick" also holds shipments picked but not yet packed. */
const CHIP_STATUSES: Record<string, readonly ShipmentStatus[]> = {
  "to-pick": ["pick", "picked"],
  packed: ["packed"],
  shipped: ["shipped"],
  "out-for-delivery": ["out-for-delivery"],
  failed: ["undelivered", "lost"],
  rto: ["rto-in-transit", "rto-received"],
  delivered: ["delivered"],
};

const CHIPS = [
  { value: "to-pick", label: "To pick" },
  { value: "packed", label: "Packed" },
  { value: "shipped", label: "Shipped" },
  { value: "out-for-delivery", label: "Out for delivery" },
  { value: "failed", label: "Failed delivery" },
  { value: "rto", label: "RTO" },
  { value: "delivered", label: "Delivered" },
  { value: "all", label: "All" },
];

export function ShipmentList() {
  const { data, isPending } = shipmentHooks.useList(ALL);
  const { data: orders } = orderHooks.useList(ALL);
  const { data: invoices } = useTaxInvoices();
  const [chip, setChip] = useState("all");

  const orderOf = new Map<string, Order>((orders?.items ?? []).map((o) => [o.id, o]));
  const invoiceNo = new Map((invoices ?? []).map((i) => [i.id, i.number]));
  const all = data?.items ?? [];
  const rows = all.filter((s) => chip === "all" || CHIP_STATUSES[chip]?.includes(s.status)).sort((a, b) => b.number.localeCompare(a.number));

  const columns: ComponentProps<typeof DataTable<Shipment>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={recordHref("shipments", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    {
      id: "order",
      header: "Order",
      accessorFn: (s) => orderOf.get(s.orderId)?.number ?? "",
      cell: ({ row, getValue }) => (
        <Link href={recordHref("orders", row.original.orderId)} className="font-mono text-[13px] text-primary-text underline">
          {getValue<string>()}
        </Link>
      ),
    },
    { id: "customer", header: "Customer", accessorFn: (s) => orderOf.get(s.orderId)?.shipTo.name ?? "" },
    { id: "place", header: "City / state", accessorFn: (s) => { const t = orderOf.get(s.orderId)?.shipTo; return t ? `${t.city}, ${t.stateCode}` : ""; } },
    {
      id: "status",
      header: "Status",
      accessorFn: (s) => SHIPMENT_STATUS[s.status].label,
      cell: ({ getValue, row }) => <StatusPill tone={statusTone(SHIPMENT_STATUS[row.original.status].state)}>{getValue<string>()}</StatusPill>,
    },
    { id: "carrier", header: "Carrier", accessorFn: (s) => s.carrier ?? "" },
    { id: "tracking", header: "Tracking", accessorFn: (s) => s.trackingNo ?? "" },
    {
      id: "invoice",
      header: "Invoice",
      accessorFn: (s) => (s.invoiceId ? (invoiceNo.get(s.invoiceId) ?? "") : ""),
      cell: ({ row, getValue }) =>
        row.original.invoiceId ? (
          <Link href={recordHref("tax-invoices", row.original.invoiceId)} className="font-mono text-[13px] text-primary-text underline">
            {getValue<string>()}
          </Link>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Shipments" subtitle="Parcels from picking to delivery." />
      <FilterChips aria-label="Status" options={CHIPS} value={chip} onValueChange={setChip} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} shipments`} searchable loading={isPending} emptyText="No shipment matches this filter." />
    </div>
  );
}
