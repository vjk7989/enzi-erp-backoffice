"use client";

import { ValidationError } from "@enzi/domain";
import { STANDARD_ATTRIBUTES, checkValues, fieldsFor } from "@enzi/domain/product/attributes";
import { bundlesAboveMrp } from "@enzi/domain/product/bundle";
import { hsnUseProblem } from "@enzi/domain/product/hsn";
import { ITC_LABELS, departmentDefaults, isPickable, levelPath } from "@enzi/domain/product/hierarchy";
import {
  STYLE_SIZES,
  STYLE_STATUSES,
  StyleFieldsSchema,
  type Style,
  type StyleColour,
  type StyleSize,
} from "@enzi/domain/product/style";
import {
  Button,
  EmptyState,
  FactCell,
  FactRow,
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
import { PageHeader } from "@/src/shell/page-header";
import { bundleRepo } from "../bundles/data";
import { ReadOnlyNotice } from "../../buying/read-only";
import { useProductTree } from "../product-setup/data";
import { hsnHint, loadHsnCodes, useHsnCodes } from "../tax/data";
import { canManageStyles } from "./access";
import { AttributeInput, groupFields } from "./attribute-inputs";
import { ALL, styleRepo, stylesHooks } from "./data";

const FormSchema = StyleFieldsSchema.omit({ id: true, createdAt: true, updatedAt: true });
const SWATCHES = ["ember", "bone", "charcoal", "sage", "navy", "stone"];
const BACK = { label: "Back to styles", href: "/stock/styles" };

const typeLookup = (key: string, founder: { key: string; type: string }[]) =>
  [...STANDARD_ATTRIBUTES, ...founder].find((a) => a.key === key)?.type;
const num = (v: string) => (v.trim() === "" ? undefined : Number(v));
const sentence = (v: string) => v[0].toUpperCase() + v.slice(1);

export function StyleForm({ id, copyId }: { id?: string; copyId?: string }) {
  const { data: existing, isPending } = stylesHooks.useOne(id);
  const copied = stylesHooks.useOne(copyId);
  const tree = useProductTree();
  const { user } = useSession();
  if (!canManageStyles(user)) return <ReadOnlyNotice back={BACK} description="Sourcing and the founder keep the styles list." />;
  if ((id && isPending) || tree.isPending) return <PageHeader eyebrow="Stock" title="Edit style" />;
  if (copyId && copied.isPending) return <PageHeader eyebrow="Stock" title="New style" />;
  if ((id && !existing) || (copyId && !copied.data)) {
    return <EmptyState title="We could not find this style." action={<Link href={BACK.href} className="text-sm font-medium text-primary-text underline">{BACK.label}</Link>} />;
  }
  return <FormBody existing={existing ?? undefined} source={copied.data ?? undefined} tree={tree} />;
}

/** `source` is the style being copied: it only fills the fields, and saving creates a new style. */
function FormBody({ existing, source, tree }: { existing?: Style; source?: Style; tree: ReturnType<typeof useProductTree> }) {
  const router = useRouter();
  const { user } = useSession();
  const create = stylesHooks.useCreate();
  const update = stylesHooks.useUpdate();
  const log = useLogActivity();
  const { codes } = useHsnCodes();

  const from = existing ?? source;

  const [code, setCode] = useState(existing?.code ?? "");
  const [name, setName] = useState(source ? `Copy of ${source.name}` : (existing?.name ?? ""));
  // A copy does not carry over a retired department; it has to be picked again.
  const [departmentId, setDepartmentId] = useState(
    existing?.departmentId ?? (source?.departmentId && isPickable({ kind: "department", id: source.departmentId }, tree) ? source.departmentId : ""),
  );
  const [attrs, setAttrs] = useState<Record<string, string | number>>(from?.attributes ?? {});
  const [moreOpen, setMoreOpen] = useState(false);
  const [season, setSeason] = useState(from?.season ?? "SS27");
  const [mrp, setMrp] = useState(from?.mrp.toString() ?? "");
  const [memberPrice, setMemberPrice] = useState(from?.memberPrice?.toString() ?? "");
  const [launchOn, setLaunchOn] = useState(existing?.launchOn ?? "");
  const [cost, setCost] = useState(from?.cost.toString() ?? "");
  const [hsn, setHsn] = useState(from?.hsn ?? "");
  const [status, setStatus] = useState<Style["status"]>(existing?.status ?? "active");
  const [colours, setColours] = useState<StyleColour[]>(from?.colours ?? [{ code: "", name: "", swatch: SWATCHES[0] }]);
  const [sizes, setSizes] = useState<StyleSize[]>(from?.sizes ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const setColour = (i: number, patch: Partial<StyleColour>) => setColours(colours.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const path = departmentId ? levelPath(departmentId, tree) : null;
  const defaults = path ? departmentDefaults(path.department, path.section) : null;
  const fields = path
    ? fieldsFor(
        { divisionId: path.division.id, sectionId: path.section.id, departmentId: path.department.id, requiredKeys: path.department.requiredKeys },
        tree.fields,
        "style",
      )
    : [];
  const required = fields.filter((f) => f.required);
  const others = groupFields(fields.filter((f) => !f.required));
  const attrText = (key: string) => (attrs[key] === undefined ? "" : String(attrs[key]));
  const pathText = (p: NonNullable<typeof path>) => `${p.division.name} · ${p.section.name} · ${p.department.name}`;
  const departmentOptions = tree.departments
    .filter((d) => isPickable({ kind: "department", id: d.id }, tree) || d.id === existing?.departmentId)
    .map((d) => ({ id: d.id, path: levelPath(d.id, tree)! }))
    .filter((o) => o.path)
    .map((o) => ({ id: o.id, text: pathText(o.path) + (isPickable({ kind: "department", id: o.id }, tree) ? "" : " (retired)") }))
    .sort((a, b) => a.text.localeCompare(b.text));
  const chooseDepartment = (next: string) => {
    setDepartmentId(next);
    const p = levelPath(next, tree);
    if (!p) return;
    const d = departmentDefaults(p.department, p.section);
    setHsn(d.hsn);
    if (!from) setSizes(d.sizes);
  };
  const toggleSize = (s: StyleSize) => setSizes(sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const attrErrors = checkValues(fields, attrs);
    const parsed = FormSchema.safeParse({
      code: code.trim().toLowerCase(),
      name: name.trim(),
      departmentId: departmentId || undefined,
      category: defaults?.category ?? existing?.category,
      gender: defaults?.gender ?? existing?.gender,
      attributes: Object.fromEntries(
        Object.entries(attrs)
          .filter(([, v]) => String(v).trim() !== "")
          .map(([k, v]) => [k, typeof v === "string" && typeLookup(k, tree.fields) === "number" ? Number(v.trim()) : v]),
      ),
      season: season.trim(),
      colours: colours.map((c) => ({ ...c, code: c.code.trim().toLowerCase(), name: c.name.trim() })),
      sizes,
      mrp: num(mrp),
      cost: num(cost),
      hsn: hsn.trim(),
      status,
      memberPrice: num(memberPrice),
      launchOn: launchOn || undefined,
      // The form has no fields for the stage lists, so a copy takes them from its source.
      ...(source && { stages: source.stages, altStages: source.altStages }),
    });
    if (!parsed.success || !defaults || Object.keys(attrErrors).length > 0) {
      const next: Record<string, string> = { ...attrErrors };
      if (!parsed.success) for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      delete next.category;
      delete next.gender;
      delete next.departmentId;
      if (!defaults) next.department = "Pick a department.";
      if (others.some((g) => g.fields.some((f) => attrErrors[f.key]))) setMoreOpen(true);
      setErrors(next);
      return;
    }
    const hsnProblem = hsnUseProblem(parsed.data.hsn, await loadHsnCodes(), "form");
    if (hsnProblem) {
      setErrors({ hsn: hsnProblem });
      return;
    }
    const styles = (await styleRepo.list(ALL)).items;
    const taken = styles.some((s) => s.id !== existing?.id && s.code === parsed.data.code);
    if (taken) {
      setErrors({ code: "Another style already uses this code." });
      return;
    }
    if (parsed.data.memberPrice !== undefined && parsed.data.memberPrice >= parsed.data.mrp) {
      setErrors({ memberPrice: "The member price must stay below the MRP." });
      return;
    }
    const before = styles.find((s) => s.id === existing?.id);
    if (before && parsed.data.mrp < before.mrp) {
      const above = bundlesAboveMrp(new Map([[before.id, parsed.data.mrp]]), styles, (await bundleRepo.list(ALL)).items);
      if (above.length > 0) {
        setErrors({ mrp: above.map((a) => a.text).join(" ") });
        return;
      }
    }
    setErrors({});
    try {
      if (existing) {
        await update.mutateAsync({ id: existing.id, patch: parsed.data });
        await log({ recordType: "style", recordId: existing.id, by: user.name, text: "Edited the style" });
        toast(`${parsed.data.name} is saved.`);
      } else {
        const row = await create.mutateAsync(parsed.data);
        await log({ recordType: "style", recordId: row.id, by: user.name, text: source ? `Added ${row.name}, copied from ${source.name}` : `Added ${row.name}` });
        toast(`${row.name} is added to your styles.`);
      }
    } catch (err) {
      if (!(err instanceof ValidationError)) throw err;
      setErrors({ memberPrice: Object.values(err.fieldErrors).flat().join(" ") || err.message });
      return;
    }
    router.push("/stock/styles");
  };

  const pick = <T extends string>(label: string, htmlFor: string, value: T, options: readonly T[], set: (v: T) => void) => (
    <Field label={label} htmlFor={htmlFor}>
      <Select value={value} onValueChange={(v) => set(v as T)}>
        <SelectTrigger id={htmlFor}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {sentence(o)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="flex max-w-2xl flex-col gap-6">
      <PageHeader
        eyebrow="Stock"
        title={existing ? `Edit ${existing.name}` : "New style"}
        subtitle="Each colour in each size becomes one SKU, with a code made from the style, colour and size."
        back={{ label: "Stock · Styles and sizes", href: "/stock/styles" }}
      />
      <div className="flex flex-col gap-3">
        <Field label="Department" htmlFor="s-department" error={errors.department}>
          <Select value={departmentId} onValueChange={chooseDepartment}>
            <SelectTrigger id="s-department">
              <SelectValue placeholder="Pick a department" />
            </SelectTrigger>
            <SelectContent>
              {departmentOptions.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.text}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {defaults && (
          <FactRow>
            <FactCell label="Category" value={sentence(defaults.category)} />
            <FactCell label="For" value={sentence(defaults.gender)} />
            <FactCell label="Unit" value={defaults.unit} />
            <FactCell label="ITC eligibility" value={ITC_LABELS[defaults.itc]} />
          </FactRow>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Style name" htmlFor="s-name" error={errors.name} className="sm:col-span-2">
          <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Code" htmlFor="s-code" hint="Lower-case letters and digits; single hyphens between words." error={errors.code}>
          <Input id="s-code" value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label="Season" htmlFor="s-season" error={errors.season}>
          <Input id="s-season" value={season} onChange={(e) => setSeason(e.target.value)} />
        </Field>
        <Field label="MRP in rupees" htmlFor="s-mrp" error={errors.mrp}>
          <Input id="s-mrp" inputMode="decimal" value={mrp} onChange={(e) => setMrp(e.target.value)} />
        </Field>
        <Field label="Member price (same in every store and online)" htmlFor="s-member-price" hint="Optional; must stay below the MRP.">
          <Input id="s-member-price" inputMode="decimal" value={memberPrice} onChange={(e) => setMemberPrice(e.target.value)} />
        </Field>
        <Field label="Cost in rupees" htmlFor="s-cost" error={errors.cost}>
          <Input id="s-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
        </Field>
        <Field label="HSN code" htmlFor="s-hsn" error={errors.hsn} hint={hsnHint(hsn, codes)}>
          <Input id="s-hsn" value={hsn} onChange={(e) => setHsn(e.target.value)} />
        </Field>
        {pick("Status", "s-status", status, STYLE_STATUSES, setStatus)}
        <Field label="Launch date" htmlFor="s-launch" error={errors.launchOn} hint="Optional. Members can buy two days before.">
          <Input id="s-launch" type="date" value={launchOn} onChange={(e) => setLaunchOn(e.target.value)} />
        </Field>
      </div>
      {errors.memberPrice && (
        <p role="alert" className="text-sm text-destructive">
          {errors.memberPrice}
        </p>
      )}

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Sizes</legend>
        <div className="flex flex-wrap gap-2">
          {STYLE_SIZES.map((s) => (
            <Button key={s} type="button" size="sm" variant={sizes.includes(s) ? "dark" : "outline"} aria-pressed={sizes.includes(s)} onClick={() => toggleSize(s)}>
              {s}
            </Button>
          ))}
        </div>
        {errors.sizes && <p role="alert" className="text-sm text-destructive">{errors.sizes}</p>}
      </fieldset>

      {path && required.length > 0 && (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">Required for {path.department.name}</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {required.map((f) => (
              <AttributeInput key={f.key} field={f} value={attrText(f.key)} error={errors[f.key]} onChange={(v) => setAttrs({ ...attrs, [f.key]: v })} />
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">Colours</legend>
        {colours.map((c, i) => (
          <div key={i} className="flex items-end gap-2">
            <Swatch color={c.swatch} size={28} />
            <Field label="Colour name" htmlFor={`c-name-${i}`}>
              <Input id={`c-name-${i}`} value={c.name} onChange={(e) => setColour(i, { name: e.target.value })} />
            </Field>
            <Field label="Colour code" htmlFor={`c-code-${i}`}>
              <Input id={`c-code-${i}`} value={c.code} onChange={(e) => setColour(i, { code: e.target.value })} />
            </Field>
            <Field label="Swatch" htmlFor={`c-swatch-${i}`}>
              <Select value={c.swatch} onValueChange={(v) => setColour(i, { swatch: v })}>
                <SelectTrigger id={`c-swatch-${i}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SWATCHES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {sentence(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button type="button" variant="ghost" onClick={() => setColours(colours.filter((_, j) => j !== i))}>
              Remove colour {i + 1}
            </Button>
          </div>
        ))}
        {errors.colours && <p role="alert" className="text-sm text-destructive">{errors.colours}</p>}
        <div>
          <Button type="button" variant="outline" onClick={() => setColours([...colours, { code: "", name: "", swatch: SWATCHES[0] }])}>
            Add a colour
          </Button>
        </div>
      </fieldset>

      {others.length > 0 && (
        <details open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)} className="flex flex-col gap-3">
          <summary className="cursor-pointer text-sm font-medium">More details</summary>
          <div className="mt-3 flex flex-col gap-4">
            {others.map((g) => (
              <fieldset key={g.group} className="flex flex-col gap-3">
                <legend className="mb-1 text-sm font-medium text-muted-foreground">{g.group}</legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  {g.fields.map((f) => (
                    <AttributeInput key={f.key} field={f} value={attrText(f.key)} error={errors[f.key]} onChange={(v) => setAttrs({ ...attrs, [f.key]: v })} />
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </details>
      )}

      <div className="flex gap-2">
        <Button type="submit">Save style</Button>
        <Button variant="outline" asChild>
          <Link href="/stock/styles">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
