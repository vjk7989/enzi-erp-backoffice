"use client";

import {
  DEFECT_CLASSES,
  INSPECTION_OUTCOMES,
  aqlPlan,
  defectCounts,
  missingForRecord,
  recordResult,
  suggestResult,
  type Defect,
  type Inspection,
} from "@enzi/domain/production/inspection";
import type { Attachment } from "@enzi/domain/procurement/attachment";
import { measurementOk } from "@enzi/domain/production/tech-pack";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Field,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  StatusPill,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { Attachments, fileToAttachment } from "../../buying/attachments";
import { useActor } from "../../buying/requisitions/ctx";
import { ViewOnly } from "../../buying/requisitions/shared";
import { ALL, defectTypeHooks } from "../defects/data";
import { productionOrderHooks } from "../production-orders/data";
import { serial, techPackHooks } from "../tech-packs/data";
import { CLASS_LABELS, KIND_LABELS, OUTCOME_LABELS, inspectionHooks, inspectionRepo } from "./data";

/** `classChanged`: the user picked the class, so picking another type no longer refills it (E32.3 AC 2). */
type Row = { typeId: string; class: Defect["class"]; classChanged?: boolean; description: string; qty: string; photo?: Attachment };

export function InspectionRecordForm({ id }: { id: string }) {
  const { can } = useSession();
  const router = useRouter();
  const { user, ctx } = useActor();
  const q = inspectionHooks.useOne(id);
  const order = productionOrderHooks.useOne(q.data?.productionOrderId);
  const pack = techPackHooks.useOne(order.data?.techPackId);
  const update = inspectionHooks.useUpdate();
  const types = defectTypeHooks.useList(ALL).data?.items ?? [];
  const busy = useRef(false);

  const [rows, setRows] = useState<Row[]>([]);
  const [grid, setGrid] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Attachment[]>([]);
  const [outcome, setOutcome] = useState<Inspection["outcome"]>();
  const [error, setError] = useState<string | null>(null);

  const insp = q.data;
  const waitingForPack = !!insp?.productionOrderId && (order.isPending || (!!order.data && pack.isPending));
  if (q.isPending || waitingForPack) return <Skeleton className="h-40 w-full" />;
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
  const back = { label: "Inspection", href: recordHref("inspections", insp.id) };
  if (!can("inspection.record")) {
    return <ViewOnly backHref={back.href} backLabel={back.label} description="Only quality control or the founder can record a result." />;
  }
  if (insp.round >= 2 && !can("inspection.reinspect")) {
    return <ViewOnly backHref={back.href} backLabel={back.label} description="Only quality control can record a re-inspection." />;
  }
  if (insp.status !== "planned") {
    return <ViewOnly backHref={back.href} backLabel={back.label} description="This inspection already has its result." />;
  }

  const poms = pack.data?.poms ?? [];
  const sizes = Object.keys(poms[0]?.values ?? {});
  const plan = aqlPlan(insp.lotSize);

  const defects: Defect[] = rows.map((r) => ({ typeId: r.typeId || undefined, class: r.class, description: r.description, qty: Number(r.qty), photo: r.photo }));
  const measurements = poms.flatMap((p) =>
    sizes.flatMap((s) => {
      const v = (grid[`${p.code}|${s}`] ?? "").trim();
      return v === "" ? [] : [{ pomCode: p.code, size: s, measured: Number(v) }];
    }),
  );
  const suggested = suggestResult(insp, { defects, measurements }, poms);
  const failed = suggested === "failed";
  const theOutcome = failed ? outcome : undefined;
  const missing = missingForRecord(insp, { defects, measurements, evidence, outcome: theOutcome }, poms);
  const counts = defectCounts(defects, measurements, poms);

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, ...patch } : r)));

  // a new type brings its usual class, unless the user chose one
  const pickType = (i: number, typeId: string) => {
    const type = types.find((t) => t.id === typeId);
    setRows((rs) => rs.map((r, n) => (n === i ? { ...r, typeId, class: r.classChanged || !type ? r.class : type.class } : r)));
  };

  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const done = await serial(async () => {
        const fresh = await inspectionRepo.get(insp.id);
        if (!fresh) return { ok: false as const, error: "This inspection is no longer there." };
        const r = recordResult(fresh, { defects, measurements, evidence, outcome: theOutcome }, poms, ctx());
        if (!r.ok) return r;
        await update.mutateAsync({ id: insp.id, patch: r.patch });
        return { ok: true as const, status: r.patch.status };
      });
      if (!done.ok) return void setError(done.error);
      setError(null);
      toast(`${insp.number} is recorded as ${done.status}.`);
      router.push(back.href);
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Making"
        title={`Record ${insp.number}`}
        subtitle={`${KIND_LABELS[insp.kind]} inspection, round ${insp.round}, lot of ${insp.lotSize} pieces.`}
        back={back}
      />
      <div className="mt-6 flex max-w-4xl flex-col gap-4">
        <Card>
          <CardContent className="pt-6">
            <h2 className="mb-2 font-display text-base font-semibold">Sampling plan</h2>
            {plan ? (
              <dl aria-live="polite" className="grid gap-3 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-muted-foreground">Code letter</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan.codeLetter}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Check this many pieces</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan.sampleSize}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Accept up to (Ac)</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan.accept}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Reject at (Re)</dt>
                  <dd data-numeric className="font-mono font-semibold">{plan.reject}</dd>
                </div>
              </dl>
            ) : (
              <FieldError>The lot size must be a whole number above 0.</FieldError>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <h2 className="font-display text-base font-semibold">Defects found</h2>
            {rows.length === 0 ? <p className="text-sm text-muted-foreground">No defects entered.</p> : null}
            {rows.map((r, i) => (
              <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_6rem_auto]">
                <Field label={`Type of defect ${i + 1}`} htmlFor={`ins-type-${i}`}>
                  <Select value={r.typeId} onValueChange={(v) => pickType(i, v)}>
                    <SelectTrigger id={`ins-type-${i}`} aria-label={`Type of defect ${i + 1}`}>
                      <SelectValue placeholder="Pick a type" />
                    </SelectTrigger>
                    <SelectContent>
                      {types
                        .filter((t) => t.active)
                        .map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={`Class of defect ${i + 1}`} htmlFor={`ins-class-${i}`}>
                  <Select value={r.class} onValueChange={(v) => setRow(i, { class: v as Defect["class"], classChanged: true })}>
                    <SelectTrigger id={`ins-class-${i}`} aria-label={`Class of defect ${i + 1}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DEFECT_CLASSES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {CLASS_LABELS[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={`Pieces (defect ${i + 1})`} htmlFor={`ins-qty-${i}`}>
                  <Input id={`ins-qty-${i}`} inputMode="numeric" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} />
                </Field>
                <Button variant="ghost" size="sm" aria-label={`Remove defect ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, n) => n !== i))}>
                  Remove
                </Button>
                <div className="sm:col-span-4">
                  <Field label={`What is wrong (defect ${i + 1}), optional`} htmlFor={`ins-desc-${i}`}>
                    <Input id={`ins-desc-${i}`} value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} />
                  </Field>
                </div>
                <div className="flex flex-col gap-1 sm:col-span-4">
                  <label htmlFor={`ins-photo-${i}`} className="text-[13px] font-semibold">
                    Photo for defect {i + 1} {r.class === "minor" ? "(optional)" : "(needed)"}
                  </label>
                  <input
                    id={`ins-photo-${i}`}
                    type="file"
                    accept="image/*"
                    className="text-sm"
                    onChange={(e) => {
                      const file = e.currentTarget.files?.[0];
                      if (file) void fileToAttachment(file, user.name).then(({ entry }) => setRow(i, { photo: entry }));
                    }}
                  />
                  {r.photo ? <span className="text-xs text-muted-foreground">Attached: {r.photo.name}</span> : null}
                </div>
              </div>
            ))}
            <div>
              <Button variant="outline" onClick={() => setRows((rs) => [...rs, { typeId: "", class: "minor", description: "", qty: "1" }])}>
                Add a defect
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            <h2 className="font-display text-base font-semibold">Measurements (cm)</h2>
            {poms.length === 0 ? (
              <p className="text-sm text-muted-foreground">There is no tech pack to measure against for this inspection.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">Measured value for each point and size</caption>
                  <thead>
                    <tr className="text-left text-muted-foreground">
                      <th scope="col" className="pr-3 pb-2 font-normal">Point</th>
                      {sizes.map((s) => (
                        <th key={s} scope="col" className="pb-2 pr-2 font-normal">{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {poms.map((p) => (
                      <tr key={p.code}>
                        <th scope="row" className="py-1 pr-3 text-left font-normal">
                          <span className="font-mono font-semibold">{p.code}</span> {p.name}
                          <span className="block text-xs text-muted-foreground">± {p.tolerance} cm</span>
                        </th>
                        {sizes.map((s) => {
                          const v = (grid[`${p.code}|${s}`] ?? "").trim();
                          const out = v !== "" && !measurementOk(p, s, Number(v));
                          return (
                            <td key={s} className="py-1 pr-2 align-top">
                              <Input
                                aria-label={`${p.code} ${s}`}
                                aria-invalid={out || undefined}
                                inputMode="decimal"
                                className="w-20"
                                placeholder={String(p.values[s] ?? "")}
                                value={grid[`${p.code}|${s}`] ?? ""}
                                onChange={(e) => setGrid((g) => ({ ...g, [`${p.code}|${s}`]: e.target.value }))}
                              />
                              {out ? <span className="text-xs font-semibold text-destructive">Out of tolerance</span> : null}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Attachments items={evidence} canEdit by={user.name} onChange={setEvidence} />

        <Card>
          <CardContent className="flex flex-col gap-3 pt-6" aria-live="polite">
            <h2 className="font-display text-base font-semibold">Suggested result</h2>
            <p className="flex items-center gap-2 text-sm">
              <StatusPill tone={failed ? "red" : "green"}>{failed ? "Fail" : "Pass"}</StatusPill>
              <span data-numeric className="font-mono">
                critical {counts.critical} · major {counts.major} · minor {counts.minor}
              </span>
              {plan ? <span className="text-muted-foreground">(accept up to {plan.accept} major or minor, no critical)</span> : null}
            </p>
            {failed ? (
              <Field label="What happens to the lot" htmlFor="ins-outcome">
                <Select value={theOutcome ?? ""} onValueChange={(v) => setOutcome(v as Inspection["outcome"])}>
                  <SelectTrigger id="ins-outcome" aria-label="What happens to the lot">
                    <SelectValue placeholder="Rework or send back" />
                  </SelectTrigger>
                  <SelectContent>
                    {INSPECTION_OUTCOMES.map((o) => (
                      <SelectItem key={o} value={o}>
                        {OUTCOME_LABELS[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <div>
              <h3 className="text-sm font-semibold">What is missing</h3>
              {missing.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing. The result can be recorded.</p>
              ) : (
                <ul className="m-0 list-disc pl-5 text-sm">
                  {missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              )}
            </div>
            {error ? <FieldError>{error}</FieldError> : null}
            <div className="flex gap-2">
              <Button onClick={() => void save()} loading={update.isPending}>
                Record result
              </Button>
              <Button variant="outline" asChild>
                <Link href={back.href}>Cancel</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
