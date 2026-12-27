"use client";

import { MATERIAL_KINDS, MaterialSchema, UOMS, type Material } from "@enzi/domain";
import { ITC_ELIGIBILITY, ITC_LABELS, hsnUseProblem, type ItcEligibility } from "@enzi/domain/product/hsn";
import { expenseAccounts } from "@enzi/domain/finance/expense";
import { semiFinishedProblems, type BomLine } from "@enzi/domain/production/bom";
import {
  Button,
  EmptyState,
  Field,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Swatch,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useLogActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { ReadOnlyNotice } from "../read-only";
import { ALL as ALL_STYLES, stylesHooks } from "../../stock/styles/data";
import { ALL_COLOURS, BomRows, bomRowUom, type BomRow } from "../../making/tech-packs/bom-rows";
import { PageHeader } from "@/src/shell/page-header";
import { useChart } from "../../money/chart/data";
import { hsnHint, loadHsnCodes, useHsnCodes } from "../../stock/tax/data";
import { ALL, supplierHooks } from "../suppliers/data";
import { materialHooks, materialRepo } from "./data";

const FormSchema = MaterialSchema.omit({ id: true, createdAt: true, updatedAt: true });
const NONE = "none";

/** Blank becomes undefined; anything else is passed on as a number (NaN fails validation). */
const num = (v: string) => (v.trim() === "" ? undefined : Number(v));
const text = (v: string) => v.trim() || undefined;

export function MaterialForm({ id }: { id?: string }) {
  const { data: existing, isPending } = materialHooks.useOne(id);
  const { can } = useSession();
  if (!can("material.manage")) return <ReadOnlyNotice back={{ label: "Back to materials", href: "/buying/materials" }} />;
  if (id && isPending) return <PageHeader eyebrow="Buying" title="Edit material" />;
  if (id && !existing) {
    return <EmptyState title="We could not find this material." action={<Link href="/buying/materials" className="text-sm font-medium text-primary-text underline">Back to materials</Link>} />;
  }
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: Material }) {
  const router = useRouter();
  const { user } = useSession();
  const create = materialHooks.useCreate();
  const update = materialHooks.useUpdate();
  const { data: suppliers } = supplierHooks.useList(ALL);
  const { data: allMaterials } = materialHooks.useList(ALL);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const log = useLogActivity();
  const { codes } = useHsnCodes();
  const { chart } = useChart();

  const [kind, setKind] = useState<Material["kind"]>(existing?.kind ?? "fabric");
  const [code, setCode] = useState(existing?.code ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [colour, setColour] = useState(existing?.colour ?? "");
  const [uom, setUom] = useState<Material["uom"]>(existing?.uom ?? "m");
  const [mPerKg, setMPerKg] = useState(existing?.mPerKg?.toString() ?? "");
  const [mPerRoll, setMPerRoll] = useState(existing?.mPerRoll?.toString() ?? "");
  const [gsm, setGsm] = useState(existing?.gsm?.toString() ?? "");
  const [composition, setComposition] = useState(existing?.composition ?? "");
  const [hsn, setHsn] = useState(existing?.hsn ?? "");
  const [itc, setItc] = useState<ItcEligibility>(existing?.itc ?? "inputs");
  const [needsSample, setNeedsSample] = useState(existing?.needsSample ? "yes" : "no");
  const [expense, setExpense] = useState(existing?.expenseAccount ?? "");
  const [preferred, setPreferred] = useState(existing?.preferredSupplierId ?? NONE);
  const [bom, setBom] = useState<BomRow[]>(
    (existing?.bom ?? []).map((b) => ({ materialId: b.materialId, qty: String(b.qtyPerGarment), uom: b.uom, colourCode: b.colourCode ?? ALL_COLOURS, shrinkage: b.shrinkagePct ? String(b.shrinkagePct) : "" })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const colours = [...new Map((styles?.items ?? []).flatMap((s) => s.colours).map((c) => [c.code, { code: c.code, name: c.name }])).values()];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const semi = kind === "semi-finished";
    const lines: BomLine[] = bom.map((b) => ({
      materialId: b.materialId,
      qtyPerGarment: num(b.qty) as number,
      uom: bomRowUom(b, allMaterials?.items ?? []),
      ...(b.colourCode !== ALL_COLOURS ? { colourCode: b.colourCode } : {}),
      ...(b.shrinkage.trim() ? { shrinkagePct: /^\d+(\.\d+)?$/.test(b.shrinkage.trim()) ? Number(b.shrinkage) : NaN } : {}),
    }));
    const bomError = !semi
      ? undefined
      : bom.some((b) => !b.materialId)
        ? "Choose a material for every line of the materials list."
        : (() => {
            const candidate = { id: existing?.id ?? "new", kind, name: name.trim(), bom: lines };
            return semiFinishedProblems(candidate, [...(allMaterials?.items ?? []).filter((m) => m.id !== candidate.id), candidate]) ?? undefined;
          })();
    const parsed = FormSchema.safeParse({
      kind,
      code: code.trim(),
      name: name.trim(),
      colour: text(colour),
      uom,
      mPerKg: num(mPerKg),
      mPerRoll: num(mPerRoll),
      gsm: num(gsm),
      composition: text(composition),
      hsn: text(hsn),
      itc,
      needsSample: needsSample === "yes",
      preferredSupplierId: preferred === NONE ? undefined : preferred,
      ...(kind === "service" ? { expenseAccount: expense || undefined } : {}),
      ...(semi ? { bom: lines } : {}),
    });
    if (!parsed.success || bomError || (kind === "service" && !expense)) {
      const next: Record<string, string> = {};
      if (!parsed.success) for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      if (kind === "service" && !expense) next.expenseAccount = "Choose the account this service is charged to.";
      if (bomError) next.bom = bomError;
      setErrors(next);
      return;
    }
    if (parsed.data.hsn) {
      const hsnProblem = hsnUseProblem(parsed.data.hsn, await loadHsnCodes(), "form");
      if (hsnProblem) {
        setErrors({ hsn: hsnProblem });
        return;
      }
    }
    const taken = (await materialRepo.list({ pageSize: 10_000 })).items.some(
      (m) => m.id !== existing?.id && m.code.trim().toLowerCase() === parsed.data.code.toLowerCase(),
    );
    if (taken) {
      setErrors({ code: "Another material already uses this code." });
      return;
    }
    setErrors({});
    if (existing) {
      // A cleared optional field must replace the stored value, so name each one.
      const cleared = { colour: undefined, mPerKg: undefined, mPerRoll: undefined, gsm: undefined, composition: undefined, hsn: undefined, preferredSupplierId: undefined, bom: undefined, expenseAccount: undefined };
      await update.mutateAsync({ id: existing.id, patch: { ...cleared, ...parsed.data } });
      await log({ recordType: "material", recordId: existing.id, by: user.name, text: "Edited the material" });
      toast(`${parsed.data.name} is saved.`);
    } else {
      const row = await create.mutateAsync(parsed.data);
      await log({ recordType: "material", recordId: row.id, by: user.name, text: `Added ${row.name}` });
      toast(`${row.name} is added to your materials.`);
    }
    router.push("/buying/materials");
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title={existing ? `Edit ${existing.name}` : "New material"}
        subtitle="Units and conversions drive how purchase orders are written and received."
        back={{ label: "Buying · Materials", href: "/buying/materials" }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Material name" htmlFor="m-name" error={errors.name} className="sm:col-span-2">
          <Input id="m-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Code" htmlFor="m-code" error={errors.code}>
          <Input id="m-code" value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label="Kind" htmlFor="m-kind">
          <Select value={kind} onValueChange={(v) => setKind(v as Material["kind"])}>
            <SelectTrigger id="m-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MATERIAL_KINDS.map((k) => (
                <SelectItem key={k} value={k} className="capitalize">
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Colour" htmlFor="m-colour">
          <div className="flex items-center gap-2">
            {colour.trim() && <Swatch color={colour.trim().toLowerCase()} size={28} />}
            <Input id="m-colour" value={colour} onChange={(e) => setColour(e.target.value)} />
          </div>
        </Field>
        <Field label="Unit we keep it in" htmlFor="m-uom" hint="Stock and cost count in this unit. Orders can use another one.">
          <Select value={uom} onValueChange={(v) => setUom(v as Material["uom"])}>
            <SelectTrigger id="m-uom">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {UOMS.map((u) => (
                <SelectItem key={u} value={u}>
                  {u}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Metres in one kilo" htmlFor="m-mkg" hint="Leave blank if it does not apply." error={errors.mPerKg}>
          <Input id="m-mkg" inputMode="decimal" value={mPerKg} onChange={(e) => setMPerKg(e.target.value)} />
        </Field>
        <Field label="Metres in one roll" htmlFor="m-mroll" error={errors.mPerRoll}>
          <Input id="m-mroll" inputMode="decimal" value={mPerRoll} onChange={(e) => setMPerRoll(e.target.value)} />
        </Field>
        <Field label="Weight in GSM" htmlFor="m-gsm" error={errors.gsm}>
          <Input id="m-gsm" inputMode="decimal" value={gsm} onChange={(e) => setGsm(e.target.value)} />
        </Field>
        <Field label="HSN code" htmlFor="m-hsn" error={errors.hsn} hint={hsnHint(hsn, codes)}>
          <Input id="m-hsn" value={hsn} onChange={(e) => setHsn(e.target.value)} />
        </Field>
        <Field label="ITC eligibility" htmlFor="m-itc">
          <Select value={itc} onValueChange={(v) => setItc(v as ItcEligibility)}>
            <SelectTrigger id="m-itc">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ITC_ELIGIBILITY.map((v) => (
                <SelectItem key={v} value={v}>
                  {ITC_LABELS[v]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Composition" htmlFor="m-comp" className="sm:col-span-2">
          <Input id="m-comp" value={composition} onChange={(e) => setComposition(e.target.value)} />
        </Field>
        <Field label="Needs an approved sample before we order" htmlFor="m-sample">
          <Select value={needsSample} onValueChange={setNeedsSample}>
            <SelectTrigger id="m-sample">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="no">No</SelectItem>
              <SelectItem value="yes">Yes</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Preferred supplier" htmlFor="m-supplier">
          <Select value={preferred} onValueChange={setPreferred}>
            <SelectTrigger id="m-supplier">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No preference</SelectItem>
              {(suppliers?.items ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {kind === "service" && (
          <Field label="Expense account" htmlFor="m-expense" error={errors.expenseAccount}>
            <Select value={expense} onValueChange={setExpense}>
              <SelectTrigger id="m-expense">
                <SelectValue placeholder="Choose an account" />
              </SelectTrigger>
              <SelectContent>
                {expenseAccounts(chart).map((a) => (
                  <SelectItem key={a.code} value={a.code}>
                    {a.code} · {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>
      {kind === "semi-finished" && (
        <fieldset className="flex flex-col gap-3" aria-describedby={errors.bom ? "sf-error" : undefined}>
          <legend className="mb-2 text-sm font-medium">Made from</legend>
          <BomRows rows={bom} onChange={setBom} materials={allMaterials?.items ?? []} colours={colours} idPrefix="sf" />
          {errors.bom && <FieldError id="sf-error">{errors.bom}</FieldError>}
        </fieldset>
      )}
      <div className="flex gap-2">
        <Button type="submit">Save material</Button>
        <Button variant="outline" asChild>
          <Link href="/buying/materials">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
