"use client";

import { explodeBom } from "@enzi/domain/production/bom";
import { consumptionPlan, type ConsumptionRow } from "@enzi/domain/production/close-out";
import { finalPassedQty } from "@enzi/domain/production/inspection";
import { issuedQty } from "@enzi/domain/procurement/work-order";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { Button, DataTable, FieldError, Input, formatDate, formatQty, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";

import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import type { Columns } from "../../buying/purchase-orders/ui";
import { useActor } from "../../buying/requisitions/ctx";
import { MOVEMENTS_KEY } from "../../stock/ledger/data";
import { ALL } from "../../stock/styles/data";
import { inspectionHooks } from "../inspections/data";
import { techPackHooks } from "../tech-packs/data";
import { closeOutOrder } from "./data";

/** Consumption against plan per material, and the one-time close-out. A closed order shows what was saved. */
export function CloseOutSection({ order }: { order: ProductionOrder }) {
  const { can } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const qc = useQueryClient();
  const po = poHooks.useOne(order.poId).data ?? undefined;
  const pack = techPackHooks.useOne(order.techPackId).data ?? undefined;
  const inspections = inspectionHooks.useList(ALL).data?.items;
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  if (order.status === "closed") {
    const closed = order.closeOut;
    return (
      <section className="flex flex-col gap-2" aria-label="Close-out">
        <h2 className="font-display text-base font-semibold">Close-out</h2>
        {closed ? (
          <>
            <p className="text-sm">
              Closed by {closed.closedBy} on {formatDate(closed.closedAt)}.
            </p>
            <DataTable
              caption="Saved close-out"
              data={closed.rows}
              columns={[
                { id: "material", header: "Material", accessorFn: (r) => m.materialLabel(r.materialId) },
                { id: "consumed", header: "Consumed", accessorFn: (r) => r.consumed, cell: ({ row }) => formatQty(row.original.consumed, m.material(row.original.materialId)?.uom ?? ""), meta: { numeric: true } },
              ]}
            />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">This order was closed without a saved close-out.</p>
        )}
      </section>
    );
  }
  if (order.status !== "in-production" || !po || !pack) return null;

  const receivedGood = po.lines.find((l) => l.id === order.poLineId)?.receivedQty ?? 0;
  const entered = Object.fromEntries(Object.entries(typed).filter(([, v]) => v.trim() !== "" && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
  const explodeProblem = m.loading ? null : explodeBom(pack.bom, order.colourCode, m.materials, receivedGood).problem;
  const plan = consumptionPlan({
    order,
    techPack: pack,
    materials: m.materials,
    receivedGood,
    issuedByMaterial: Object.fromEntries((po.components ?? []).map((c) => [c.materialId, issuedQty(po, c.materialId)])),
    fabricBy: order.fabricBy,
    fabricIds: m.materials.filter((x) => x.kind === "fabric").map((x) => x.id),
    consumedByMaterial: entered,
  });
  const passed = finalPassedQty(order.id, inspections ?? []);
  const manage = can("production.manage");

  const columns: Columns<ConsumptionRow> = [
    { id: "material", header: "Material", accessorFn: (r) => m.materialLabel(r.materialId) },
    { id: "planned", header: "Planned", accessorFn: (r) => r.planned, cell: ({ row }) => formatQty(row.original.planned, row.original.uom), meta: { numeric: true } },
    { id: "issued", header: "Issued", accessorFn: (r) => r.issued, cell: ({ row }) => (row.original.supplier === "factory" ? "factory" : formatQty(row.original.issued, row.original.uom)), meta: { numeric: true } },
    {
      id: "consumed",
      header: "Consumed",
      accessorFn: (r) => r.consumed,
      meta: { numeric: true },
      cell: ({ row: { original: r } }) =>
        r.supplier === "factory" || !manage ? (
          r.supplier === "factory" ? "factory" : formatQty(r.consumed, r.uom)
        ) : (
          <Input
            aria-label={`Consumed ${m.materialLabel(r.materialId)}`}
            inputMode="decimal"
            className="w-28 text-right"
            value={typed[r.materialId] ?? String(r.consumed)}
            onChange={(e) => setTyped((t) => ({ ...t, [r.materialId]: e.target.value }))}
          />
        ),
    },
    { id: "leftover", header: "Leftover", accessorFn: (r) => r.leftover, cell: ({ row }) => (row.original.supplier === "factory" ? "—" : formatQty(row.original.leftover, row.original.uom)), meta: { numeric: true } },
    { id: "variance", header: "Variance", accessorFn: (r) => r.variancePct ?? 0, cell: ({ row }) => (row.original.variancePct === null ? "—" : `${row.original.variancePct}%`), meta: { numeric: true } },
  ];

  const close = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const all = Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v.trim() === "" ? NaN : Number(v)]));
      const r = await closeOutOrder(order.id, all, ctx());
      await Promise.all([qc.invalidateQueries({ queryKey: ["production-orders"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
      if (!r.ok) return void setProblem(r.error);
      setProblem(null);
      toast(`${order.number} is closed.`);
    } finally {
      busy.current = false;
    }
  };

  return (
    <section className="flex flex-col gap-2" aria-label="Close-out">
      <h2 className="font-display text-base font-semibold">Close-out</h2>
      <p className="text-sm" data-numeric>
        Received good: <span className="font-mono font-semibold">{receivedGood}</span> · passed final inspection: <span className="font-mono font-semibold">{passed}</span>
      </p>
      <DataTable caption="Consumption against plan" data={plan} columns={columns} />
      {explodeProblem ? <FieldError>{explodeProblem}</FieldError> : null}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      {manage ? (
        <div>
          <Button disabled={m.loading || explodeProblem !== null} onClick={() => void close()}>Close out</Button>
        </div>
      ) : null}
    </section>
  );
}
