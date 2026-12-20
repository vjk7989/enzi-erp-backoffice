"use client";

import { canSee } from "@enzi/domain/access";
import type { TransferDoc } from "@enzi/domain/warehouse/transfer-doc";
import { DataTable, EmptyState, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";
import type { ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { AccessDenied } from "@/src/shell/access-denied";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, transferHooks } from "../../stock/transfers/data";
import { transferDocHooks, transferDocHref } from "./data";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Warehouse › Transfer tax invoices: every tax invoice made for a transfer between our own GSTINs, newest first. */
export function TransferDocList() {
  const { user } = useSession();
  const docs = transferDocHooks.useList(ALL);
  const transfers = transferHooks.useList(ALL);
  if (!canSee(user, "warehouse")) return <AccessDenied area="Warehouse" />;

  const cancelled = new Set((transfers.data?.items ?? []).filter((t) => t.status === "cancelled").map((t) => t.id));
  const rows = [...(docs.data?.items ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  const columns: ComponentProps<typeof DataTable<TransferDoc>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={transferDocHref(row.original.transferId)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "date", header: "Date", accessorFn: (d) => d.date, cell: ({ row }) => formatDate(row.original.date) },
    { accessorKey: "transferNumber", header: "Transfer" },
    { id: "from", header: "From GSTIN", accessorFn: (d) => d.from.gstin },
    { id: "to", header: "To GSTIN", accessorFn: (d) => d.to.gstin },
    { id: "taxable", header: "Taxable", meta: { numeric: true }, accessorFn: (d) => rupees(d.taxable) },
    { id: "igst", header: "IGST", meta: { numeric: true }, accessorFn: (d) => rupees(d.igst) },
    { id: "total", header: "Total", meta: { numeric: true }, accessorFn: (d) => rupees(d.total) },
    { id: "ewb", header: "E-way bill", accessorFn: (d) => d.ewb?.ewbNo ?? "" },
    {
      id: "status",
      header: "Status",
      accessorFn: (d) => (cancelled.has(d.transferId) ? "Void" : ""),
      cell: ({ row }) => (cancelled.has(row.original.transferId) ? <StatusPill tone="red">Void</StatusPill> : null),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Warehouse" title="Transfer tax invoices" subtitle="Tax invoices for stock moved between our own GSTINs." />
      {!docs.isPending && rows.length === 0 ? (
        <EmptyState title="No tax invoices for transfers yet." description="They are made when a transfer to another GSTIN is dispatched." />
      ) : (
        <DataTable data={rows} columns={columns} caption={`${rows.length} tax invoices`} loading={docs.isPending} />
      )}
    </div>
  );
}
