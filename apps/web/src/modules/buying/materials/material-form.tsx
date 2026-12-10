"use client";

import { MATERIAL_KINDS, MaterialSchema, UOMS, type Material } from "@enzi/domain";
import {
  Button,
  EmptyState,
  Field,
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
import { PageHeader } from "@/src/shell/page-header";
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
  const log = useLogActivity();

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
  const [needsSample, setNeedsSample] = useState(existing?.needsSample ? "yes" : "no");
  const [preferred, setPreferred] = useState(existing?.preferredSupplierId ?? NONE);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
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
      needsSample: needsSample === "yes",
      preferredSupplierId: preferred === NONE ? undefined : preferred,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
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
      const cleared = { colour: undefined, mPerKg: undefined, mPerRoll: undefined, gsm: undefined, composition: undefined, hsn: undefined, preferredSupplierId: undefined };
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
        <Field label="Unit we order in" htmlFor="m-uom">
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
        <Field label="HSN code" htmlFor="m-hsn">
          <Input id="m-hsn" value={hsn} onChange={(e) => setHsn(e.target.value)} />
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
      </div>
      <div className="flex gap-2">
        <Button type="submit">Save material</Button>
        <Button variant="outline" asChild>
          <Link href="/buying/materials">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
