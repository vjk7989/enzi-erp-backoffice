"use client";

import { gradePom, updateDraft, validateContent, type TechPack, type TechPackContent } from "@enzi/domain/production/tech-pack";
import type { Style } from "@enzi/domain/product/style";
import { bomTreeProblem } from "@enzi/domain/production/bom";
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
  Textarea,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import { useActor } from "../../buying/requisitions/ctx";
import { ViewOnly } from "../../buying/requisitions/shared";
import { stylesHooks } from "../../stock/styles/data";
import { ALL_COLOURS, BomRows, bomRowUom, type BomRow } from "./bom-rows";
import { techPackHooks, versionLabel } from "./data";

type PomRow = { code: string; name: string; tolerance: string; values: Record<string, string>; baseSize: string; baseValue: string; increment: string };

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function FormBody({ pack, style }: { pack: TechPack; style: Style | null | undefined }) {
  const { materials } = useMasters();
  const router = useRouter();
  const { ctx } = useActor();
  const update = techPackHooks.useUpdate();
  const sizes = style?.sizes ?? [];
  const [notes, setNotes] = useState(pack.constructionNotes);
  const [changeNote, setChangeNote] = useState(pack.changeNote);
  const [cmt, setCmt] = useState(String(pack.cmtRate));
  const [currency, setCurrency] = useState(pack.currency);
  const [target, setTarget] = useState(pack.targetCost === undefined ? "" : String(pack.targetCost));
  const [poms, setPoms] = useState<PomRow[]>(
    pack.poms.map((p) => ({
      code: p.code,
      name: p.name,
      tolerance: String(p.tolerance),
      values: Object.fromEntries(Object.entries(p.values).map(([k, v]) => [k, String(v)])),
      baseSize: sizes.includes("M") ? "M" : (sizes[0] ?? ""),
      baseValue: "",
      increment: "",
    })),
  );
  const [bom, setBom] = useState<BomRow[]>(
    pack.bom.map((b) => ({ materialId: b.materialId, qty: String(b.qtyPerGarment), uom: b.uom, colourCode: b.colourCode ?? ALL_COLOURS, shrinkage: b.shrinkagePct ? String(b.shrinkagePct) : "" })),
  );
  const [error, setError] = useState<string | null>(null);

  const setPom = (i: number, patch: Partial<PomRow>) => setPoms((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const grade = (i: number) => {
    const r = poms[i];
    const base = num(r.baseValue);
    const step = num(r.increment);
    if (!Number.isFinite(base) || !Number.isFinite(step)) return setError("Auto-grade needs a base value and an increment as numbers.");
    setError(null);
    setPom(i, { values: Object.fromEntries(Object.entries(gradePom(r.baseSize, base, step, sizes)).map(([k, v]) => [k, String(v)])) });
  };

  const save = async () => {
    const content: TechPackContent = {
      constructionNotes: notes,
      changeNote,
      cmtRate: num(cmt),
      currency: currency.trim().toUpperCase(),
      targetCost: target.trim() ? num(target) : undefined,
      attachments: pack.attachments,
      poms: poms.map((p) => ({
        code: p.code.trim(),
        name: p.name.trim(),
        tolerance: num(p.tolerance),
        values: Object.fromEntries(sizes.filter((s) => p.values[s]?.trim()).map((s) => [s, num(p.values[s])])),
      })),
      bom: bom.map((b) => ({
        materialId: b.materialId,
        qtyPerGarment: num(b.qty),
        uom: bomRowUom(b, materials),
        ...(b.colourCode !== ALL_COLOURS ? { colourCode: b.colourCode } : {}),
        ...(b.shrinkage.trim() ? { shrinkagePct: /^\d+(\.\d+)?$/.test(b.shrinkage.trim()) ? Number(b.shrinkage) : NaN } : {}),
      })),
    };
    const bad =
      bom.find((b) => !b.materialId) !== undefined
        ? "Choose a material for every line of the materials list."
        : content.poms.some((p) => Object.values(p.values).some((v) => !Number.isFinite(v)))
          ? "Every measurement value must be a number."
          : !/^[A-Z]{3}$/.test(content.currency)
            ? "The currency is a three-letter code such as INR."
            : target.trim() && !(num(target) >= 0)
              ? "The target cost must be 0 or more."
              : (validateContent(content) ?? bomTreeProblem(content.bom, materials, { startLevel: 1 }));
    if (bad) return void setError(bad);
    const r = updateDraft(pack, content, ctx());
    if (!r.ok) return void setError(r.error);
    setError(null);
    await update.mutateAsync({ id: pack.id, patch: r.patch });
    toast(`${pack.number} is saved.`);
    router.push(recordHref("tech-packs", pack.id));
  };

  return (
    <>
      <PageHeader
        eyebrow="Making"
        title={`Edit ${style?.name ?? "tech pack"} ${versionLabel(pack)}`}
        subtitle="Only a draft can be edited. Save it, then send it for approval from its page."
        back={{ label: "Tech pack", href: recordHref("tech-packs", pack.id) }}
      />
      <div className="mt-6 flex max-w-4xl flex-col gap-4">
        <Card>
          <CardContent className="flex flex-col gap-5 pt-6">
            <Field label="Construction notes" htmlFor="tp-notes">
              <Textarea id="tp-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <Field label="What changed in this version" htmlFor="tp-change">
              <Input id="tp-change" value={changeNote} onChange={(e) => setChangeNote(e.target.value)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Cut-make-trim rate" htmlFor="tp-cmt">
                <Input id="tp-cmt" inputMode="decimal" value={cmt} onChange={(e) => setCmt(e.target.value)} />
              </Field>
              <Field label="Currency" htmlFor="tp-currency">
                <Input id="tp-currency" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />
              </Field>
              <Field label="Target cost (optional)" htmlFor="tp-target">
                <Input id="tp-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-4 pt-6">
            <h2 className="font-display text-base font-semibold">Measurements (cm)</h2>
            {poms.map((p, i) => (
              <fieldset key={i} className="flex flex-col gap-3 rounded-md border p-3">
                <legend className="px-1 text-xs text-muted-foreground">Measurement {i + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-[8rem_1fr_8rem_auto]">
                  <Field label="Code" htmlFor={`pom-code-${i}`}>
                    <Input id={`pom-code-${i}`} value={p.code} onChange={(e) => setPom(i, { code: e.target.value })} />
                  </Field>
                  <Field label="Name" htmlFor={`pom-name-${i}`}>
                    <Input id={`pom-name-${i}`} value={p.name} onChange={(e) => setPom(i, { name: e.target.value })} />
                  </Field>
                  <Field label="Tolerance ±" htmlFor={`pom-tol-${i}`}>
                    <Input id={`pom-tol-${i}`} inputMode="decimal" value={p.tolerance} onChange={(e) => setPom(i, { tolerance: e.target.value })} />
                  </Field>
                  <div className="flex items-end">
                    <Button variant="outline" onClick={() => setPoms((rows) => rows.filter((_, j) => j !== i))}>
                      Remove
                    </Button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                  {sizes.map((s) => (
                    <Field key={s} label={s} htmlFor={`pom-${i}-${s}`}>
                      <Input id={`pom-${i}-${s}`} inputMode="decimal" value={p.values[s] ?? ""} onChange={(e) => setPom(i, { values: { ...p.values, [s]: e.target.value } })} />
                    </Field>
                  ))}
                </div>
                <div className="grid items-end gap-3 sm:grid-cols-[8rem_8rem_8rem_auto]">
                  <Field label="Base size" htmlFor={`pom-base-${i}`}>
                    <Select value={p.baseSize} onValueChange={(v) => setPom(i, { baseSize: v })}>
                      <SelectTrigger id={`pom-base-${i}`}>
                        <SelectValue placeholder="Size" />
                      </SelectTrigger>
                      <SelectContent>
                        {sizes.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Base value" htmlFor={`pom-bv-${i}`}>
                    <Input id={`pom-bv-${i}`} inputMode="decimal" value={p.baseValue} onChange={(e) => setPom(i, { baseValue: e.target.value })} />
                  </Field>
                  <Field label="Step per size" htmlFor={`pom-inc-${i}`}>
                    <Input id={`pom-inc-${i}`} inputMode="decimal" value={p.increment} onChange={(e) => setPom(i, { increment: e.target.value })} />
                  </Field>
                  <Button variant="outline" onClick={() => grade(i)}>
                    Auto-grade
                  </Button>
                </div>
              </fieldset>
            ))}
            <div>
              <Button
                variant="outline"
                onClick={() => setPoms((rows) => [...rows, { code: "", name: "", tolerance: "1", values: {}, baseSize: sizes.includes("M") ? "M" : (sizes[0] ?? ""), baseValue: "", increment: "" }])}
              >
                Add a measurement
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-4 pt-6">
            <h2 className="font-display text-base font-semibold">Materials per garment</h2>
            <BomRows rows={bom} onChange={setBom} materials={materials} colours={style?.colours ?? []} />
          </CardContent>
        </Card>

        {error && <FieldError>{error}</FieldError>}
        <div className="flex gap-2">
          <Button loading={update.isPending} onClick={() => void save()}>
            Save the draft
          </Button>
          <Button asChild variant="outline">
            <Link href={recordHref("tech-packs", pack.id)}>Cancel</Link>
          </Button>
        </div>
      </div>
    </>
  );
}

/** Draft tech packs can be edited by the designer and the founder; anything else is shown read-only. */
export function TechPackForm({ id }: { id: string }) {
  const { can } = useSession();
  const q = techPackHooks.useOne(id);
  const style = stylesHooks.useOne(q.data?.styleId);
  if (q.isPending || (q.data && style.isPending)) return <Skeleton className="h-40 w-full" />;
  if (!q.data) {
    return <EmptyState title="We could not find that tech pack." description="It may have been removed when the demo data was reset." />;
  }
  const back = { backHref: recordHref("tech-packs", q.data.id), backLabel: "Tech pack" };
  if (!can("techpack.edit")) return <ViewOnly {...back} />;
  if (q.data.status !== "draft") return <ViewOnly {...back} description="Only a draft can be edited. Start a new version to change an approved pack." />;
  return <FormBody pack={q.data} style={style.data} />;
}
