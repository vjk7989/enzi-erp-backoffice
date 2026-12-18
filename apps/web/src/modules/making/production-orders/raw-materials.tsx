"use client";

import { explodeBom } from "@enzi/domain/production/bom";
import type { ProductionOrder } from "@enzi/domain/production/order";
import type { TechPack } from "@enzi/domain/production/tech-pack";
import { DataTable, Skeleton, formatQty } from "@enzi/ui";
import Link from "next/link";

import { recordHref } from "@/src/shell/links";

import { useMasters } from "../../buying/masters";
import type { Columns } from "../../buying/purchase-orders/ui";
import { orderHooks } from "../../selling/orders/data";

type Row = { materialId: string; uom: string; perGarment: number; total: number };

/** What the order needs in raw materials: per garment and for the whole run. */
export function RawMaterialsSection({ order, pack }: { order: ProductionOrder; pack: TechPack | undefined }) {
  const m = useMasters();
  const pieces = order.sizeRatio.reduce((s, r) => s + r.qty, 0);
  const loading = !pack || m.loading;
  const one = loading ? null : explodeBom(pack.bom, order.colourCode, m.materials, 1);
  const all = loading ? null : explodeBom(pack.bom, order.colourCode, m.materials, pieces);
  const perGarment = new Map((one?.lines ?? []).map((l) => [l.materialId, l.qty]));
  const rows: Row[] = (all?.lines ?? []).map((l) => ({ materialId: l.materialId, uom: l.uom, perGarment: perGarment.get(l.materialId) ?? 0, total: l.qty }));
  const columns: Columns<Row> = [
    { id: "material", header: "Material", accessorFn: (r) => m.materialLabel(r.materialId) },
    { id: "per", header: "Per garment", accessorFn: (r) => r.perGarment, cell: ({ row }) => formatQty(row.original.perGarment, row.original.uom), meta: { numeric: true } },
    { id: "uom", header: "Unit", accessorFn: (r) => r.uom },
    { id: "total", header: `For ${pieces} pieces`, accessorFn: (r) => r.total, cell: ({ row }) => formatQty(row.original.total, row.original.uom), meta: { numeric: true } },
  ];
  return (
    <section className="flex flex-col gap-2" aria-label="Raw materials for this order">
      <h2 className="font-display text-base font-semibold">Raw materials for this order</h2>
      {loading ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <>
          {all?.problem ? (
            <p role="alert" className="text-sm text-destructive">
              {all.problem}
            </p>
          ) : null}
          {rows.length > 0 ? <DataTable caption="Raw materials for this order" data={rows} columns={columns} /> : <p className="text-sm text-muted-foreground">No raw materials are listed for this colour.</p>}
        </>
      )}
    </section>
  );
}

/** "Make to stock", or "Make to order" with a link to the customer order. */
export function MadeFor({ order }: { order: ProductionOrder }) {
  const sales = orderHooks.useOne(order.supply === "to-order" ? order.salesOrderId : undefined).data ?? undefined;
  if (order.supply !== "to-order" || !order.salesOrderId) return <>Make to stock</>;
  return (
    <>
      Make to order ·{" "}
      {sales ? (
        <Link href={recordHref("orders", sales.id)} className="font-mono text-primary-text underline">
          {sales.number}
        </Link>
      ) : (
        <span className="font-mono">{order.salesOrderId}</span>
      )}
    </>
  );
}
