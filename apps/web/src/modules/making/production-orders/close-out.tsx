"use client";

import { explodeBom } from "@enzi/domain/production/bom";
import { consumptionPlan, materialUse, orderStock, takeFrom, type ConsumptionRow } from "@enzi/domain/production/close-out";
import { finalPassedQty } from "@enzi/domain/production/inspection";
import { issuedQty } from "@enzi/domain/procurement/work-order";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { round3 } from "@enzi/domain/stock/ledger";
import { Button, DataTable, FieldError, Input, formatDate, formatQty, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { toastFailure } from "@/src/shell/toast-failure";

import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import type { Columns } from "../../buying/purchase-orders/ui";
import { useActor } from "../../buying/requisitions/ctx";
import { MOVEMENTS_KEY, useMovements } from "../../stock/ledger/data";
import { ALL } from "../../stock/styles/data";
import { inspectionHooks } from "../inspections/data";
import { techPackHooks } from "../tech-packs/data";
import { closeOutOrder, factoryStock } from "./data";

/** A roll or a material's loose stock. `there` and `used` are the screen's; `plan` is the material's line. */
type Row = { id: string; plan: ConsumptionRow; lotId?: string; first: boolean; there: number; defaultUsed: number };
type Typed = { used?: string; wasted?: string };

const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

/** "Fabric: 1.273 m per piece, tech pack 1.300 · waste 2.1%" (R9). */
function perPieceLine(label: string, uom: string, u: ReturnType<typeof materialUse>, techPack?: number): string {
  if (u.used === 0 && u.wasted === 0) return ""; // nothing to say
  const pack = techPack === undefined ? "" : `, tech pack ${techPack.toFixed(3)}`;
  const waste = u.wastePct === undefined ? "" : ` · waste ${u.wastePct}%`;
  return `${label}: ${u.perPiece!.toFixed(3)} ${uom} per piece${pack}${waste}`;
}

function UseLines({ lines: all }: { lines: { id: string; line: string }[] }) {
  const lines = all.filter((u) => u.line);
  return lines.length ? (
    <ul className="text-sm text-muted-foreground" data-numeric>
      {lines.map((u) => (
        <li key={u.id}>{u.line}</li>
      ))}
    </ul>
  ) : null;
}

/** Consumption against plan per roll and loose material, and the one-time close-out. A closed order shows what was saved. */
export function CloseOutSection({ order }: { order: ProductionOrder }) {
  const { can } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const qc = useQueryClient();
  const po = poHooks.useOne(order.poId).data ?? undefined;
  const pack = techPackHooks.useOne(order.techPackId).data ?? undefined;
  const inspections = inspectionHooks.useList(ALL).data?.items;
  const movements = useMovements().data;
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  if (order.status === "closed") {
    const closed = order.closeOut;
    const qty = (id: string, n: number) => formatQty(n, m.material(id)?.uom ?? "");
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
                ...(closed.rows.some((r) => r.lotId) ? [{ id: "roll", header: "Roll", accessorFn: (r: (typeof closed.rows)[number]) => r.lotId ?? "Loose" }] : []),
                { id: "used", header: "Used", accessorFn: (r) => round3(r.consumed - (r.wasted ?? 0)), cell: ({ row: { original: r } }) => qty(r.materialId, r.consumed - (r.wasted ?? 0)), meta: { numeric: true } },
                ...(closed.rows.some((r) => r.wasted !== undefined)
                  ? [{ id: "wasted", header: "Wasted", accessorFn: (r: (typeof closed.rows)[number]) => r.wasted ?? 0, cell: ({ row }: { row: { original: (typeof closed.rows)[number] } }) => qty(row.original.materialId, row.original.wasted ?? 0), meta: { numeric: true } }]
                  : []),
              ]}
            />
            {closed.pieces ? (
              <UseLines
                lines={[...new Set(closed.rows.map((r) => r.materialId))].map((id) => ({
                  id,
                  line: perPieceLine(m.materialLabel(id), m.material(id)?.uom ?? "", materialUse(closed.rows, id, closed.pieces!)),
                }))}
              />
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">This order was closed without a saved close-out.</p>
        )}
      </section>
    );
  }
  if (order.status !== "in-production" || !po || !pack) return null;

  const receivedGood = po.lines.find((l) => l.id === order.poLineId)?.receivedQty ?? 0;
  const explodeProblem = m.loading ? null : explodeBom(pack.bom, order.colourCode, m.materials, receivedGood).problem;
  const planInput = {
    order,
    techPack: pack,
    materials: m.materials,
    receivedGood,
    issuedByMaterial: Object.fromEntries((po.components ?? []).map((c) => [c.materialId, issuedQty(po, c.materialId)])),
    fabricBy: order.fabricBy,
    fabricIds: m.materials.filter((x) => x.kind === "fabric").map((x) => x.id),
  };
  const factoryLocationId = m.supplier(po.supplierId)?.locationId;
  const stock = movements && factoryLocationId ? factoryStock(movements, factoryLocationId, po.companyId) : [];
  const rows = consumptionPlan(planInput).flatMap((p): Row[] => {
    const key = (lotId?: string) => JSON.stringify([p.materialId, lotId ?? ""]);
    if (p.supplier === "factory") return [{ id: key(), plan: p, first: true, there: 0, defaultUsed: 0 }];
    // This order's share of the loose stock is what was issued and is not on its rolls at the factory now. An issue
    // by roll from before E34.5 is loose there, so its roll number alone says nothing.
    const mine = orderStock(po, stock, p.materialId);
    const share = Math.max(0, round3(p.issued - mine.reduce((t, s) => t + (s.lotId ? s.qty : 0), 0)));
    const held = mine
      .map((s) => (s.lotId ? s : { ...s, qty: Math.min(s.qty, share) }))
      .filter((s) => s.qty > 0);
    const there = held.length ? held : [{ materialId: p.materialId, qty: 0, lotId: undefined }];
    // What the rows do not hold goes on the last one, so the close-out refuses it rather than dropping it.
    const taken = takeFrom(there.map((s, i) => (i === there.length - 1 ? { ...s, qty: Infinity } : s)), p.consumed) ?? [];
    return there.map((s, i) => ({ id: key(s.lotId), plan: p, lotId: s.lotId, first: i === 0, there: s.qty, defaultUsed: taken.find((t) => t.lotId === s.lotId)?.qty ?? 0 }));
  });
  const used = (r: Row) => num(typed[r.id]?.used ?? String(r.defaultUsed));
  const wasted = (r: Row) => num(typed[r.id]?.wasted ?? "0");
  // What closeOut takes: consumed is used plus wasted. The factory's own material has no row.
  const entries = rows
    .filter((r) => r.plan.supplier === "enzi")
    .map((r) => ({ materialId: r.plan.materialId, lotId: r.lotId, consumed: round3(used(r) + wasted(r)), wasted: wasted(r) }));
  const totals: Record<string, number> = {};
  for (const e of entries) totals[e.materialId] = round3((totals[e.materialId] ?? 0) + e.consumed);
  // For the variance; a material with a box that is not a number yet keeps the planned figure.
  const plan = consumptionPlan({ ...planInput, consumedByMaterial: Object.fromEntries(Object.entries(totals).filter(([, v]) => Number.isFinite(v))) });
  const passed = finalPassedQty(order.id, inspections ?? []);
  const manage = can("production.manage");
  const byRoll = rows.some((r) => r.lotId);
  const rowLabel = (r: Row) => {
    const label = m.materialLabel(r.plan.materialId);
    if (r.lotId) return `${label}, roll ${r.lotId}`;
    return rows.some((x) => x.plan.materialId === r.plan.materialId && x.lotId) ? `${label}, loose` : label;
  };

  const quantity = (id: keyof Typed, header: string, value: (r: Row) => number): Columns<Row>[number] => ({
    id,
    header,
    enableSorting: false,
    meta: { numeric: true },
    cell: ({ row: { original: r } }) =>
      r.plan.supplier === "factory" ? (
        id === "used" ? "factory" : "—"
      ) : !manage ? (
        formatQty(value(r), r.plan.uom)
      ) : (
        <Input
          aria-label={`${header} ${rowLabel(r)}`}
          inputMode="decimal"
          className="w-28 text-right"
          value={typed[r.id]?.[id] ?? String(value(r))}
          onChange={(e) => setTyped((t) => ({ ...t, [r.id]: { ...t[r.id], [id]: e.target.value } }))}
        />
      ),
  });
  const text = (id: string, header: string, cell: (r: Row) => string, numeric = true): Columns<Row>[number] => ({
    id,
    header,
    enableSorting: false,
    meta: { numeric },
    cell: ({ row }) => cell(row.original),
  });
  const variance = (r: Row) => plan.find((p) => p.materialId === r.plan.materialId)?.variancePct ?? null;
  const columns: Columns<Row> = [
    text("material", "Material", (r) => m.materialLabel(r.plan.materialId), false),
    ...(byRoll ? [text("roll", "Roll", (r) => r.lotId ?? "Loose", false)] : []),
    text("planned", "Planned", (r) => (r.first ? formatQty(r.plan.planned, r.plan.uom) : "")),
    text("issued", "Issued", (r) => (!r.first ? "" : r.plan.supplier === "factory" ? "factory" : formatQty(r.plan.issued, r.plan.uom))),
    ...(byRoll ? [text("there", "There", (r) => (r.plan.supplier === "factory" ? "—" : formatQty(r.there, r.plan.uom)))] : []),
    quantity("used", "Used", (r) => r.defaultUsed),
    quantity("wasted", "Wasted", () => 0),
    text("left", "Left", (r) => {
      const left = round3(r.there - used(r) - wasted(r));
      return r.plan.supplier === "factory" || !Number.isFinite(left) ? "—" : formatQty(left, r.plan.uom);
    }),
    text("variance", "Variance", (r) => (!r.first ? "" : variance(r) === null ? "—" : `${variance(r)}%`)),
  ];
  // Fabric per piece against the tech pack, and waste (R9). Information only.
  const use = rows
    .filter((r) => r.first && r.plan.supplier === "enzi")
    .flatMap(({ plan: p }) => {
      const u = materialUse(entries, p.materialId, receivedGood);
      if (u.perPiece === undefined || !Number.isFinite(u.used + u.wasted)) return [];
      return [{ id: p.materialId, line: perPieceLine(m.materialLabel(p.materialId), p.uom, u, p.planned / receivedGood) }];
    });

  const close = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await closeOutOrder(order.id, entries, ctx());
      await Promise.all([qc.invalidateQueries({ queryKey: ["production-orders"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
      if (!r.ok) return void setProblem(r.error);
      setProblem(null);
      toast(`${order.number} is closed.`);
    } catch (e) {
      toastFailure(e);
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
      <DataTable caption="Consumption against plan" data={rows} columns={columns} />
      <UseLines lines={use} />
      {explodeProblem ? <FieldError>{explodeProblem}</FieldError> : null}
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      {manage ? (
        <div>
          <Button disabled={m.loading || !movements || explodeProblem !== null} onClick={() => void close()}>Close out</Button>
        </div>
      ) : null}
    </section>
  );
}
