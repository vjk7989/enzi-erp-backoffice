"use client";

/** Warehouse › Expected arrivals: shipments still to come, and order quantities due with no shipment (E33.5). */
import { localToday } from "@enzi/domain/dates";
import { expectedArrivals, type ExpectedRow } from "@enzi/domain/warehouse/incoming";
import { Button, EmptyState, FilterChips, StatusPill, formatDate } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps } from "react";

import { recordHref } from "@/src/shell/links";
import { ListScreen } from "@/src/shell/list-screen";

import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { receiptHooks } from "../../buying/receipts/data";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { incomingHooks } from "../../buying/shipments/data";
import { STATES } from "../../buying/shipments/list";
import { arrivalHooks } from "../arrivals/data";

type Row = ExpectedRow & { supplier: string; place: string; stateLabel: string };

const columns: ComponentProps<typeof ListScreen<Row>>["columns"] = [
  { id: "number", header: "Number", accessorFn: (r) => r.number, cell: ({ row }) => <span className="whitespace-nowrap font-mono text-[13px] font-semibold">{row.original.number}</span> },
  { id: "supplier", header: "Supplier", accessorFn: (r) => r.supplier },
  { id: "place", header: "Deliver to", accessorFn: (r) => r.place },
  { id: "expected", header: "Expected", accessorFn: (r) => r.expectedOn, cell: ({ row }) => formatDate(row.original.expectedOn) },
  {
    id: "late",
    header: "Days late",
    accessorFn: (r) => r.daysLate,
    cell: ({ row }) => (row.original.daysLate > 0 ? <StatusPill tone="amber">{row.original.daysLate}</StatusPill> : "—"),
    meta: { numeric: true },
  },
  { id: "state", header: "State", accessorFn: (r) => r.stateLabel, cell: ({ row }) => <span className="whitespace-nowrap">{row.original.stateLabel}</span> },
  { id: "papers", header: "Missing papers", accessorFn: (r) => r.missing.join(", "), cell: ({ row }) => row.original.missing.join(", ") || "—" },
];

export function ExpectedPage() {
  const router = useRouter();
  const masters = useMasters();
  const shipments = incomingHooks.useList(ALL_ROWS);
  const arrivals = arrivalHooks.useList(ALL_ROWS);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const pos = poHooks.useList(ALL_ROWS);
  const [place, setPlace] = useState("all");

  const queries = [shipments, arrivals, receipts, pos];
  const loading = queries.some((q) => q.isPending) || masters.loading;
  const placeName = (id: string) => masters.location(id)?.name ?? "—";
  const all: Row[] = loading
    ? []
    : expectedArrivals({
        shipments: shipments.data?.items ?? [],
        arrivals: arrivals.data?.items ?? [],
        receipts: receipts.data?.items ?? [],
        pos: pos.data?.items ?? [],
        today: localToday(),
      }).map((r) => ({ ...r, supplier: masters.supplierName(r.supplierId), place: placeName(r.deliverToId), stateLabel: r.state ? STATES[r.state].label : "Not shipped" }));
  const rows = all.filter((r) => place === "all" || r.deliverToId === place);
  const places = [...new Set(all.map((r) => r.deliverToId))].map((id) => ({ value: id, label: placeName(id) })).sort((a, b) => a.label.localeCompare(b.label));
  const exportCsv = () =>
    downloadCsv(
      "expected-arrivals.csv",
      toCsv(
        ["Number", "Supplier", "Deliver to", "Expected", "Days late", "State", "Missing papers"],
        rows.map((r) => [r.number, r.supplier, r.place, r.expectedOn, r.daysLate, r.stateLabel, r.missing.join(", ")]),
      ),
    );

  return (
    <ListScreen
      eyebrow="Warehouse"
      title="Expected arrivals"
      subtitle="Shipments on their way, and ordered goods that are due but not shipped."
      actions={
        rows.length > 0 ? (
          <Button variant="outline" onClick={exportCsv}>
            Download as CSV
          </Button>
        ) : undefined
      }
      filters={<FilterChips aria-label="Delivery place" options={[{ value: "all", label: "All places" }, ...places]} value={place} onValueChange={setPlace} />}
      rows={rows}
      total={all.length}
      noun="expected arrivals"
      columns={columns}
      searchable
      loading={loading}
      error={queries.some((q) => q.isError) ? "The expected arrivals could not be loaded." : undefined}
      onRetry={() => queries.forEach((q) => void q.refetch())}
      onRowClick={(r) => router.push(r.kind === "shipment" ? recordHref("incoming-shipments", r.id) : recordHref("purchase-orders", r.id))}
      emptyText="Nothing is expected at this place."
      empty={<EmptyState title="Nothing is expected." description="Shipments and due order quantities show here." />}
    />
  );
}
