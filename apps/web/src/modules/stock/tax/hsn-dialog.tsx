"use client";

import { GST_SLABS, hsnProblem, rateText, RateRuleSchema, type HsnCode } from "@enzi/domain/product/hsn";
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
  toast,
} from "@enzi/ui";
import { useRef, useState } from "react";

import { hsnHooks } from "./data";

type Errors = { code?: string; desc?: string; rule?: string };

const FIRST_RATE_DATE = "2017-07-01";
export const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function RatePicker({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GST_SLABS.map((s) => (
            <SelectItem key={s} value={String(s)}>
              {s}%
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Add an HSN code (no `record`) or edit one's description. `others` are the other stored codes. */
export function HsnDialog({ record, others, onClose }: { record?: HsnCode; others: HsnCode[]; onClose: () => void }) {
  const create = hsnHooks.useCreate();
  const update = hsnHooks.useUpdate();
  const [code, setCode] = useState(record?.code ?? "");
  const [desc, setDesc] = useState(record?.description ?? "");
  const [kind, setKind] = useState("flat");
  const [rate, setRate] = useState("18");
  const [low, setLow] = useState("5");
  const [high, setHigh] = useState("18");
  const [upTo, setUpTo] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const saving = useRef(false);

  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      const next = { code: code.trim(), description: desc.trim() };
      const problem = hsnProblem(next, others);
      if (problem) {
        saving.current = false;
        return setErrors(problem.includes("description") || problem.includes("characters") ? { desc: problem } : { code: problem });
      }
      if (record) {
        await update.mutateAsync({ id: record.id, patch: { description: next.description } });
        toast(`HSN ${record.code} is saved.`);
      } else {
        const parsed = RateRuleSchema.safeParse(
          kind === "flat" ? { kind: "flat", rate: Number(rate) } : { kind: "band", low: Number(low), high: Number(high), upTo: Number(upTo) || 0 },
        );
        if (!parsed.success) {
          saving.current = false;
          return setErrors({ rule: parsed.error.issues[0].message });
        }
        await create.mutateAsync({ ...next, rates: [{ from: FIRST_RATE_DATE, rule: parsed.data }] } as never);
        toast(`HSN ${next.code} is added.`);
      }
      onClose();
    } catch (e) {
      saving.current = false;
      throw e;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{record ? `Edit ${record.code}` : "Add an HSN code"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">The code cannot change once it is added.</DialogDescription>
        <Field label="HSN code" htmlFor="h-code" error={errors.code}>
          {record ? <span id="h-code" className="font-mono text-sm">{record.code}</span> : <Input id="h-code" value={code} onChange={(e) => setCode(e.target.value)} />}
        </Field>
        <Field label="Description" htmlFor="h-desc" error={errors.desc}>
          <Input id="h-desc" value={desc} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        {record ? (
          <div className="flex flex-col gap-1 text-sm">
            <h3 className="font-medium">Rate history</h3>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {record.rates.map((r) => (
                <li key={r.from}>
                  From {longDate(r.from)}: {rateText(r.rule)}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <Field label="Rate" htmlFor="h-kind">
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger id="h-kind">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="flat">One rate</SelectItem>
                  <SelectItem value="band">Lower rate up to a price</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {kind === "flat" ? (
              <RatePicker id="h-rate" label="GST rate" value={rate} onChange={setRate} />
            ) : (
              <>
                <RatePicker id="h-low" label="Rate up to the limit" value={low} onChange={setLow} />
                <RatePicker id="h-high" label="Rate above the limit" value={high} onChange={setHigh} />
                <Field label="Price limit per piece, before tax, in rupees" htmlFor="h-upto">
                  <Input id="h-upto" inputMode="numeric" value={upTo} onChange={(e) => setUpTo(e.target.value)} />
                </Field>
              </>
            )}
            {errors.rule && <p className="text-sm text-destructive">{errors.rule}</p>}
          </>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void save()}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
