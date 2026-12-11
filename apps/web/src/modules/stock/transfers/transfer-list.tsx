"use client";

import { totalMissing, type Transfer } from "@enzi/domain/stock/transfer";
import { can } from "@enzi/domain/access";
import { Button, DataTable, FilterChips, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, transferHooks } from "./data";
import { statusLabel, TransferStatusPill } from "./ui";

const STATUSES = [
  { value: "all", label: "All" },
  { value: "requested", label: "Requested" },
  { value: "picked", label: "Picked" },
  { value: "dispatched", label: "On the way" },
  { value: "received-short", label: "Received short" },
  { value: "received", label: "Received" },
  { value: "closed", label: "Closed" },
  { value: "cancelled", label: "Cancelled" },
];

export function TransferList() {
  const { user } = useSession();
  const m = useMasters();
  const { data, isPending } = transferHooks.useList(ALL);
  const [status, setStatus] = useState("all");

  const all = data?.items ?? [];
  const rows = all.filter((t) => status === "all" || t.status === status).sort((a, b) => b.number.localeCompare(a.number));
  const place = (id: string) => m.location(id)?.name ?? id;
  const toResolve = all.filter((t) => t.status === "received-short").length;

  const columns: ComponentProps<typeof DataTable<Transfer>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={recordHref("transfers", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "from", header: "From", accessorFn: (t) => place(t.fromLocationId) },
    { id: "to", header: "To", accessorFn: (t) => place(t.toLocationId) },
    { id: "pieces", header: "Pieces", meta: { numeric: true }, accessorFn: (t) => t.lines.reduce((s, l) => s + l.qty, 0) },
    { id: "asked", header: "Asked", accessorFn: (t) => t.requestedAt.slice(0, 10), cell: ({ getValue }) => formatDate(getValue<string>()) },
    { id: "status", header: "Status", accessorFn: (t) => statusLabel(t.status), cell: ({ row }) => <TransferStatusPill status={row.original.status} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Transfers"
        subtitle={toResolve === 0 ? "No transfer is waiting for a difference to be resolved." : `${toResolve} ${toResolve === 1 ? "transfer is" : "transfers are"} waiting for a difference to be resolved (${all.filter((t) => t.status === "received-short").reduce((s, t) => s + totalMissing(t), 0)} pieces).`}
        actions={
          can(user, "transfer.request") && (
            <Button asChild>
              <Link href="/stock/transfers/new">New transfer</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Status" options={STATUSES} value={status} onValueChange={setStatus} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} transfers`} searchable loading={isPending} emptyText="No transfer matches this filter." />
    </div>
  );
}
