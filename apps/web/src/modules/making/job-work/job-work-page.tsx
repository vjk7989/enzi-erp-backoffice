"use client";

import { isoDayMs, localToday } from "@enzi/domain/dates";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { stageBoard } from "@enzi/domain/production/stage-jobs";
import type { StageJob } from "@enzi/domain/production/stages";
import { DataTable, ErrorState, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, formatDate } from "@enzi/ui";
import Link from "next/link";
import { useState } from "react";

import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import type { Columns } from "../../buying/purchase-orders/ui";
import { ALL, stylesHooks } from "../../stock/styles/data";
import { colourName, productionOrderHooks } from "../production-orders/data";
import { challanHref } from "./challan";

type Row = { order: ProductionOrder; job: StageJob & { good: number; rejected: number; lost: number; out: number } };

export function JobWorkPage() {
  const m = useMasters();
  const orders = productionOrderHooks.useList(ALL);
  const pos = poHooks.useList(ALL_ROWS);
  const styles = stylesHooks.useList(ALL);
  const [jobber, setJobber] = useState("");
  const today = isoDayMs(localToday());

  const rows: Row[] = (orders.data?.items ?? [])
    .flatMap((order) => stageBoard(order, (pos.data?.items.find((p) => p.id === order.poId)?.lines.find((l) => l.id === order.poLineId)?.tolerancePct ?? 0) / 100).flatMap((s) => s.jobs.map((job) => ({ order, job }))))
    .filter((r) => r.job.out > 0)
    .sort((a, b) => a.job.challan.localeCompare(b.job.challan));
  const jobbers = [...new Set(rows.map((r) => r.job.jobberId))].map((id) => ({ value: id, label: m.supplierName(id) }));
  const shown = rows.filter((r) => !jobber || r.job.jobberId === jobber);

  const columns: Columns<Row> = [
    {
      id: "challan",
      header: "Challan",
      accessorFn: (r) => r.job.challan,
      cell: ({ row: { original: r } }) => (
        <Link href={challanHref(r.order.id, r.job.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {r.job.challan}
        </Link>
      ),
    },
    {
      id: "order",
      header: "Order",
      accessorFn: (r) => r.order.number,
      cell: ({ row: { original: r } }) => (
        <Link href={recordHref("production-orders", r.order.id)} className="font-mono text-[13px] text-primary-text underline">
          {r.order.number}
        </Link>
      ),
    },
    {
      id: "style",
      header: "Style",
      accessorFn: (r) => `${styles.data?.items.find((s) => s.id === r.order.styleId)?.name ?? r.order.styleId} · ${colourName(r.order.colourCode)}`,
    },
    { id: "stage", header: "Stage", accessorFn: (r) => r.job.stage },
    { id: "jobber", header: "Jobber", accessorFn: (r) => m.supplierName(r.job.jobberId) },
    { id: "sentOn", header: "Sent on", accessorFn: (r) => r.job.sentOn, cell: ({ getValue }) => formatDate(getValue<string>()) },
    { id: "sent", header: "Sent", accessorFn: (r) => r.job.qty, meta: { numeric: true } },
    { id: "back", header: "Back", accessorFn: (r) => r.job.good + r.job.rejected, meta: { numeric: true } },
    { id: "out", header: "Out", accessorFn: (r) => r.job.out, meta: { numeric: true } },
    { id: "days", header: "Days out", accessorFn: (r) => Math.round((today - isoDayMs(r.job.sentOn)) / 86_400_000), meta: { numeric: true } },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Making" title="Job work" subtitle="Pieces out with jobbers, by challan." />
      <div className="flex flex-wrap items-center gap-3">
        <Select value={jobber || "all"} onValueChange={(v) => setJobber(v === "all" ? "" : v)}>
          <SelectTrigger id="jw-jobber" aria-label="Jobber" className="h-8 w-auto min-w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every jobber</SelectItem>
            {jobbers.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {orders.isError ? (
        <ErrorState message="The production orders could not be loaded." onRetry={() => void orders.refetch()} />
      ) : (
        <DataTable
          caption="Out with jobbers"
          data={shown}
          columns={columns}
          loading={orders.isPending || pos.isPending || styles.isPending || m.loading}
          emptyText="Nothing is out with jobbers."
        />
      )}
    </div>
  );
}
