"use client";

import { localToday } from "@enzi/domain/dates";
import { factoryScorecard, type ScorecardRow } from "@enzi/domain/production/scorecard";
import { Card, DataTable, ErrorState } from "@enzi/ui";
import Link from "next/link";

import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { type Columns } from "../../buying/purchase-orders/ui";
import { ALL } from "../../stock/styles/data";
import { actionHooks } from "../actions/data";
import { inspectionHooks } from "../inspections/data";
import { productionOrderHooks } from "../production-orders/data";

/** The scorecard rows (worst first pass first) from the live lists. */
export function useScorecard() {
  const m = useMasters();
  const orders = productionOrderHooks.useList(ALL);
  const inspections = inspectionHooks.useList(ALL);
  const pos = poHooks.useList(ALL_ROWS);
  const actions = actionHooks.useList(ALL);
  const rows = factoryScorecard({
    suppliers: m.suppliers,
    purchaseOrders: pos.data?.items ?? [],
    productionOrders: orders.data?.items ?? [],
    inspections: inspections.data?.items ?? [],
    actions: actions.data?.items ?? [],
    today: localToday(),
  });
  return {
    rows,
    loading: m.loading || orders.isPending || inspections.isPending || pos.isPending || actions.isPending,
    error: orders.isError || inspections.isError || pos.isError || actions.isError,
    refetch: () => void Promise.all([orders.refetch(), inspections.refetch(), pos.refetch(), actions.refetch()]),
  };
}

/** A percentage with one decimal, or a dash when there is nothing to measure. */
export const fmtPct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);

const NOTES = [
  "On time: orders packed on or before the planned ex-factory date. An order not packed and past that date counts as late; one not yet due is left out.",
  "First pass: finished-lot inspections whose first round passed, out of those decided.",
  "Defect rate: defective pieces found, out of the pieces sampled in recorded inspections.",
  "Rework rate: inspections with a failed round sent to rework, out of recorded inspections.",
  "Rejection: pieces rejected in any stage, out of pieces cut in.",
  "Average days late: across the late orders only. A dash means there is no data yet.",
  "Late actions: open corrective actions past their due date.",
];

export function FactoryScorecard() {
  const m = useMasters();
  const { rows, loading, error, refetch } = useScorecard();

  const num = (id: string, header: string, f: (r: ScorecardRow) => string): Columns<ScorecardRow>[number] => ({
    id,
    header,
    accessorFn: (r) => f(r),
    meta: { numeric: true },
  });
  const columns: Columns<ScorecardRow> = [
    {
      id: "factory",
      header: "Factory",
      accessorFn: (r) => m.supplierName(r.supplierId),
      cell: ({ row: { original: r } }) => (
        <Link href="/making" className="font-semibold text-primary-text underline">
          {m.supplierName(r.supplierId)}
        </Link>
      ),
    },
    num("orders", "Orders", (r) => String(r.orders)),
    num("onTime", "On time", (r) => fmtPct(r.onTimePct)),
    num("firstPass", "First pass", (r) => fmtPct(r.firstPassPct)),
    num("defect", "Defect rate", (r) => fmtPct(r.defectRate)),
    num("rework", "Rework rate", (r) => fmtPct(r.reworkRate)),
    num("rejection", "Rejection", (r) => fmtPct(r.rejectionPct)),
    num("late", "Avg days late", (r) => String(r.avgDaysLate)),
    num("actions", "Late actions", (r) => String(r.lateActions)),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Making" title="Factory scorecard" subtitle="How each factory does on delivery and quality, worst first pass first." />
      {error ? (
        <ErrorState message="The scorecard could not be loaded." onRetry={refetch} />
      ) : (
        <DataTable caption="Factory scorecard" data={rows} columns={columns} loading={loading} emptyText="No factory has a production order yet." />
      )}
      <Card className="flex flex-col gap-1 p-5">
        <h2 className="font-display text-lg font-semibold">How these are worked out</h2>
        <ul className="list-disc pl-5 text-sm text-muted-foreground">
          {NOTES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
