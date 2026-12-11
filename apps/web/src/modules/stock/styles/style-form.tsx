"use client";

import { ValidationError } from "@enzi/domain";
import {
  STYLE_CATEGORIES,
  STYLE_GENDERS,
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
import { ReadOnlyNotice } from "../../buying/read-only";
import { canManageStyles } from "./access";
import { ALL, styleRepo, stylesHooks } from "./data";

const FormSchema = StyleFieldsSchema.omit({ id: true, createdAt: true, updatedAt: true });
const SWATCHES = ["ember", "bone", "charcoal", "sage", "navy", "stone"];
const BACK = { label: "Back to styles", href: "/stock/styles" };

const num = (v: string) => (v.trim() === "" ? undefined : Number(v));
const sentence = (v: string) => v[0].toUpperCase() + v.slice(1);

export function StyleForm({ id }: { id?: string }) {
  const { data: existing, isPending } = stylesHooks.useOne(id);
  const { user } = useSession();
  if (!canManageStyles(user)) return <ReadOnlyNotice back={BACK} description="Sourcing and the founder keep the styles list." />;
  if (id && isPending) return <PageHeader eyebrow="Stock" title="Edit style" />;
  if (id && !existing) {
    return <EmptyState title="We could not find this style." action={<Link href={BACK.href} className="text-sm font-medium text-primary-text underline">{BACK.label}</Link>} />;
  }
  return <FormBody existing={existing ?? undefined} />;
}

function FormBody({ existing }: { existing?: Style }) {
  const router = useRouter();
  const { user } = useSession();
  const create = stylesHooks.useCreate();
  const update = stylesHooks.useUpdate();
  const log = useLogActivity();

  const [code, setCode] = useState(existing?.code ?? "");
  const [name, setName] = useState(existing?.name ?? "");
  const [category, setCategory] = useState<Style["category"]>(existing?.category ?? "tops");
  const [gender, setGender] = useState<Style["gender"]>(existing?.gender ?? "unisex");
  const [season, setSeason] = useState(existing?.season ?? "SS27");
  const [mrp, setMrp] = useState(existing?.mrp.toString() ?? "");
  const [memberPrice, setMemberPrice] = useState(existing?.memberPrice?.toString() ?? "");
  const [cost, setCost] = useState(existing?.cost.toString() ?? "");
  const [hsn, setHsn] = useState(existing?.hsn ?? "");
  const [status, setStatus] = useState<Style["status"]>(existing?.status ?? "active");
  const [colours, setColours] = useState<StyleColour[]>(existing?.colours ?? [{ code: "", name: "", swatch: SWATCHES[0] }]);
  const [sizes, setSizes] = useState<StyleSize[]>(existing?.sizes ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const setColour = (i: number, patch: Partial<StyleColour>) => setColours(colours.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const toggleSize = (s: StyleSize) => setSizes(sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = FormSchema.safeParse({
      code: code.trim().toLowerCase(),
      name: name.trim(),
      category,
      gender,
      season: season.trim(),
      colours: colours.map((c) => ({ ...c, code: c.code.trim().toLowerCase(), name: c.name.trim() })),
      sizes,
      mrp: num(mrp),
      cost: num(cost),
      hsn: hsn.trim(),
      status,
      memberPrice: num(memberPrice),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    const taken = (await styleRepo.list(ALL)).items.some((s) => s.id !== existing?.id && s.code === parsed.data.code);
    if (taken) {
      setErrors({ code: "Another style already uses this code." });
      return;
    }
    if (parsed.data.memberPrice !== undefined && parsed.data.memberPrice >= parsed.data.mrp) {
      setErrors({ memberPrice: "The member price must stay below the MRP." });
      return;
    }
    setErrors({});
    try {
      if (existing) {
        await update.mutateAsync({ id: existing.id, patch: parsed.data });
        await log({ recordType: "style", recordId: existing.id, by: user.name, text: "Edited the style" });
        toast(`${parsed.data.name} is saved.`);
      } else {
        const row = await create.mutateAsync(parsed.data);
        await log({ recordType: "style", recordId: row.id, by: user.name, text: `Added ${row.name}` });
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
        {pick("Category", "s-category", category, STYLE_CATEGORIES, setCategory)}
        {pick("For", "s-gender", gender, STYLE_GENDERS, setGender)}
        <Field label="MRP in rupees" htmlFor="s-mrp" error={errors.mrp}>
          <Input id="s-mrp" inputMode="decimal" value={mrp} onChange={(e) => setMrp(e.target.value)} />
        </Field>
        <Field label="Member price (same in every store and online)" htmlFor="s-member-price" hint="Optional; must stay below the MRP.">
          <Input id="s-member-price" inputMode="decimal" value={memberPrice} onChange={(e) => setMemberPrice(e.target.value)} />
        </Field>
        <Field label="Cost in rupees" htmlFor="s-cost" error={errors.cost}>
          <Input id="s-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
        </Field>
        <Field label="HSN code" htmlFor="s-hsn" error={errors.hsn}>
          <Input id="s-hsn" value={hsn} onChange={(e) => setHsn(e.target.value)} />
        </Field>
        {pick("Status", "s-status", status, STYLE_STATUSES, setStatus)}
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

      <div className="flex gap-2">
        <Button type="submit">Save style</Button>
        <Button variant="outline" asChild>
          <Link href="/stock/styles">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
