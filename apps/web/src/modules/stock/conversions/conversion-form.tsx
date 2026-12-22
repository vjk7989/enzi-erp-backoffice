"use client";

import { ValidationError } from "@enzi/domain";
import { onHand } from "@enzi/domain/stock/ledger";
import { findSkuByScan } from "@enzi/domain/warehouse/scan";
import { Button, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, toast } from "@enzi/ui";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useSession } from "@/src/data/session";
import { FormScreen } from "@/src/shell/form-screen";
import { RecordGate } from "@/src/shell/record-gate";
import { useZodForm } from "@/src/shell/use-zod-form";
import { useMovements } from "../ledger/data";
import { ALL, locationHooks } from "../locations/data";
import { skuLabel, stylesHooks, useSkus } from "../styles/data";
import { conversionHref, usePostConversion } from "./data";

const LIST = "/stock/conversions";
const back = { label: "Stock · Conversions", href: LIST };
const MAX_OUTPUTS = 5;
const NO_CODE = "Enter an item code.";

type OutputRow = { index: number; skuId: string; qty: number };

const Row = z
  .object({ code: z.string(), qty: z.string() })
  .refine((r) => r.code.trim() !== "" || r.qty.trim() === "", { path: ["code"], message: NO_CODE });
const FormSchema = z.object({
  locationId: z.string().min(1, "Choose a place."),
  from: z.string().trim().min(1, NO_CODE),
  qty: z.string(),
  outputs: z.array(Row),
  extra: z.string(),
  note: z.string(),
});

export function ConversionForm() {
  const { can } = useSession();
  return (
    <RecordGate
      allowed={can("stock.adjust")}
      isPending={false}
      record={undefined}
      noun="conversion"
      back={back}
      readOnlyText="Head office converts stock; the warehouse and stores count it."
    >
      {() => <ConversionFields />}
    </RecordGate>
  );
}

function ConversionFields() {
  const router = useRouter();
  const { user } = useSession();
  const { data: skus } = useSkus();
  const styles = stylesHooks.useList(ALL).data?.items ?? [];
  const places = (locationHooks.useList(ALL).data?.items ?? []).filter((l) => l.kind === "warehouse" || l.kind === "store");
  const ledger = useMovements().data;
  const post = usePostConversion();
  const f = useZodForm(FormSchema, { locationId: "", from: "", qty: "", outputs: [{ code: "", qty: "" }], extra: "", note: "" });
  const { values, errors } = f;

  /** The catalogue SKU id for a typed code, or the trimmed text so the refusal can name it. */
  const skuId = (code: string) => findSkuByScan(code, skus)?.id ?? code.trim();
  const fromSku = findSkuByScan(values.from, skus);
  const ready = fromSku && values.locationId && ledger ? onHand(ledger, { skuId: fromSku.id, locationId: values.locationId, state: "ready", ownerId: "co-in" }) : undefined;

  const patch = (i: number, p: Partial<{ code: string; qty: string }>) => f.set("outputs", values.outputs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const addRow = () => {
    if (values.outputs.length >= MAX_OUTPUTS) return f.setErrors({ ...errors, outputs: "Split into at most 5 items." });
    f.set("outputs", [...values.outputs, { code: "", qty: "" }]);
  };
  const removeRow = (i: number) => {
    f.setErrors({}); // row errors are keyed by position
    f.set("outputs", values.outputs.filter((_, j) => j !== i));
  };

  /** Puts each refusal sentence under the field or line it is about. */
  const showRefusals = (sentences: string[], rows: OutputRow[], fromId: string) => {
    const next: Record<string, string> = {};
    const add = (key: string, text: string) => (next[key] = next[key] ? `${next[key]} ${text}` : text);
    for (const s of sentences) {
      /** Adds the sentence under every output row it names; false when it names none. */
      const under = (field: "code" | "qty", sentence: (label: string) => string, bad: (r: OutputRow) => boolean = () => true) => {
        const hits = rows.filter((r) => bad(r) && s === sentence(skuLabel(r.skuId, styles)));
        for (const r of hits) add(`outputs.${r.index}.${field}`, s);
        return hits.length > 0;
      };
      if (s.startsWith("We do not know the place") || s.startsWith("Stock can be adjusted only")) add("locationId", s);
      else if (s.startsWith("Convert a whole number") || s.startsWith("Only ")) add("qty", s);
      else if (s === "Add at least one item to make." || s === "Split into at most 5 items.") add("outputs", s);
      else if (s.startsWith("Enter the extra cost")) add("extra", s);
      else {
        const unknownFrom = s === `${fromId} is not a SKU in the style catalogue.`;
        if (unknownFrom) add("from", s);
        const named = [
          under("code", (l) => `${l} is not a SKU in the style catalogue.`),
          under("code", (l) => `${l} cannot be made from itself.`),
          under("code", (l) => `${l} is listed twice. Raise its quantity instead.`),
          under("qty", (l) => `Make a whole number of pieces above zero of ${l}.`, (r) => !(Number.isInteger(r.qty) && r.qty > 0)),
        ].some(Boolean);
        if (!unknownFrom && !named) add("_", s);
      }
    }
    f.setErrors(next);
  };

  const submit = async () => {
    const data = f.parse();
    if (!data) return;
    const rows = data.outputs.map((r, index) => ({ index, skuId: skuId(r.code), qty: Number(r.qty), blank: r.code.trim() === "" })).filter((r) => !r.blank);
    const fromId = skuId(data.from);
    try {
      const saved = await post.mutateAsync({
        locationId: data.locationId,
        from: { skuId: fromId, qty: Number(data.qty) },
        outputs: rows.map((r) => ({ skuId: r.skuId, qty: r.qty })),
        extraCost: Number(data.extra),
        note: data.note,
        by: user.name,
      });
      toast.success(`Conversion ${saved.number} posted.`);
      router.push(conversionHref(saved.id));
    } catch (err) {
      if (err instanceof ValidationError) showRefusals(Object.values(err.fieldErrors).flat(), rows, fromId);
      else f.setErrors({ _: "Something went wrong. Nothing was posted." });
    }
  };

  return (
    <FormScreen
      eyebrow="Stock"
      title="New conversion"
      subtitle="Turn pieces of one item into another, or split them into several. Once posted it cannot be edited."
      back={back}
      onSubmit={submit}
      pending={post.isPending}
      submitLabel="Post conversion"
      cancelHref={LIST}
    >
      <Field label="Place" htmlFor="cv-place" error={errors.locationId}>
        <Select value={values.locationId} onValueChange={(v) => f.set("locationId", v)}>
          <SelectTrigger id="cv-place">
            <SelectValue placeholder="Choose a place" />
          </SelectTrigger>
          <SelectContent>
            {places.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field label="From item code" htmlFor="cv-from" error={errors.from} hint={ready === undefined ? undefined : `Ready here: ${ready}`}>
          <Input id="cv-from" {...f.field("from")} />
        </Field>
        <Field label="Quantity" htmlFor="cv-qty" error={errors.qty}>
          <Input id="cv-qty" inputMode="numeric" {...f.field("qty")} />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-[13px] font-semibold">Makes</legend>
        {values.outputs.map((r, i) => (
          <div key={i} className="grid items-start gap-4 sm:grid-cols-[2fr_1fr_auto]">
            <Field label={`Item code ${i + 1}`} htmlFor={`cv-out-${i}`} error={errors[`outputs.${i}.code`]}>
              <Input id={`cv-out-${i}`} value={r.code} onChange={(e) => patch(i, { code: e.target.value })} />
            </Field>
            <Field label={`Quantity ${i + 1}`} htmlFor={`cv-out-qty-${i}`} error={errors[`outputs.${i}.qty`]}>
              <Input id={`cv-out-qty-${i}`} inputMode="numeric" value={r.qty} onChange={(e) => patch(i, { qty: e.target.value })} />
            </Field>
            {values.outputs.length > 1 && (
              <Button type="button" variant="ghost" className="sm:mt-6" onClick={() => removeRow(i)}>
                Remove item {i + 1}
              </Button>
            )}
          </div>
        ))}
        {errors.outputs && (
          <p role="alert" className="text-xs text-destructive">
            {errors.outputs}
          </p>
        )}
        <div>
          <Button type="button" variant="outline" onClick={addRow}>
            Add an item to make
          </Button>
        </div>
      </fieldset>
      <Field label="Extra cost (₹)" htmlFor="cv-extra" error={errors.extra} hint="Printing or relabelling paid for this job. It clears Work in progress.">
        <Input id="cv-extra" inputMode="decimal" {...f.field("extra")} />
      </Field>
      <Field label="Note" htmlFor="cv-note">
        <Textarea id="cv-note" value={values.note} onChange={(e) => f.set("note", e.target.value)} />
      </Field>
      {errors._ && (
        <p role="alert" className="text-sm text-destructive">
          {errors._}
        </p>
      )}
    </FormScreen>
  );
}
