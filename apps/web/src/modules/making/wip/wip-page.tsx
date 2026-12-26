"use client";

import { fromMinor } from "@enzi/domain/finance/money";
import { idleDaysProblem } from "@enzi/domain/production/wip";
import { Button, DataTable, ErrorState, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatusPill, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import type { Columns } from "../../buying/purchase-orders/ui";
import { useActor } from "../../buying/requisitions/ctx";
import { MOVEMENTS_KEY } from "../../stock/ledger/data";
import { ALL, stylesHooks } from "../../stock/styles/data";
import { colourName } from "../production-orders/data";
import { useWip, writeOff, type WipRow } from "./data";
import { WriteOffDialog } from "./write-off-dialog";

const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (minor: number) => inr2.format(fromMinor(minor, "INR"));
const NOT_VALUED = "Not valued (Singapore book)";

/** Every open production order at cost with its days idle, and the founder's write-off. */
export function WipPage() {
  const { can } = useSession();
  const { ctx } = useActor();
  const qc = useQueryClient();
  const m = useMasters();
  const styles = stylesHooks.useList(ALL);
  const wip = useWip();
  const [days, setDays] = useState("30");
  const [show, setShow] = useState<"all" | "stuck">("all");
  const [target, setTarget] = useState<WipRow | null>(null);

  const problem = idleDaysProblem(days);
  const n = problem ? 30 : Number(days.trim());
  const stuck = (r: WipRow) => !problem && !!r.wip && r.wip.daysIdle >= n;
  const shown = wip.rows.filter((r) => show === "all" || stuck(r)).sort((a, b) => (show === "stuck" ? b.wip!.daysIdle - a.wip!.daysIdle : 0));
  const unvalued = wip.rows.filter((r) => r.wip && r.wip.unvalued.length > 0);
  const total = wip.materialMinor + wip.labourMinor;

  const columns: Columns<WipRow> = [
    {
      id: "order",
      header: "Order",
      accessorFn: (r) => r.order.number,
      cell: ({ row: { original: r } }) => (
        <Link href={recordHref("production-orders", r.order.id)} className="font-mono text-[13px] font-semibold text-primary-text underline">
          {r.order.number}
        </Link>
      ),
    },
    { id: "style", header: "Style", accessorFn: (r) => `${styles.data?.items.find((s) => s.id === r.order.styleId)?.name ?? r.order.styleId} · ${colourName(r.order.colourCode)}` },
    { id: "factory", header: "Factory", accessorFn: (r) => m.supplierName(r.po.supplierId) },
    { id: "stage", header: "At stage", accessorFn: (r) => r.wip?.atStage ?? "—" },
    { id: "pieces", header: "Pieces in work", accessorFn: (r) => r.wip?.piecesInWork ?? 0, cell: ({ row: { original: r } }) => (r.wip ? r.wip.piecesInWork.toLocaleString("en-IN") : "—"), meta: { numeric: true } },
    { id: "material", header: "Material", accessorFn: (r) => r.wip?.materialMinor ?? 0, cell: ({ row: { original: r } }) => (r.wip ? money(r.wip.materialMinor) : "—"), meta: { numeric: true } },
    { id: "labour", header: "Job work", accessorFn: (r) => r.wip?.labourMinor ?? 0, cell: ({ row: { original: r } }) => (r.wip ? money(r.wip.labourMinor) : "—"), meta: { numeric: true } },
    { id: "total", header: "Total", accessorFn: (r) => r.wip?.totalMinor ?? 0, cell: ({ row: { original: r } }) => (r.wip ? money(r.wip.totalMinor) : NOT_VALUED), meta: { numeric: true } },
    { id: "last", header: "Last activity", accessorFn: (r) => r.wip?.lastActivity ?? "", cell: ({ row: { original: r } }) => (r.wip ? formatDate(r.wip.lastActivity) : "—") },
    {
      id: "idle",
      header: "Days idle",
      accessorFn: (r) => r.wip?.daysIdle ?? 0,
      meta: { numeric: true },
      cell: ({ row: { original: r } }) =>
        r.wip ? (
          <span className="inline-flex items-center gap-2">
            {r.wip.daysIdle}
            {stuck(r) ? <StatusPill tone="red">Stuck</StatusPill> : null}
          </span>
        ) : (
          "—"
        ),
    },
    ...(can("production.writeOff")
      ? [
          {
            id: "write-off",
            header: "",
            cell: ({ row: { original: r } }) => (
              <Button variant="outline" size="sm" onClick={() => setTarget(r)}>
                {`Write off ${r.order.number}`}
              </Button>
            ),
          } as Columns<WipRow>[number],
        ]
      : []),
  ];

  const submit = async (row: WipRow, input: Parameters<typeof writeOff>[1]) => {
    const r = await writeOff(row.order.id, input, ctx());
    await Promise.all([qc.invalidateQueries({ queryKey: ["production-orders"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
    if (!r.ok) return r.error;
    setTarget(null);
    toast(`${row.order.number} is written off. Post it from Money › Overview.`);
    return null;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Making" title="Work in progress" subtitle="What is at the factories, at cost, and what has stopped moving." />
      <div className="flex flex-wrap items-start gap-3">
        <Field label="Stuck after (days)" htmlFor="wip-days" error={problem}>
          <Input id="wip-days" inputMode="numeric" className="w-32" value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Field label="Show" htmlFor="wip-show">
          <Select value={show} onValueChange={(v) => setShow(v as "all" | "stuck")}>
            <SelectTrigger id="wip-show" aria-label="Show" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Every open order</SelectItem>
              <SelectItem value="stuck">Stuck only</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-5">
        {[
          ["Material at factories", wip.materialMinor],
          ["Job work", wip.labourMinor],
          ["Total", total],
          ["Conversions (extra cost)", wip.conversionMinor],
          ["Account 1330 (India book)", wip.glMinor],
        ].map(([label, minor]) => (
          <div key={label as string}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold" data-numeric>
              {money(minor as number)}
            </dd>
          </div>
        ))}
      </dl>
      {!wip.loading && wip.labourMinor - wip.conversionMinor !== wip.glMinor ? <p className="text-sm text-muted-foreground">The books differ until Money posts new events.</p> : null}
      {wip.failed ? (
        <ErrorState message="The production orders could not be loaded." />
      ) : (
        <DataTable
          caption="Work in progress"
          data={shown.map((r) => ({ ...r, id: r.order.id }))}
          columns={columns}
          loading={wip.loading || styles.isPending}
          emptyText={show === "stuck" && !problem ? `Nothing has been idle for ${days.trim()} days or more.` : "No production order is in progress."}
        />
      )}
      {unvalued.map((r) => (
        <p key={r.order.id} className="text-sm text-muted-foreground">
          No cost yet: {r.wip!.unvalued.map((id) => m.material(id)?.name ?? id).join(", ")} ({r.order.number}).
        </p>
      ))}
      {target ? <WriteOffDialog row={target} onSubmit={(input) => submit(target, input)} onClose={() => setTarget(null)} /> : null}
    </div>
  );
}
