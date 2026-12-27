"use client";

import { missingDocuments } from "@enzi/domain/warehouse/arrival";
import { can } from "@enzi/domain/access";
import { expectedArrivals, incomingState, type IncomingShipment, type IncomingState } from "@enzi/domain/warehouse/incoming";
import { localToday } from "@enzi/domain/dates";
import { Button, DataTable, EmptyState, FilterChips, StatusPill, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "@/src/data/session";
import { useMasters } from "@/src/modules/buying/masters";
import { ALL_ROWS, poHooks } from "@/src/modules/buying/purchase-orders/data";
import { receiptHooks } from "@/src/modules/buying/receipts/data";
import { arrivalHooks } from "@/src/modules/warehouse/arrivals/data";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { incomingHooks } from "./data";

const GROUPS = [
  { value: "on-the-way", label: "On the way" },
  { value: "late", label: "Late" },
  { value: "at-the-gate", label: "At the gate" },
  { value: "received", label: "Received" },
  { value: "all", label: "All" },
] as const;

export const STATES: Record<IncomingState, { label: string; tone: "neutral" | "amber" | "green" }> = {
  planned: { label: "Planned", tone: "neutral" },
  "on-the-way": { label: "On the way", tone: "neutral" },
  landed: { label: "Landed", tone: "neutral" },
  cleared: { label: "Customs cleared", tone: "neutral" },
  "at-the-gate": { label: "At the gate", tone: "amber" },
  received: { label: "Received", tone: "green" },
  lost: { label: "Lost", tone: "amber" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const HOW = { road: "Road", sea: "Sea", air: "Air" } as const;

export function IncomingList() {
  const router = useRouter();
  const { user } = useSession();
  const params = useSearchParams();
  const masters = useMasters();
  const shipments = incomingHooks.useList(ALL_ROWS);
  const arrivals = arrivalHooks.useList(ALL_ROWS);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const { data: pos } = poHooks.useList(ALL_ROWS);
  const isLoading = shipments.isLoading || arrivals.isLoading || receipts.isLoading || masters.loading;

  const show = params.get("show");
  const group = GROUPS.some((g) => g.value === show) ? show! : "all";
  const all = shipments.data?.items ?? [];
  const came = arrivals.data?.items ?? [];
  const posted = receipts.data?.items ?? [];
  const state = (s: IncomingShipment) => incomingState(s, came, posted);
  const late = new Set(
    expectedArrivals({ shipments: all, arrivals: came, receipts: posted, pos: [], today: localToday() })
      .filter((r) => r.daysLate > 0)
      .map((r) => r.id),
  );
  const inGroup = (s: IncomingShipment, g: string) =>
    g === "all" || (g === "late" ? late.has(s.id) : g === "on-the-way" ? ["on-the-way", "landed", "cleared"].includes(state(s)) : state(s) === g);
  const rows = all.filter((s) => inGroup(s, group)).sort((a, b) => b.number.localeCompare(a.number));
  const orders = (s: IncomingShipment) => [...new Set(s.lines.map((l) => pos?.items.find((p) => p.id === l.poId)?.number ?? "—"))].join(", ");

  const columns = [
    { id: "number", header: "Shipment", accessorFn: (s: IncomingShipment) => s.number, cell: ({ row }: { row: { original: IncomingShipment } }) => <Link href={recordHref("incoming-shipments", row.original.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">{row.original.number}</Link> },
    { id: "supplier", header: "Supplier", accessorFn: (s: IncomingShipment) => masters.supplierName(s.supplierId) },
    { id: "orders", header: "Orders", accessorFn: orders },
    { id: "how", header: "How", accessorFn: (s: IncomingShipment) => HOW[s.mode] },
    { id: "arrives", header: "Planned arrival", accessorFn: (s: IncomingShipment) => s.dates.arrives.planned, cell: ({ getValue }: { getValue: () => unknown }) => formatDate(String(getValue())) },
    {
      id: "state",
      header: "State",
      accessorFn: (s: IncomingShipment) => STATES[state(s)].label,
      cell: ({ row }: { row: { original: IncomingShipment } }) => {
        const { label, tone } = STATES[state(row.original)];
        return <StatusPill tone={tone}>{label}</StatusPill>;
      },
    },
    {
      id: "docs",
      header: "Missing papers",
      accessorFn: (s: IncomingShipment) => missingDocuments(s).length,
      cell: ({ row }: { row: { original: IncomingShipment } }) => {
        const n = missingDocuments(row.original).length;
        return n > 0 ? <StatusPill tone="amber">{n} missing</StatusPill> : <StatusPill tone="green">Complete</StatusPill>;
      },
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Buying" title="Incoming shipments" subtitle="What suppliers have sent or will send, before it reaches the gate."
        actions={
          can(user, "po.transition") ? (
            <Button asChild>
              <Link href="/buying/shipments/new">Plan a shipment</Link>
            </Button>
          ) : undefined
        }
      />
      <FilterChips
        aria-label="Show shipments"
        value={group}
        onValueChange={(v) => router.replace(v === "all" ? "/buying/shipments" : `/buying/shipments?show=${v}`)}
        options={GROUPS.map((g) => ({ value: g.value, label: `${g.label} ${all.filter((s) => inGroup(s, g.value)).length}` }))}
      />
      {!isLoading && all.length === 0 ? (
        <EmptyState title="No incoming shipments yet." description="A shipment shows here once it is planned." />
      ) : (
        <DataTable data={rows} columns={columns as never} loading={isLoading} caption={`${rows.length} of ${all.length} shipments, newest number first`} emptyText="No shipments in this group." />
      )}
    </div>
  );
}
