"use client";

import { Button, DataTable, ErrorState, FilterChips, StatusPill, formatDate, statusTone } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../masters";
import { sampleHooks, sampleState } from "./data";
import { recordHref } from "@/src/shell/links";
import { useSession } from "@/src/data/session";

const GROUPS = [
  { value: "all", label: "All" },
  { value: "Requested", label: "Not here yet" },
  { value: "Awaiting designer", label: "Awaiting designer" },
  { value: "Awaiting founder", label: "Awaiting founder" },
  { value: "Approved", label: "Approved" },
  { value: "Rejected", label: "Rejected" },
];

export function SampleList() {
  const { materialLabel, supplierName } = useMasters();
  const router = useRouter();
  const { can } = useSession();
  const [group, setGroup] = useState("all");
  const q = sampleHooks.useList({ pageSize: 500, sort: { field: "number", dir: "desc" } });
  const all = q.data?.items ?? [];
  const rows = group === "all" ? all : all.filter((s) => sampleState(s) === group);
  const designer = all.filter((s) => s.status === "received").length;
  const founder = all.filter((s) => s.status === "designer-approved").length;

  return (
    <>
      <PageHeader
        eyebrow="Buying"
        title={
          q.isSuccess
            ? designer + founder === 0
              ? "No sample is waiting for an approval"
              : `${designer} waiting for the designer, ${founder} for the founder`
            : "Samples"
        }
        subtitle="A sample needs the designer and then the founder before bulk production can be ordered."
        actions={
          can("sample.manage") && (
          <Button asChild>
            <Link href="/buying/samples/new">
              <Plus aria-hidden strokeWidth={1.75} />
              Ask for a sample
            </Link>
          </Button>
          )
        }
      />
      <div className="mt-6 flex flex-col gap-4">
        <FilterChips aria-label="Show samples" options={GROUPS} value={group} onValueChange={setGroup} />
        {q.isError ? (
          <ErrorState message="The samples could not be loaded." onRetry={() => void q.refetch()} />
        ) : (
          <DataTable
            caption="Samples, newest first"
            data={rows}
            loading={q.isPending}
            searchable
            emptyText="No sample matches."
            onRowClick={(s) => router.push(recordHref("samples", s.id))}
            columns={[
              {
                accessorKey: "number",
                header: "Number",
                cell: ({ row }) => (
                  <Link href={recordHref("samples", row.original.id)} className="font-mono font-semibold text-primary-text underline">
                    {row.original.number}
                  </Link>
                ),
              },
              { id: "material", header: "Material", accessorFn: (s) => materialLabel(s.materialId) },
              { id: "supplier", header: "Supplier", accessorFn: (s) => supplierName(s.supplierId) },
              { accessorKey: "round", header: "Round", meta: { numeric: true } },
              { id: "requested", header: "Asked for", accessorFn: (s) => s.requestedAt, cell: ({ row }) => formatDate(row.original.requestedAt) },
              {
                id: "status",
                header: "Status",
                accessorFn: (s) => sampleState(s),
                cell: ({ row }) => {
                  const label = sampleState(row.original);
                  return <StatusPill tone={label.startsWith("Awaiting") ? "amber" : statusTone(label)}>{label}</StatusPill>;
                },
              },
            ]}
          />
        )}
      </div>
    </>
  );
}
