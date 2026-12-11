"use client";

import { ADJUSTMENT_REASON_LABELS, type Adjustment } from "@enzi/domain/stock/adjustment";
import { Button, DataTable, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import type { ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { ALL, adjustmentHooks, adjustmentHref } from "./data";

const columns: ComponentProps<typeof DataTable<Adjustment>>["columns"] = [
  {
    accessorKey: "number",
    header: "Number",
    cell: ({ row }) => (
      <Link href={adjustmentHref(row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
        {row.original.number}
      </Link>
    ),
  },
  { id: "reason", header: "Reason", accessorFn: (a) => ADJUSTMENT_REASON_LABELS[a.reason] },
  { id: "lines", header: "Lines", meta: { numeric: true }, accessorFn: (a) => a.lines.length },
  {
    id: "net",
    header: "Net pieces",
    meta: { numeric: true },
    accessorFn: (a) => a.lines.reduce((s, l) => s + l.qty, 0),
    cell: ({ getValue }) => `${getValue<number>() > 0 ? "+" : ""}${getValue<number>()}`,
  },
  { accessorKey: "by", header: "By" },
  { id: "at", header: "When", accessorFn: (a) => a.at, cell: ({ getValue }) => formatDateTime(getValue<string>()) },
];

export function AdjustmentsList() {
  const { can } = useSession();
  const { data, isPending } = adjustmentHooks.useList(ALL);
  const rows = [...(data?.items ?? [])].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Adjustments"
        subtitle="Corrections to stock with a reason. An adjustment is never edited: put a mistake right with a new one."
        actions={
          can("stock.adjust") && (
            <Button asChild>
              <Link href="/stock/adjustments/new">New adjustment</Link>
            </Button>
          )
        }
      />
      <DataTable data={rows} columns={columns} caption={`${rows.length} adjustments`} searchable loading={isPending} emptyText="No adjustments yet." />
    </div>
  );
}
