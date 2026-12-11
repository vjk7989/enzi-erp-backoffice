"use client";

import { can } from "@enzi/domain/access";
import type { TransferBatch } from "@enzi/domain/warehouse/transfer-batch";
import { Button, DataTable, FilterChips, StatusPill, statusTone } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, transferHooks } from "../../stock/transfers/data";
import { transferBatchHooks } from "./data";

const STATUSES = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "picked", label: "Picked" },
  { value: "dispatched", label: "Dispatched" },
];
export const BATCH_LABEL: Record<TransferBatch["status"], { label: string; state: string }> = {
  open: { label: "Open", state: "open" },
  picked: { label: "Picked", state: "picking" },
  dispatched: { label: "Dispatched", state: "on the way" },
};

export const BatchStatusPill = ({ status }: { status: TransferBatch["status"] }) => <StatusPill tone={statusTone(BATCH_LABEL[status].state)}>{BATCH_LABEL[status].label}</StatusPill>;

export function BatchList() {
  const { user } = useSession();
  const { data, isPending } = transferBatchHooks.useList(ALL);
  const { data: transfers } = transferHooks.useList(ALL);
  const [status, setStatus] = useState("all");

  const all = data?.items ?? [];
  const rows = all.filter((b) => status === "all" || b.status === status).sort((a, b) => b.number.localeCompare(a.number));
  const pieces = (b: TransferBatch) =>
    (transfers?.items ?? []).filter((t) => b.transferIds.includes(t.id)).reduce((s, t) => s + t.lines.reduce((n, l) => n + l.qty, 0), 0);

  const columns: ComponentProps<typeof DataTable<TransferBatch>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={recordHref("transfer-batches", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { accessorKey: "dispatchDay", header: "Dispatch day" },
    { id: "transfers", header: "Transfers", meta: { numeric: true }, accessorFn: (b) => b.transferIds.length },
    { id: "pieces", header: "Pieces", meta: { numeric: true }, accessorFn: pieces },
    { id: "status", header: "Status", accessorFn: (b) => BATCH_LABEL[b.status].label, cell: ({ row }) => <BatchStatusPill status={row.original.status} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Warehouse"
        title="Transfer batches"
        subtitle="One combined pick list for the transfers that go out together."
        actions={
          can(user, "transfer.dispatch") && (
            <Button asChild>
              <Link href="/warehouse/transfer-batches/new">New batch</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Status" options={STATUSES} value={status} onValueChange={setStatus} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} batches`} searchable loading={isPending} emptyText="No batch matches this filter." />
    </div>
  );
}
