"use client";

import { Button, DataTable, ErrorState, FilterChips, StatusPill, formatDate, statusTone } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { requisitionHooks } from "./data";
import { statusLabel, type RequisitionStatus } from "@enzi/domain/procurement/requisition";
import { userName } from "../masters";
import { recordHref } from "@/src/shell/links";
import { useSession } from "@/src/data/session";

const GROUPS: { value: string; label: string; statuses?: RequisitionStatus[] }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts", statuses: ["draft"] },
  { value: "waiting", label: "Waiting for approval", statuses: ["submitted"] },
  { value: "approved", label: "Approved", statuses: ["approved"] },
  { value: "closed", label: "Closed", statuses: ["rejected", "withdrawn", "converted"] },
];

export function RequisitionList() {
  const router = useRouter();
  const { can } = useSession();
  const [group, setGroup] = useState("all");
  const q = requisitionHooks.useList({ pageSize: 500, sort: { field: "number", dir: "desc" } });
  const all = q.data?.items ?? [];
  const statuses = GROUPS.find((g) => g.value === group)?.statuses;
  const rows = statuses ? all.filter((r) => statuses.includes(r.status)) : all;
  const waiting = all.filter((r) => r.status === "submitted").length;

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={
          q.isSuccess
            ? waiting === 0
              ? "No requisition is waiting for approval"
              : `${waiting} ${waiting === 1 ? "requisition is" : "requisitions are"} waiting for approval`
            : "Requisitions"
        }
        subtitle="Ask for what ENZI needs. Once it is approved, sourcing asks suppliers for quotes or raises the order."
        actions={
          can("requisition.raise") && (
          <Button asChild>
            <Link href="/buying/requisitions/new">
              <Plus aria-hidden strokeWidth={1.75} />
              New requisition
            </Link>
          </Button>
          )
        }
      />
      <div className="mt-6 flex flex-col gap-4">
        <FilterChips
          aria-label="Show requisitions"
          options={GROUPS.map(({ value, label }) => ({ value, label }))}
          value={group}
          onValueChange={setGroup}
        />
        {q.isError ? (
          <ErrorState message="The requisitions could not be loaded." onRetry={() => void q.refetch()} />
        ) : (
          <DataTable
            caption="Requisitions, newest first"
            data={rows}
            loading={q.isPending}
            searchable
            emptyText="No requisition matches. Start one with New requisition."
            onRowClick={(r) => router.push(recordHref("requisitions", r.id))}
            columns={[
              {
                accessorKey: "number",
                header: "Number",
                cell: ({ row }) => (
                  <Link href={recordHref("requisitions", row.original.id)} className="font-mono font-semibold text-primary-text underline">
                    {row.original.number}
                  </Link>
                ),
              },
              { accessorKey: "reason", header: "What it is for" },
              { id: "by", header: "Asked by", accessorFn: (r) => userName(r.requestedBy) },
              {
                id: "neededBy",
                header: "Needed by",
                accessorFn: (r) => r.neededBy,
                cell: ({ row }) => formatDate(row.original.neededBy),
              },
              { id: "lines", header: "Lines", accessorFn: (r) => r.lines.length, meta: { numeric: true } },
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
