"use client";

import { hsnUseProblem } from "@enzi/domain/product/hsn";
import {
  DepartmentSchema,
  ITC_LABELS,
  DivisionSchema,
  SectionSchema,
  siblingNameTaken,
  type Department,
  type HierarchyTree,
  type LevelKind,
  type Section,
} from "@enzi/domain/product/hierarchy";
import { STANDARD_ATTRIBUTES } from "@enzi/domain/product/attributes";
import { STYLE_CATEGORIES, STYLE_GENDERS, STYLE_SIZES, type StyleSize } from "@enzi/domain/product/style";
import { UOMS } from "@enzi/domain";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@enzi/ui";
import { useState, type FormEvent } from "react";
import type { z } from "zod";
import { hsnHint, loadHsnCodes, useHsnCodes } from "../tax/data";

const DivisionForm = DivisionSchema.pick({ name: true });
const SectionForm = SectionSchema.pick({ name: true, gender: true });
const DepartmentForm = DepartmentSchema.pick({ name: true, category: true, hsn: true, itc: true, unit: true, sizes: true, requiredKeys: true });
export type DivisionValues = z.infer<typeof DivisionForm>;
export type SectionValues = z.infer<typeof SectionForm>;
export type DepartmentValues = z.infer<typeof DepartmentForm>;
export type LevelValues = DivisionValues | SectionValues | DepartmentValues;

const STYLE_LEVEL_FIELDS = STANDARD_ATTRIBUTES.filter((a) => a.appliesTo === "style");
const GROUPS = [...new Set(STYLE_LEVEL_FIELDS.map((a) => a.group))];

type Existing = { name: string } & Partial<Section & Department>;

type Props = {
  kind: LevelKind;
  existing?: Existing & { id: string };
  /** Id of the division (for a section) or section (for a department) this level sits under. */
  parentId?: string;
  tree: HierarchyTree;
  /** A style already uses this level, so its category or gender cannot change (D7). */
  locked: boolean;
  onSave: (values: LevelValues) => Promise<void>;
  onClose: () => void;
};

export function LevelDialog({ kind, existing, parentId, tree, locked, onSave, onClose }: Props) {
  const [name, setName] = useState(existing?.name ?? "");
  const [gender, setGender] = useState<Section["gender"]>(existing?.gender ?? "unisex");
  const [category, setCategory] = useState<Department["category"]>(existing?.category ?? "tops");
  const [hsn, setHsn] = useState(existing?.hsn ?? "");
  const [itc, setItc] = useState<Department["itc"]>(existing?.itc ?? "inputs");
  const [unit, setUnit] = useState<Department["unit"]>(existing?.unit ?? "pcs");
  const [sizes, setSizes] = useState<StyleSize[]>(existing?.sizes ?? []);
  const [required, setRequired] = useState<string[]>(existing?.requiredKeys ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { codes } = useHsnCodes();

  const toggle = <T extends string>(list: T[], set: (v: T[]) => void, v: T) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed =
      kind === "division"
        ? DivisionForm.safeParse({ name })
        : kind === "section"
          ? SectionForm.safeParse({ name, gender })
          : DepartmentForm.safeParse({ name, category, hsn: hsn.trim(), itc, unit, sizes, requiredKeys: required });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.path[0] === "hsn" ? "Enter an HSN code" : issue.message;
      setErrors(next);
      return;
    }
    if (kind === "department") {
      const problem = hsnUseProblem(hsn, await loadHsnCodes(), "form");
      if (problem) {
        setErrors({ hsn: problem });
        return;
      }
    }
    if (siblingNameTaken(kind, parsed.data.name, parentId, tree, existing?.id)) {
      setErrors({ name: `Another ${kind} here already has this name.` });
      return;
    }
    await onSave(parsed.data);
  };

  const readOnly = (label: string, value: string) => (
    <Field label={label} htmlFor={`lv-ro-${label}`} hint="A style uses this, so it cannot change.">
      <p id={`lv-ro-${label}`} className="text-sm capitalize">{value}</p>
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">
          {existing ? `Edit ${kind}` : `Add ${kind}`}
        </DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {kind === "department" ? "A department sets the defaults a new style starts with." : `Name the ${kind}.`}
        </DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" htmlFor="lv-name" error={errors.name}>
            <Input id="lv-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {kind === "section" &&
            (locked ? (
              readOnly("For", gender)
            ) : (
              <Field label="For" htmlFor="lv-gender">
                <Select value={gender} onValueChange={(v) => setGender(v as Section["gender"])}>
                  <SelectTrigger id="lv-gender"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STYLE_GENDERS.map((g) => <SelectItem key={g} value={g} className="capitalize">{g}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            ))}
          {kind === "department" && (
            <>
              {locked ? (
                readOnly("Category", category)
              ) : (
                <Field label="Category" htmlFor="lv-category">
                  <Select value={category} onValueChange={(v) => setCategory(v as Department["category"])}>
                    <SelectTrigger id="lv-category"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {STYLE_CATEGORIES.map((c) => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              )}
              <Field label="HSN code" htmlFor="lv-hsn" error={errors.hsn} hint={hsnHint(hsn, codes)}>
                <Input id="lv-hsn" value={hsn} onChange={(e) => setHsn(e.target.value)} />
              </Field>
              <Field label="ITC eligibility" htmlFor="lv-itc">
                <Select value={itc} onValueChange={(v) => setItc(v as Department["itc"])}>
                  <SelectTrigger id="lv-itc"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(ITC_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Unit" htmlFor="lv-unit">
                <Select value={unit} onValueChange={(v) => setUnit(v as Department["unit"])}>
                  <SelectTrigger id="lv-unit"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {UOMS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <fieldset>
                <legend className="mb-1 text-sm font-medium">Sizes</legend>
                <div className="flex flex-wrap gap-2">
                  {STYLE_SIZES.map((s) => (
                    <Button key={s} type="button" size="sm" variant={sizes.includes(s) ? "dark" : "outline"} aria-pressed={sizes.includes(s)} onClick={() => toggle(sizes, (next) => setSizes(STYLE_SIZES.filter((x) => next.includes(x))), s)}>
                      {s}
                    </Button>
                  ))}
                </div>
                {errors.sizes && <p role="alert" className="text-sm text-destructive">{errors.sizes}</p>}
              </fieldset>
              {GROUPS.map((g) => (
                <fieldset key={g}>
                  <legend className="mb-1 text-sm font-medium">Required: {g}</legend>
                  <div className="flex flex-wrap gap-2">
                    {STYLE_LEVEL_FIELDS.filter((a) => a.group === g).map((a) => (
                      <Button key={a.key} type="button" size="sm" variant={required.includes(a.key) ? "dark" : "outline"} aria-pressed={required.includes(a.key)} onClick={() => toggle(required, setRequired, a.key)}>
                        {a.label}
                      </Button>
                    ))}
                  </div>
                </fieldset>
              ))}
            </>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="submit">{existing ? "Save changes" : `Add ${kind}`}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
