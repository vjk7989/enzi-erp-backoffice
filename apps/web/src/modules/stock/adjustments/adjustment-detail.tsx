"use client";

import { ADJUSTMENT_REASON_LABELS, type AdjustmentLine } from "@enzi/domain/stock/adjustment";
import { Button, Card, CardContent, CardHeader, CardTitle, DataTable, DetailPanel, EmptyState, formatDateTime } from "@enzi/ui";
import Link from "next/link";
import { PageHeader } from "@/src/shell/page-header";
import { stylesHooks, skuLabel, ALL as STYLES } from "../styles/data";
import { locationHooks, ALL as PLACES } from "../locations/data";
import { adjustmentHooks } from "./data";

const back = { label: "Stock · Adjustments", href: "/stock/adjustments" };

export function AdjustmentDetail({ id }: { id: string }) {
  const { data: adj, isPending } = adjustmentHooks.useOne(id);
  const styles = stylesHooks.useList(STYLES).data?.items ?? [];
  const places = locationHooks.useList(PLACES).data?.items ?? [];
  const place = (pid: string) => places.find((l) => l.id === pid)?.name ?? pid;

  if (isPending) return <PageHeader eyebrow="Stock" title="Adjustment" />;
  if (!adj) {
    return (
      <EmptyState
        title="We could not find this adjustment."
        action={
          <Button asChild variant="outline">
            <Link href={back.href}>Back to adjustments</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Adjustment" title={adj.number} subtitle={ADJUSTMENT_REASON_LABELS[adj.reason]} back={back} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Lines</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable<AdjustmentLine>
              data={adj.lines}
              caption={`${adj.lines.length} lines`}
              emptyText="No lines."
              columns={[
                { id: "sku", header: "SKU", accessorFn: (l) => skuLabel(l.skuId, styles) },
                { id: "place", header: "Place", accessorFn: (l) => place(l.locationId) },
                { id: "bin", header: "Bin", accessorFn: (l) => l.binId ?? "No bin" },
                { accessorKey: "state", header: "State", cell: ({ getValue }) => <span className="capitalize">{getValue<string>().replace(/-/g, " ")}</span> },
                { accessorKey: "qty", header: "Pieces", meta: { numeric: true }, cell: ({ getValue }) => `${getValue<number>() > 0 ? "+" : ""}${getValue<number>()}` },
              ]}
            />
          </CardContent>
        </Card>
        <DetailPanel
          title="Details"
          items={[
            { label: "Reason", value: ADJUSTMENT_REASON_LABELS[adj.reason] },
            { label: "Note", value: adj.note || "None" },
            { label: "Posted by", value: adj.by },
            { label: "Posted", value: formatDateTime(adj.at) },
          ]}
        />
      </div>
    </div>
  );
}
