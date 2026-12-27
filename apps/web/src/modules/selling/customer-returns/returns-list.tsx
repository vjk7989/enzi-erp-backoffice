"use client";

import type { ReturnStatus, ReturnType } from "@enzi/domain/sales/customer-return";
import { DataTable, FilterChips, formatINR, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL as PEOPLE, customerHooks } from "../customers/data";
import { ALL, orderHooks } from "../orders/data";
import { saleHooks } from "../till/data";
import { customerReturnHooks, type ReturnRow } from "./data";
import { RtoPanel } from "./rto-panel";

export const RETURN_STATUS: Record<ReturnStatus, { label: string; state: string }> = {
  requested: { label: "Requested", state: "requested" },
  approved: { label: "Approved", state: "in progress" },
  declined: { label: "Declined", state: "rejected" },
  "in-transit": { label: "In transit", state: "on the way" },
  received: { label: "Awaiting inspection", state: "to resolve" },
  inspected: { label: "Inspected, to refund", state: "to resolve" },
  refunded: { label: "Refunded", state: "closed" },
};
export const RETURN_TYPE: Record<ReturnType, string> = { web: "Web", rto: "RTO", store: "Store", lost: "Lost" };

/** Statuses behind each chip. */
const CHIP_STATUSES: Record<string, readonly ReturnStatus[]> = {
  requested: ["requested"],
  "to-receive": ["approved", "in-transit"],
  "to-inspect": ["received"],
  "to-refund": ["inspected"],
  done: ["refunded", "declined"],
};
const CHIPS = [
  { value: "requested", label: "Requested" },
  { value: "to-receive", label: "To receive" },
  { value: "to-inspect", label: "To inspect" },
  { value: "to-refund", label: "To refund" },
  { value: "done", label: "Done" },
  { value: "all", label: "All" },
];
const TYPES = [{ value: "all", label: "All types" }, ...(["web", "rto", "store", "lost"] as const).map((t) => ({ value: t, label: RETURN_TYPE[t] }))];

export const returnNumber = (r: Pick<ReturnRow, "id" | "number">) => r.number ?? r.id;

export function ReturnsList() {
  const { data, isPending } = customerReturnHooks.useList(ALL);
  const { data: people } = customerHooks.useList(PEOPLE);
  const { data: orders } = orderHooks.useList(ALL);
  const { data: sales } = saleHooks.useList(ALL);
  const [chip, setChip] = useState("all");
  const [type, setType] = useState("all");

  const name = new Map((people?.items ?? []).map((c) => [c.id, c.name ?? c.phone]));
  const price = new Map([...(orders?.items ?? []), ...(sales?.items ?? [])].map((o) => [o.id, new Map(o.lines.map((l) => [l.skuId, l.unitPrice]))]));
  const value = (r: ReturnRow) => r.refund?.value ?? r.lines.reduce((s, l) => s + l.qty * (price.get(r.orderId)?.get(l.skuId) ?? 0), 0);
  const all = data?.items ?? [];
  const rows = all
    .filter((r) => (chip === "all" || CHIP_STATUSES[chip]?.includes(r.status)) && (type === "all" || r.type === type))
    .sort((a, b) => returnNumber(b).localeCompare(returnNumber(a)));

  const columns: ComponentProps<typeof DataTable<ReturnRow>>["columns"] = [
    {
      id: "number",
      header: "Number",
      accessorFn: returnNumber,
      cell: ({ row, getValue }) => (
        <Link href={recordHref("customer-returns", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {getValue<string>()}
        </Link>
      ),
    },
    {
      id: "order",
      header: "Order or sale",
      accessorFn: (r) => r.orderNumber,
      cell: ({ row, getValue }) => (
        <Link href={recordHref(row.original.type === "store" ? "sales" : "orders", row.original.orderId)} className="font-mono text-[13px] text-primary-text underline">
          {getValue<string>()}
        </Link>
      ),
    },
    { id: "customer", header: "Customer", accessorFn: (r) => name.get(r.customerId) ?? "" },
    { id: "type", header: "Type", accessorFn: (r) => RETURN_TYPE[r.type] },
    {
      id: "status",
      header: "Status",
      accessorFn: (r) => RETURN_STATUS[r.status].label,
      cell: ({ getValue, row }) => <StatusPill tone={statusTone(RETURN_STATUS[row.original.status].state)}>{getValue<string>()}</StatusPill>,
    },
    { id: "value", header: "Value", meta: { numeric: true }, accessorFn: value, cell: ({ getValue }) => formatINR(getValue<number>()) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Selling" title="Customer returns" subtitle="Web returns, parcels the courier brings back, and returns at the till." />
      <RtoPanel />
      <FilterChips aria-label="Status" options={CHIPS} value={chip} onValueChange={setChip} />
      <FilterChips aria-label="Type" options={TYPES} value={type} onValueChange={setType} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} returns`} searchable loading={isPending} emptyText="No return matches this filter." />
    </div>
  );
}
