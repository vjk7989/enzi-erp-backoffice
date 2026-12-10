"use client";

import { Button, DataTable, ErrorState, FilterChips, StatusPill, formatDate, statusTone } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { RFQ_STATUSES } from "@enzi/domain/procurement/quote-request";
import { statusLabel } from "@enzi/domain/procurement/requisition";
import { quoteHooks } from "./data";
import { recordHref } from "@/src/shell/links";
import { useSession } from "@/src/data/session";

const GROUPS = [{ value: "all", label: "All" }, ...RFQ_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))];

export function QuoteList() {
  const router = useRouter();
  const { can } = useSession();
  const [group, setGroup] = useState("all");
  const q = quoteHooks.useList({ pageSize: 500, sort: { field: "number", dir: "desc" } });
  const all = q.data?.items ?? [];
  const rows = group === "all" ? all : all.filter((r) => r.status === group);
  const ready = all.filter((r) => r.status === "quotes-in").length;

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={
          q.isSuccess
            ? ready === 0
              ? "No quotes are waiting to be compared"
              : `${ready} ${ready === 1 ? "request has" : "requests have"} quotes ready to compare`
            : "Quotes"
        }
        subtitle="Ask suppliers for prices, put their answers side by side, and award the order to one of them."
        actions={
          can("quote.manage") && (
          <Button asChild>
            <Link href="/buying/quotes/new">
              <Plus aria-hidden strokeWidth={1.75} />
              Ask suppliers for quotes
            </Link>
          </Button>
          )
        }
      />
      <div className="mt-6 flex flex-col gap-4">
        <FilterChips aria-label="Show quote requests" options={GROUPS} value={group} onValueChange={setGroup} />
        {q.isError ? (
          <ErrorState message="The quote requests could not be loaded." onRetry={() => void q.refetch()} />
        ) : (
          <DataTable
            caption="Quote requests, newest first"
            data={rows}
            loading={q.isPending}
            searchable
            emptyText="No quote request matches."
            onRowClick={(r) => router.push(recordHref("quotes", r.id))}
            columns={[
              {
                accessorKey: "number",
                header: "Number",
                cell: ({ row }) => (
                  <Link href={recordHref("quotes", row.original.id)} className="font-mono font-semibold text-primary-text underline">
                    {row.original.number}
                  </Link>
                ),
              },
              { accessorKey: "title", header: "What we are asking for" },
              {
                id: "quotes",
                header: "Quotes in",
                accessorFn: (r) => r.quotes.length,
                cell: ({ row }) => `${row.original.quotes.length} of ${row.original.supplierIds.length}`,
                meta: { numeric: true },
              },
              { id: "due", header: "Answer by", accessorFn: (r) => r.dueDate, cell: ({ row }) => formatDate(row.original.dueDate) },
              {
                id: "status",
                header: "Status",
                accessorFn: (r) => statusLabel(r.status),
                cell: ({ row }) => {
                  const label = statusLabel(row.original.status);
                  return <StatusPill tone={statusTone(label)}>{label}</StatusPill>;
                },
              },
            ]}
          />
        )}
      </div>
    </>
  );
}
