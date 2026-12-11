"use client";

import { COUNT_STATUSES, COUNT_STATUS_LABELS, COUNT_TYPE_LABELS, differencePieces, type Count } from "@enzi/domain/stock/count";
import { Button, DataTable, FilterChips, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";
import { locationHooks, ALL as PLACES } from "../locations/data";
import { ALL, countHooks, countHref } from "./data";
import { CountStatusPill } from "./status";

const CHIPS = [{ value: "all", label: "All" }, ...COUNT_STATUSES.map((s) => ({ value: s, label: COUNT_STATUS_LABELS[s] }))];

export function CountsList() {
  const { can, users } = useSession();
  const { data, isPending } = countHooks.useList(ALL);
  const places = locationHooks.useList(PLACES).data?.items ?? [];
  const [status, setStatus] = useState("all");
  const all = data?.items ?? [];
  const rows = all.filter((c) => status === "all" || c.status === status).sort((a, b) => b.number.localeCompare(a.number));
  const place = (id: string) => places.find((l) => l.id === id)?.name ?? id;

  const columns: ComponentProps<typeof DataTable<Count>>["columns"] = [
    {
      accessorKey: "number",
      header: "Number",
      cell: ({ row }) => (
        <Link href={countHref(row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {row.original.number}
        </Link>
      ),
    },
    { id: "type", header: "Type", accessorFn: (c) => COUNT_TYPE_LABELS[c.type] },
    { id: "place", header: "Place", accessorFn: (c) => place(c.locationId) },
    { id: "due", header: "Due", accessorFn: (c) => c.dueDate, cell: ({ getValue }) => formatDate(getValue<string>()) },
    { id: "counter", header: "Counter", accessorFn: (c) => users.find((u) => u.id === c.counterId)?.name ?? "" },
    {
      id: "diff",
      header: "Difference",
      meta: { numeric: true },
      accessorFn: (c) => (c.submittedAt ? differencePieces(c.lines) : ""),
    },
    { id: "status", header: "Status", accessorFn: (c) => COUNT_STATUS_LABELS[c.status], cell: ({ row }) => <CountStatusPill status={row.original.status} /> },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title="Counts"
        subtitle="Section counts each week and a full count each quarter. Differences are posted only when head office approves."
        actions={
          can("stock.count") && (
            <Button asChild>
              <Link href="/stock/counts/new">Plan a count</Link>
            </Button>
          )
        }
      />
      <FilterChips aria-label="Status" options={CHIPS} value={status} onValueChange={setStatus} />
      <DataTable data={rows} columns={columns} caption={`${rows.length} of ${all.length} counts`} searchable loading={isPending} emptyText="No count matches this filter." />
    </div>
  );
}
