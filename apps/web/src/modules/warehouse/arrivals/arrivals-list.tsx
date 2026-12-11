"use client";

import { can } from "@enzi/domain/access";
import { arrivalStatus, missingDocuments, type Arrival } from "@enzi/domain/warehouse/arrival";
import { Button, DataTable, EmptyState, FilterChips, StatusPill, formatDate } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { arrivalHooks } from "./data";

const GROUPS = [
  { value: "waiting", label: "Waiting to receive" },
  { value: "missing", label: "Documents missing" },
  { value: "received", label: "Received" },
  { value: "all", label: "All" },
] as const;

export function ArrivalsList() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useSession();
  const { data, isLoading } = arrivalHooks.useList(ALL_ROWS);
  const { data: receipts } = receiptHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);

  const show = params.get("show");
  const group = GROUPS.some((g) => g.value === show) ? show! : "all";
  const all = data?.items ?? [];
  const status = (a: Arrival) => arrivalStatus(a, receipts?.items ?? []);
  const inGroup = (a: Arrival, g: string) =>
    g === "all" || (g === "waiting" && status(a) === "arrived") || (g === "received" && status(a) === "received") || (g === "missing" && missingDocuments(a).length > 0);
  const rows = all.filter((a) => inGroup(a, group)).sort((a, b) => b.number.localeCompare(a.number));
  const poNumber = (id: string) => pos?.items.find((p) => p.id === id)?.number ?? "—";

  const columns = [
    { id: "number", header: "Arrival", accessorFn: (a: Arrival) => a.number, cell: ({ row }: { row: { original: Arrival } }) => <span className="font-mono text-[13px] font-semibold">{row.original.number}</span> },
    { id: "order", header: "Order", accessorFn: (a: Arrival) => poNumber(a.poId) },
    { id: "date", header: "Arrived", accessorFn: (a: Arrival) => a.arrivedAt, cell: ({ getValue }: { getValue: () => unknown }) => formatDate(String(getValue()).slice(0, 10)) },
    { id: "carrier", header: "Carrier", accessorFn: (a: Arrival) => a.carrier },
    { id: "cartons", header: "Cartons", accessorFn: (a: Arrival) => a.cartons, meta: { numeric: true } },
    {
      id: "docs",
      header: "Documents",
      accessorFn: (a: Arrival) => missingDocuments(a).length,
      cell: ({ row }: { row: { original: Arrival } }) => {
        const n = missingDocuments(row.original).length;
        return n > 0 ? <StatusPill tone="amber">{n} missing</StatusPill> : <StatusPill tone="green">Complete</StatusPill>;
      },
    },
    {
      id: "status",
      header: "Status",
      accessorFn: (a: Arrival) => status(a),
      cell: ({ row }: { row: { original: Arrival } }) => (status(row.original) === "received" ? <StatusPill tone="green">Received</StatusPill> : <StatusPill tone="neutral">Waiting to receive</StatusPill>),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Warehouse"
        title="Arrivals"
        subtitle="Deliveries at the gate, with the documents that came with them."
        actions={
          can(user, "receipt.post") ? (
            <Button asChild>
              <Link href="/warehouse/arrivals/new">
                <Plus aria-hidden /> Record an arrival
              </Link>
            </Button>
          ) : undefined
        }
      />
      <FilterChips
        aria-label="Show arrivals"
        value={group}
        onValueChange={(v) => router.replace(v === "all" ? "/warehouse/arrivals" : `/warehouse/arrivals?show=${v}`)}
        options={GROUPS.map((g) => ({ value: g.value, label: `${g.label} ${all.filter((a) => inGroup(a, g.value)).length}` }))}
      />
      {!isLoading && all.length === 0 ? (
        <EmptyState title="No arrivals recorded yet." description="Record one when a delivery reaches the gate." />
      ) : (
        <DataTable
          data={rows}
          columns={columns as never}
          loading={isLoading}
          caption={`${rows.length} of ${all.length} arrivals, newest number first`}
          emptyText="No arrivals in this group."
          onRowClick={(a) => router.push(recordHref("arrivals", a.id))}
        />
      )}
    </div>
  );
}
