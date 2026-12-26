"use client";

import { localToday } from "@enzi/domain/dates";
import { exFactoryNow, lateStages, wipByStage, type ProductionOrder } from "@enzi/domain/production/order";
import { stageLabel, stagesOf } from "@enzi/domain/production/stages";
import { Button, DataTable, ErrorState, FilterChips, StatusPill, formatDate } from "@enzi/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks } from "../../buying/purchase-orders/data";
import { FilterSelect, type Columns } from "../../buying/purchase-orders/ui";
import { ALL, stylesHooks } from "../../stock/styles/data";
import { PRODUCTION_STATUS_LABELS, PRODUCTION_STATUS_TONES, colourName, productionOrderHooks } from "./data";

const SHOW = [
  { value: "all", label: "All orders" },
  { value: "late", label: "Late only" },
];

export function ProductionOrderList() {
  const { can } = useSession();
  const m = useMasters();
  const orders = productionOrderHooks.useList(ALL);
  const pos = poHooks.useList(ALL_ROWS);
  const styles = stylesHooks.useList(ALL);
  const [show, setShow] = useState("all");
  const [factory, setFactory] = useState("");
  const today = localToday();

  const poOf = (o: ProductionOrder) => pos.data?.items.find((p) => p.id === o.poId);
  const factoryId = (o: ProductionOrder) => poOf(o)?.supplierId ?? "";
  const all = orders.data?.items ?? [];
  const isLate = (o: ProductionOrder) => lateStages(o, today).length > 0;
  const rows = all
    .filter((o) => (!factory || factoryId(o) === factory) && (show !== "late" || isLate(o)))
    .sort((a, b) => b.number.localeCompare(a.number));
  const factories = [...new Set(all.map(factoryId).filter(Boolean))].map((id) => ({ value: id, label: m.supplierName(id) }));
  const lateCount = all.filter(isLate).length;

  const columns: Columns<ProductionOrder> = [
    {
      id: "number",
      header: "Order",
      accessorFn: (o) => o.number,
      cell: ({ row: { original: o } }) => (
        <Link href={recordHref("production-orders", o.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {o.number}
        </Link>
      ),
    },
    {
      id: "style",
      header: "Style",
      accessorFn: (o) => `${styles.data?.items.find((s) => s.id === o.styleId)?.name ?? o.styleId} ${colourName(o.colourCode)}`,
    },
    { id: "factory", header: "Factory", accessorFn: (o) => (factoryId(o) ? m.supplierName(factoryId(o)) : "—") },
    { id: "po", header: "PO", accessorFn: (o) => poOf(o)?.number ?? "—" },
    {
      id: "status",
      header: "Status",
      accessorFn: (o) => o.status,
      cell: ({ row: { original: o } }) => (
        <span className="flex items-center gap-1.5">
          <StatusPill tone={PRODUCTION_STATUS_TONES[o.status]}>{PRODUCTION_STATUS_LABELS[o.status]}</StatusPill>
          {isLate(o) ? <StatusPill tone="red">Late</StatusPill> : null}
        </span>
      ),
    },
    {
      id: "wip",
      header: "Work in progress (in / good / rejected)",
      enableSorting: false,
      accessorFn: (o) => stagesOf(o).map((s) => wipByStage(o)[s.name].in).join(" "),
      cell: ({ row: { original: o } }) => {
        const wip = wipByStage(o);
        return (
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
            {stagesOf(o).map(({ name }) => (
              <span key={name} data-numeric className="font-mono">
                <span className="font-sans font-semibold">{stageLabel(name)}</span> {wip[name].in}/{wip[name].good}/{wip[name].rejected}
              </span>
            ))}
          </span>
        );
      },
    },
    { id: "exFactory", header: "Ex-factory", accessorFn: (o) => exFactoryNow(o), cell: ({ getValue }) => formatDate(getValue<string>()) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Making"
        title={orders.isSuccess ? `${all.length} production ${all.length === 1 ? "order" : "orders"}, ${lateCount} late` : "Production"}
        subtitle="What each factory is making for us, and how many pieces are through each stage."
        actions={
          can("production.manage") ? (
            <Button asChild>
              <Link href="/making/production-orders/new">
                <Plus aria-hidden /> Plan production
              </Link>
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <FilterChips aria-label="Show orders" options={SHOW} value={show} onValueChange={setShow} />
        <FilterSelect label="Factory" allLabel="All factories" value={factory} options={factories} onChange={setFactory} />
      </div>
      {orders.isError ? (
        <ErrorState message="The production orders could not be loaded." onRetry={() => void orders.refetch()} />
      ) : (
        <DataTable
          caption="Production orders"
          data={rows}
          columns={columns}
          loading={orders.isPending || pos.isPending || styles.isPending}
          searchable
          emptyText={show === "late" || factory ? "No production order matches." : "No production order yet."}
        />
      )}
    </div>
  );
}
