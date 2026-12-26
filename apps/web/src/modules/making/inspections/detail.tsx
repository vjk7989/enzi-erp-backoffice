"use client";

import { localToday } from "@enzi/domain/dates";
import { aqlPlan, defectCounts, newReinspection, suggestResult } from "@enzi/domain/production/inspection";
import { measurementOk } from "@enzi/domain/production/tech-pack";
import { Button, Card, CardContent, DataTable, DetailPanel, EmptyState, HistoryTimeline, Input, Skeleton, StatusPill, formatDate, toast } from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { newActionHref, recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { Attachments } from "../../buying/attachments";
import { useMasters } from "../../buying/masters";
import { poHooks } from "../../buying/purchase-orders/data";
import { useActor } from "../../buying/requisitions/ctx";
import { timelineEntries } from "../../buying/requisitions/shared";
import { ALL } from "../../stock/styles/data";
import { STATUS_LABELS as ACTION_STATUS_LABELS, STATUS_TONES as ACTION_STATUS_TONES, actionHooks } from "../actions/data";
import { defectTypeHooks } from "../defects/data";
import { productionOrderHooks } from "../production-orders/data";
import { serial, techPackHooks, versionLabel } from "../tech-packs/data";
import { CLASS_LABELS, KIND_LABELS, OUTCOME_LABELS, STATUS_LABELS, STATUS_TONES, inspectionHooks, inspectionRepo } from "./data";

const link = "font-mono text-primary-text underline";

export function InspectionDetail({ id }: { id: string }) {
  const { can } = useSession();
  const router = useRouter();
  const { ctx } = useActor();
  const m = useMasters();
  const busy = useRef(false);
  const q = inspectionHooks.useOne(id);
  const all = inspectionHooks.useList(ALL);
  const order = productionOrderHooks.useOne(q.data?.productionOrderId);
  const po = poHooks.useOne(q.data?.poId ?? order.data?.poId);
  const pack = techPackHooks.useOne(order.data?.techPackId);
  const create = inspectionHooks.useCreate();
  const actions = actionHooks.useList(ALL);
  // every type, switched off ones too: an old defect keeps its name
  const types = defectTypeHooks.useList(ALL);
  const [again, setAgain] = useState(localToday());

  if (q.isPending || types.isPending) return <Skeleton className="h-40 w-full" />;
  const insp = q.data;
  if (!insp) {
    return (
      <EmptyState
        title="We could not find that inspection."
        description="It may have been removed when the demo data was reset."
        action={
          <Button asChild variant="outline">
            <Link href="/making/inspections">Back to inspections</Link>
          </Button>
        }
      />
    );
  }

  const list = all.data?.items ?? [];
  const previous = list.find((i) => i.id === insp.previousId);
  const next = list.find((i) => i.previousId === insp.id);
  const opened = (actions.data?.items ?? []).filter((a) => a.source?.type === "inspection" && a.source.id === insp.id).sort((a, b) => a.number.localeCompare(b.number));
  const poms = pack.data?.poms ?? [];
  const plan = aqlPlan(insp.lotSize);
  const recorded = insp.status !== "planned";
  const counts = defectCounts(insp.defects, insp.measurements, poms);
  const suggested = suggestResult(insp, insp, poms);
  const canRecord = can("inspection.record") && (insp.round < 2 || can("inspection.reinspect"));
  const awaiting = insp.status === "failed" && insp.outcome === "rework" && !next;

  const planAgain = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const done = await serial(async () => {
        const fresh = (await inspectionRepo.list({ pageSize: 10_000 })).items;
        const r = newReinspection(insp, ctx(), again, fresh);
        return r.ok ? { ok: true as const, made: await create.mutateAsync(r.patch) } : r;
      });
      if (!done.ok) return void toast(done.error);
      toast(`${done.made.number} is planned as round ${done.made.round}.`);
      router.push(recordHref("inspections", done.made.id));
    } finally {
      busy.current = false;
    }
  };

  const forLink = insp.productionOrderId ? (
    order.data ? (
      <Link href={recordHref("production-orders", order.data.id)} className={link}>
        {order.data.number}
      </Link>
    ) : (
      insp.productionOrderId
    )
  ) : po.data ? (
    <Link href={recordHref("purchase-orders", po.data.id)} className={link}>
      {po.data.number}
    </Link>
  ) : (
    (insp.poId ?? "—")
  );

  return (
    <>
      <PageHeader
        eyebrow="Making"
        title={`${KIND_LABELS[insp.kind]} inspection ${insp.number}`}
        subtitle={
          insp.status === "planned"
            ? "Planned: nothing is recorded yet."
            : insp.status === "passed"
              ? "Passed."
              : `Failed: ${insp.outcome ? OUTCOME_LABELS[insp.outcome].toLowerCase() : "no outcome"}.`
        }
        back={{ label: "Inspections", href: "/making/inspections" }}
        actions={
          insp.status === "planned" && canRecord ? (
            <Button asChild>
              <Link href={`/making/inspections/record?id=${encodeURIComponent(insp.id)}`}>Record result</Link>
            </Button>
          ) : undefined
        }
      />
      <p className="mt-3 flex items-center gap-2 text-sm">
        <StatusPill tone={STATUS_TONES[insp.status]}>{STATUS_LABELS[insp.status]}</StatusPill>
        <span className="font-mono">{insp.number}</span>
        <span className="text-muted-foreground">round {insp.round}</span>
      </p>
      {insp.status === "planned" && !canRecord ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {can("inspection.record") ? "Only quality control can record a re-inspection." : "Only quality control or the founder can record a result."}
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardContent className="pt-6">
              <h2 className="mb-2 font-display text-base font-semibold">What is inspected</h2>
              <dl className="grid gap-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-muted-foreground">Lot size</dt>
                  <dd data-numeric className="font-mono font-semibold">{insp.lotSize}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Code letter</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan?.codeLetter ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Sample size</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan?.sampleSize ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Accept / reject</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan ? `${plan.accept} / ${plan.reject}` : "—"}</dd>
                </div>
              </dl>
              {pack.data ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Measured against{" "}
                  <Link href={recordHref("tech-packs", pack.data.id)} className="text-primary-text underline">
                    {pack.data.number} {versionLabel(pack.data)}
                  </Link>
                  , the version pinned on the production order.
                </p>
              ) : null}
            </CardContent>
          </Card>

          {recorded ? (
            <>
              <DataTable
                caption="Defects found"
                data={insp.defects}
                emptyText="No defects were found."
                columns={[
                  { id: "type", header: "Type", accessorFn: (d) => types.data?.items.find((x) => x.id === d.typeId)?.name ?? "—" },
                  { id: "class", header: "Class", accessorFn: (d) => CLASS_LABELS[d.class] },
                  { accessorKey: "description", header: "What was wrong" },
                  { id: "qty", header: "Pieces", accessorFn: (d) => d.qty, meta: { numeric: true } },
                  {
                    id: "photo",
                    header: "Photo",
                    accessorFn: (d) => d.photo?.name ?? "",
                    cell: ({ row }) =>
                      row.original.photo?.dataUrl ? (
                        <a href={row.original.photo.dataUrl} target="_blank" rel="noreferrer" className="text-primary-text underline">
                          {row.original.photo.name}
                        </a>
                      ) : (
                        (row.original.photo?.name ?? "")
                      ),
                  },
                ]}
              />
              <DataTable
                caption="Measurements in cm"
                data={insp.measurements}
                emptyText="Nothing was measured."
                columns={[
                  {
                    id: "point",
                    header: "Point",
                    accessorFn: (x) => `${x.pomCode} ${poms.find((p) => p.code === x.pomCode)?.name ?? ""}`,
                  },
                  { accessorKey: "size", header: "Size" },
                  { id: "spec", header: "Spec", accessorFn: (x) => poms.find((p) => p.code === x.pomCode)?.values[x.size] ?? "", meta: { numeric: true } },
                  { id: "measured", header: "Measured", accessorFn: (x) => x.measured, meta: { numeric: true } },
                  {
                    id: "ok",
                    header: "Within tolerance",
                    accessorFn: (x) => {
                      const p = poms.find((pp) => pp.code === x.pomCode);
                      return p && measurementOk(p, x.size, x.measured) ? "Yes" : "No";
                    },
                    cell: ({ getValue }) => <StatusPill tone={getValue<string>() === "Yes" ? "green" : "red"}>{getValue<string>()}</StatusPill>,
                  },
                ]}
              />
            </>
          ) : null}

          <Attachments items={insp.evidence} canEdit={false} by="" onChange={() => undefined} />

          {recorded ? (
            <Card>
              <CardContent className="pt-6">
                <h2 className="mb-2 font-display text-base font-semibold">Suggested result</h2>
                <p className="flex items-center gap-2 text-sm">
                  <StatusPill tone={suggested === "failed" ? "red" : "green"}>{suggested === "failed" ? "Fail" : "Pass"}</StatusPill>
                  <span data-numeric className="font-mono">
                    critical {counts.critical} · major {counts.major} · minor {counts.minor}
                  </span>
                  {plan ? <span className="text-muted-foreground">(accept up to {plan.accept})</span> : null}
                </p>
              </CardContent>
            </Card>
          ) : null}

          {insp.status === "failed" ? (
            <Card>
              <CardContent className="flex flex-col gap-3 pt-6">
                <h2 className="font-display text-base font-semibold">What happens next</h2>
                <p className="text-sm">{insp.outcome ? OUTCOME_LABELS[insp.outcome] : "No outcome was recorded."}.</p>
                {can("inspection.manage") ? (
                  <Button asChild variant="outline" className="self-start">
                    <Link
                      href={newActionHref({
                        supplier: po.data?.supplierId,
                        problem: `${insp.number} failed. ${insp.defects.map((d) => d.description).join("; ")}`.trim(),
                        type: "inspection",
                        source: insp.id,
                      })}
                    >
                      Open corrective action
                    </Link>
                  </Button>
                ) : null}
                {next ? (
                  <p className="text-sm">
                    Inspected again as{" "}
                    <Link href={recordHref("inspections", next.id)} className={link}>
                      {next.number}
                    </Link>{" "}
                    (round {next.round}, {STATUS_LABELS[next.status].toLowerCase()}).
                  </p>
                ) : null}
                {awaiting ? (
                  can("inspection.reinspect") ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="flex flex-col gap-1 text-[13px] font-semibold">
                        Re-inspect on
                        <Input type="date" value={again} onChange={(e) => setAgain(e.target.value)} className="w-44" />
                      </label>
                      <Button onClick={() => void planAgain()} loading={create.isPending}>
                        Plan re-inspection
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Only quality control can plan a re-inspection.</p>
                  )
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {opened.length > 0 ? (
            <Card>
              <CardContent className="pt-6">
                <h2 className="mb-2 font-display text-base font-semibold">Corrective actions</h2>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {opened.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
                      <Link href={recordHref("actions", a.id)} className={link}>
                        {a.number}
                      </Link>
                      <StatusPill tone={ACTION_STATUS_TONES[a.status]}>{ACTION_STATUS_LABELS[a.status]}</StatusPill>
                      <span className="text-muted-foreground">Due {formatDate(a.dueOn)}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          <HistoryTimeline className="max-w-3xl" title="History" entries={timelineEntries(insp.history)} />
        </div>

        <DetailPanel
          title="Details"
          items={[
            { label: "Kind", value: KIND_LABELS[insp.kind] },
            { label: "Place", value: m.location(insp.locationId)?.name ?? insp.locationId },
            { label: insp.productionOrderId ? "Production order" : "Purchase order", value: forLink },
            { label: "Planned for", value: formatDate(insp.plannedOn) },
            { label: "Round", value: String(insp.round) },
            ...(previous ? [{ label: "Follows", value: <Link href={recordHref("inspections", previous.id)} className={link}>{previous.number}</Link> }] : []),
            ...(next ? [{ label: "Followed by", value: <Link href={recordHref("inspections", next.id)} className={link}>{next.number}</Link> }] : []),
          ]}
        />
      </div>
    </>
  );
}
