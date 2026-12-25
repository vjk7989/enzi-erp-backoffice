"use client";

import { returnTotals, RETURN_TYPE_LABELS, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { Button, DataTable, FilterChips, formatDate, formatINR } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { poHooks } from "../purchase-orders/data";
import { useMasters } from "../masters";
import type { Columns } from "../purchase-orders/ui";
import { ALL_ROWS, returnHooks } from "./data";
import { ReturnStatusPill, statusLabel } from "./ui";
import { canRaiseReturn, canSettleReturn } from "@enzi/domain/procurement/return-note";
import { SupplierCreditDialog } from "./supplier-credit-dialog";
import { recordHref } from "@/src/shell/links";

const TYPES = [
  { value: "all", label: "All types" },
  { value: "debit-note", label: "Debit notes" },
  { value: "credit-note-request", label: "Credit note requests" },
  { value: "goods-return", label: "Goods returns" },
];
const STATUSES = [
  { value: "all", label: "Any status" },
  { value: "raised", label: "Raised" },
  { value: "sent", label: "Sent" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "settled", label: "Settled" },
];

export function ReturnList() {
  const { user } = useSession();
  const m = useMasters();
  const { data, isLoading } = returnHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [creditOpen, setCreditOpen] = useState(false);

  const all = data?.items ?? [];
  const rows = all
    .filter((r) => (type === "all" || r.type === type) && (status === "all" || r.status === status))
    .sort((a, b) => b.raisedOn.localeCompare(a.raisedOn) || b.number.localeCompare(a.number));
  const poNumber = (id: string) => pos?.items.find((p) => p.id === id)?.number ?? "";
  const open = all.filter((r) => r.status !== "settled").length;

  const columns: Columns<ReturnNote> = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={recordHref("returns", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "type", header: "Type", accessorFn: (r) => RETURN_TYPE_LABELS[r.type] },
    { id: "supplier", header: "Supplier", accessorFn: (r) => m.supplier(r.supplierId)?.name ?? "" },
    { id: "po", header: "Order", accessorFn: (r) => poNumber(r.poId), cell: ({ getValue }) => <span className="font-mono text-[13px]">{getValue<string>()}</span> },
    { id: "value", header: "Value", meta: { numeric: true }, accessorFn: (r) => returnTotals(r).totalInr, cell: ({ getValue }) => formatINR(getValue<number>()) },
    { id: "raised", header: "Raised", accessorFn: (r) => r.raisedOn, cell: ({ getValue }) => formatDate(getValue<string>()) },
    { id: "status", header: "Status", accessorFn: (r) => statusLabel(r.status), cell: ({ row }) => <ReturnStatusPill status={row.original.status} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Returns and notes"
        subtitle={open === 0 ? "Nothing is waiting on a supplier." : `${open} ${open === 1 ? "note is" : "notes are"} still waiting to be settled.`}
        actions={
          <>
            {canSettleReturn(user) && <Button variant="outline" onClick={() => setCreditOpen(true)}>Record a supplier credit note</Button>}
            {canRaiseReturn(user) && (
              <Button asChild>
                <Link href="/buying/returns/new">New return or note</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-4">
        <FilterChips aria-label="Type" options={TYPES} value={type} onValueChange={setType} />
        <FilterChips aria-label="Status" options={STATUSES} value={status} onValueChange={setStatus} />
      </div>
      {creditOpen && <SupplierCreditDialog notes={all} onClose={() => setCreditOpen(false)} />}
      <DataTable
        data={rows}
        columns={columns}
        caption={`${rows.length} of ${all.length} notes`}
        searchable
        loading={isLoading}
        emptyText="No return or note matches these filters."
      />
    </div>
  );
}
