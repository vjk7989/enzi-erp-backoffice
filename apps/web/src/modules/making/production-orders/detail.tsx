"use client";

import { localToday } from "@enzi/domain/dates";
import { LATE_REASON_LABELS, type LateReason } from "@enzi/domain/procurement/purchase-order";
import { requiredQty, issuedQty, toIssueQty } from "@enzi/domain/procurement/work-order";
import { exFactoryNow, lateStages, stageDone, wipByStage, type DueStage, type StageReportInput } from "@enzi/domain/production/order";
import { stageLabel, stagesOf } from "@enzi/domain/production/stages";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FactCell,
  FactRow,
  HistoryTimeline,
  Skeleton,
  StatusPill,
  formatDate,
  formatQty,
  toast,
} from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";

import { OUTBOX_CHANNELS, useSend } from "@/src/data/outbox";
import users from "@/src/data/seed/users.json";
import { useSession } from "@/src/data/session";
import { absoluteLink, recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { toastFailure } from "@/src/shell/toast-failure";

import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import type { Columns } from "../../buying/purchase-orders/ui";
import { useActor } from "../../buying/requisitions/ctx";
import { timelineEntries } from "../../buying/requisitions/shared";
import { useBalances } from "../../stock/ledger/data";
import { stylesHooks } from "../../stock/styles/data";
import { InspectionsForOrder } from "../inspections/for-order";
import { techPackHooks, versionLabel } from "../tech-packs/data";
import {
  FABRIC_LABELS,
  PRODUCTION_STATUS_LABELS,
  PRODUCTION_STATUS_TONES,
  colourName,
  lateReason,
  newFinishDate,
  productionOrderHooks,
  reportStage,
} from "./data";
import { CloseOutSection } from "./close-out";
import { MadeFor, RawMaterialsSection } from "./raw-materials";
import { StageBoard } from "./stage-board";
import { StageLateDialog, StageReportDialog } from "./stage-report-dialog";
import { WipCard } from "./wip-card";

const link = "font-mono text-primary-text underline";
const dueLabel = (stage: DueStage) => (stage === "exFactory" ? "Ex-factory" : stageLabel(stage));

type Row = { stage: DueStage; due: string; in?: number; good?: number; rejected?: number; done?: boolean; jobWork?: boolean; late?: { daysLate: number } };

/** Who hears about a late order: the PO owner, else the first active sourcing user, else the founder. */
const sourcingLead = (ownerId: string) => {
  const active = users.filter((u) => u.status === "active");
  return active.find((u) => u.id === ownerId) ?? active.find((u) => u.role === "sourcing") ?? active.find((u) => u.role === "founder");
};

export function ProductionOrderDetail({ id }: { id: string }) {
  const { can } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const qc = useQueryClient();
  const send = useSend();
  const q = productionOrderHooks.useOne(id);
  const order = q.data ?? undefined;
  const po = poHooks.useOne(order?.poId).data ?? undefined;
  const pack = techPackHooks.useOne(order?.techPackId).data ?? undefined;
  const style = stylesHooks.useOne(order?.styleId).data ?? undefined;
  const factory = po ? m.supplier(po.supplierId) : undefined;
  const stock = useBalances({ state: "ready", locationId: factory?.locationId ?? "" });
  const [reporting, setReporting] = useState(false);
  const [lateFor, setLateFor] = useState<DueStage | null>(null);
  const [finishing, setFinishing] = useState(false);
  const notifying = useRef(false);
  const today = localToday();

  if (q.isPending || m.loading) return <Skeleton className="h-40 w-full" />;
  if (!order) {
    return <EmptyState title="We can't find that production order." description="It may have been deleted, or the link is out of date." />;
  }

  const manage = can("production.manage");
  const late = lateStages(order, today);
  const wip = wipByStage(order);
  const stages = stagesOf(order);
  const inProgress = stages.reduce((s, st) => s + Math.max(0, wip[st.name].in - wip[st.name].good - wip[st.name].rejected), 0);
  const rejected = stages.reduce((s, st) => s + wip[st.name].rejected, 0);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["production-orders"] }), qc.invalidateQueries({ queryKey: ["purchase-orders"] })]);

  const report = async (input: StageReportInput) => {
    const r = await reportStage(order.id, input, ctx(), today);
    await refresh();
    if (!r.ok) return r.error;
    setReporting(false);
    toast(r.poProblem ? `The report is saved, but ${r.poProblem}` : "The report is saved.");
    return null;
  };

  const saveLate = async (stage: DueStage, input: { reason: LateReason["reason"]; note?: string }) => {
    const r = await lateReason(order.id, stage, input, ctx(), today);
    await refresh();
    if (!r.ok) return r.error;
    setLateFor(null);
    toast("The late reason is recorded.");
    return null;
  };

  const saveFinish = async (input: { exFactory: string; reason: LateReason["reason"]; note?: string }) => {
    try {
      const r = await newFinishDate(order.id, input, ctx(), today);
      await refresh();
      if (!r.ok) return r.error;
      setFinishing(false);
      toast("The new finish date is saved.");
    } catch (e) {
      toastFailure(e);
    }
    return null;
  };
  const revised = order.revisions?.at(-1);

  const notify = async () => {
    if (notifying.current) return;
    const lead = sourcingLead(po?.ownerId ?? "");
    if (!lead) return void toast("There is nobody to tell yet.");
    notifying.current = true;
    try {
      const lines = late.map((l) => `${dueLabel(l.stage)}: ${l.daysLate} ${l.daysLate === 1 ? "day" : "days"} late${order.lateReasons[l.stage] ? ` (${LATE_REASON_LABELS[order.lateReasons[l.stage].reason]})` : ""}`);
      const path = recordHref("production-orders", order.id);
      const written = await send.mutateAsync({
        refType: "production-orders",
        refId: order.id,
        to: { name: lead.name, email: lead.email },
        channels: [...OUTBOX_CHANNELS],
        subject: `${order.number} is running late`,
        text: `${order.number} (${factory?.name ?? "the factory"}) is late.\n${lines.join("\n")}`,
        link: absoluteLink(path),
      });
      toast(written ? `Saved a message to ${lead.name} in the outbox. Nothing was really sent (demo).` : `${lead.name} was already told today.`);
    } finally {
      notifying.current = false;
    }
  };

  const rows: Row[] = [
    ...stages.map((s) => ({ stage: s.name as DueStage, due: order.plan[s.name], in: wip[s.name].in, good: wip[s.name].good, rejected: wip[s.name].rejected, done: stageDone(order, s.name), jobWork: s.mode === "job-work" })),
    { stage: "exFactory" as DueStage, due: exFactoryNow(order) },
  ].map((r) => ({ ...r, late: late.find((l) => l.stage === r.stage) }));
  const num = (v: number | undefined) => (v === undefined ? "—" : String(v));
  const columns: Columns<Row> = [
    { id: "stage", header: "Stage", accessorFn: (r) => dueLabel(r.stage) + (r.jobWork ? " (job work)" : "") },
    { id: "due", header: "Due", accessorFn: (r) => r.due, cell: ({ row: { original: r } }) =>
        r.stage === "exFactory" && revised
          ? `${formatDate(order.plan.exFactory)}, now ${formatDate(r.due)}: ${LATE_REASON_LABELS[revised.reason]}${revised.note ? ` (${revised.note})` : ""}`
          : formatDate(r.due),
    },
    { id: "in", header: "In", accessorFn: (r) => r.in ?? 0, cell: ({ row }) => num(row.original.in), meta: { numeric: true } },
    { id: "good", header: "Good", accessorFn: (r) => r.good ?? 0, cell: ({ row }) => num(row.original.good), meta: { numeric: true } },
    { id: "rejected", header: "Rejected", accessorFn: (r) => r.rejected ?? 0, cell: ({ row }) => num(row.original.rejected), meta: { numeric: true } },
    { id: "done", header: "Done", accessorFn: (r) => (r.done ? "Yes" : r.in === undefined ? "—" : "No") },
    {
      id: "late",
      header: "Late",
      enableSorting: false,
      accessorFn: (r) => (r.late ? "Late" : ""),
      cell: ({ row: { original: r } }) => {
        if (!r.late) return null;
        const why = order.lateReasons[r.stage];
        return (
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill tone="red">
              Late {r.late.daysLate} {r.late.daysLate === 1 ? "day" : "days"}
            </StatusPill>
            {why ? (
              <span className="text-xs">
                {LATE_REASON_LABELS[why.reason]}
                {why.note ? ` (${why.note})` : ""}
              </span>
            ) : null}
            {manage ? (
              <Button size="sm" variant="outline" aria-label={`Record late reason for ${dueLabel(r.stage)}`} onClick={() => setLateFor(r.stage)}>
                {why ? "Change reason" : "Record late reason"}
              </Button>
            ) : null}
          </span>
        );
      },
    },
  ];

  const components = po?.components ?? [];
  const atFactory = (materialId: string) => (stock.data ?? []).filter((b) => b.skuId === materialId).reduce((s, b) => s + b.qty, 0);
  const materialColumns: Columns<(typeof components)[number]> = po
    ? [
        { id: "material", header: "Material", accessorFn: (c) => m.materialLabel(c.materialId) },
        { id: "required", header: "Required", accessorFn: (c) => requiredQty(po, c), cell: ({ row }) => formatQty(requiredQty(po, row.original), row.original.uom), meta: { numeric: true } },
        { id: "issued", header: "Issued", accessorFn: (c) => issuedQty(po, c.materialId), cell: ({ row }) => formatQty(issuedQty(po, row.original.materialId), row.original.uom), meta: { numeric: true } },
        { id: "toIssue", header: "Still to issue", accessorFn: (c) => toIssueQty(po, c), cell: ({ row }) => formatQty(toIssueQty(po, row.original), row.original.uom), meta: { numeric: true } },
        {
          id: "stock",
          header: "Stock at the factory",
          accessorFn: (c) => atFactory(c.materialId),
          cell: ({ row }) => (factory?.locationId ? formatQty(atFactory(row.original.materialId), row.original.uom) : "—"),
          meta: { numeric: true },
        },
      ]
    : [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Making"
        title={order.number}
        subtitle={`${style?.name ?? "Style"} · ${colourName(order.colourCode)} at ${factory?.name ?? "the factory"}`}
        back={{ label: "Production", href: "/making" }}
        actions={
          manage && order.status !== "closed" ? <Button onClick={() => setReporting(true)}>Report progress</Button> : undefined
        }
      />
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <StatusPill tone={PRODUCTION_STATUS_TONES[order.status]}>{PRODUCTION_STATUS_LABELS[order.status]}</StatusPill>
        {late.length > 0 ? <StatusPill tone="red">Late</StatusPill> : null}
        {manage && late.length > 0 ? (
          <Button size="sm" variant="outline" onClick={() => void notify()}>
            Notify sourcing lead (demo)
          </Button>
        ) : null}
      </p>

      <FactRow className="flex-wrap">
        <FactCell label="Style" value={`${style?.name ?? "—"} · ${colourName(order.colourCode)}`} />
        <FactCell label="Factory" value={factory?.name ?? "—"} />
        <FactCell
          label="Purchase order"
          value={po ? <Link href={recordHref("purchase-orders", po.id)} className={link}>{po.number}</Link> : "—"}
        />
        <FactCell
          label="Tech pack"
          value={
            <Link href={recordHref("tech-packs", order.techPackId)} className={link}>
              {pack ? `${pack.number} ` : ""}
              {pack ? versionLabel(pack) : `v${order.techPackVersion}`}
            </Link>
          }
        />
        <FactCell label="Made for" value={<MadeFor order={order} />} />
        <FactCell label="Fabric by" value={FABRIC_LABELS[order.fabricBy]} />
        <FactCell label="Size ratio" value={order.sizeRatio.map((r) => `${r.size} ${r.qty}`).join(" · ")} />
      </FactRow>

      <section className="flex flex-col gap-2" aria-label="Stages">
        <h2 className="font-display text-base font-semibold">Stages and time and action</h2>
        <DataTable caption="Stages" data={rows} columns={columns} />
        {manage && order.status !== "closed" ? (
          <Button size="sm" variant="outline" className="self-start" onClick={() => setFinishing(true)}>
            New finish date
          </Button>
        ) : null}
        {revised && po ? (
          <p className="text-sm text-muted-foreground">
            The order&apos;s due date does not move by itself. Change it on{" "}
            <Link href={recordHref("purchase-orders", po.id)} className={link}>
              {po.number}
            </Link>
            .
          </p>
        ) : null}
        <p className="text-sm" data-numeric>
          Work in progress: <span className="font-mono font-semibold">{inProgress}</span> pieces · rejected so far: <span className="font-mono font-semibold">{rejected}</span>
        </p>
        {late.some((l) => l.stage === "exFactory") && po ? (
          <Card className="gap-1 px-5 py-4" aria-label="Late delivery">
            <h3 className="text-[13px] text-muted-foreground">Ex-factory is late</h3>
            <p className="text-[13.5px]">
              The reason and any penalty debit note for late delivery stay on{" "}
              <Link href={recordHref("purchase-orders", po.id)} className={link}>
                {po.number}
              </Link>
              .
              {po.late ? ` Reason there: ${LATE_REASON_LABELS[po.late.reason]}.` : ""}
            </p>
          </Card>
        ) : null}
      </section>

      <StageBoard order={order} today={today} tolerance={(po?.lines.find((l) => l.id === order.poLineId)?.tolerancePct ?? 0) / 100} />

      <WipCard order={order} />

      <section className="flex flex-col gap-2" aria-label="Materials">
        <h2 className="font-display text-base font-semibold">Materials</h2>
        {components.length === 0 ? (
          <p className="text-sm text-muted-foreground">{order.fabricBy === "factory" ? "The factory buys the fabric, so ENZI issues nothing." : "No materials are listed on the purchase order."}</p>
        ) : (
          <DataTable caption="Materials supplied by ENZI" data={components} columns={materialColumns} />
        )}
      </section>

      <RawMaterialsSection order={order} pack={pack} />

      <CloseOutSection order={order} />

      <InspectionsForOrder orderId={order.id} />

      <HistoryTimeline className="max-w-3xl" title="History" entries={timelineEntries(order.history)} />

      {reporting ? <StageReportDialog order={order} today={today} onSubmit={report} onClose={() => setReporting(false)} /> : null}
      {lateFor ? (
        <StageLateDialog title={`Record late reason: ${dueLabel(lateFor)}`} onSubmit={(i) => saveLate(lateFor, i)} onClose={() => setLateFor(null)} />
      ) : null}
      {finishing ? (
        <StageLateDialog title="New finish date" newDate={{ min: today }} onSubmit={saveFinish} onClose={() => setFinishing(false)} />
      ) : null}
    </div>
  );
}
