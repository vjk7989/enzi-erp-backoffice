"use client";

import { localToday } from "@enzi/domain/dates";
import { rateChangeProblem, rateText, RateRuleSchema, ruleOn, type HsnCode } from "@enzi/domain/product/hsn";
import {
  Button,
  DataTable,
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
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ComponentProps } from "react";

import { applyRateChange } from "./bulk";
import { longDate, RatePicker } from "./hsn-dialog";

type Columns = ComponentProps<typeof DataTable<HsnCode>>["columns"];

const tomorrow = () => {
  const now = new Date();
  return localToday(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
};

/** Change the GST rate of the ticked codes from a future date. `styleCount` says how many styles use a code. */
export function RateChangeDialog({ codes, styleCount, onClose }: { codes: HsnCode[]; styleCount: (code: string) => number; onClose: () => void }) {
  const qc = useQueryClient();
  const today = localToday();
  const [from, setFrom] = useState(tomorrow());
  const [kind, setKind] = useState("flat");
  const [rate, setRate] = useState("18");
  const [low, setLow] = useState("5");
  const [high, setHigh] = useState("18");
  const [upTo, setUpTo] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const saving = useRef(false);

  const raw = kind === "flat" ? { kind: "flat", rate: Number(rate) } : { kind: "band", low: Number(low), high: Number(high), upTo: Number(upTo) || 0 };
  const parsed = RateRuleSchema.safeParse(raw);

  const columns: Columns = [
    { accessorKey: "code", header: "HSN code", cell: ({ row: { original: r } }) => <span className="font-mono">{r.code}</span> },
    {
      id: "now",
      header: "Rate now",
      accessorFn: (r) => {
        const hit = ruleOn(r, today);
        return "rule" in hit ? rateText(hit.rule) : hit.problem;
      },
    },
    { id: "new", header: "New rate", cell: () => (parsed.success ? rateText(parsed.data) : "—") },
    { id: "styles", header: "Styles", accessorFn: (r) => styleCount(r.code) },
  ] as Columns;

  const apply = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      const refusal = rateChangeProblem({ from, rule: raw }, today);
      if (refusal || !parsed.success) {
        saving.current = false;
        return setProblem(refusal ?? "Choose the new rate.");
      }
      await applyRateChange(codes, { from, rule: parsed.data });
      await qc.invalidateQueries();
      const what = codes.length === 1 ? `HSN ${codes[0].code} changes` : `${codes.length} HSN codes change`;
      toast(`${what} to ${rateText(parsed.data)} from ${longDate(from)}.`);
      onClose();
    } catch (e) {
      saving.current = false;
      throw e;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">
          Change the GST rate of {codes.length === 1 ? `HSN ${codes[0].code}` : `${codes.length} HSN codes`}
        </DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Invoices already issued keep their rate.</DialogDescription>
        <Field label="Starts on" htmlFor="r-from" error={problem ?? undefined}>
          <Input id="r-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Rate" htmlFor="r-kind">
          <Select value={kind} onValueChange={setKind}>
            <SelectTrigger id="r-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="flat">One rate</SelectItem>
              <SelectItem value="band">Lower rate up to a price</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {kind === "flat" ? (
          <RatePicker id="r-rate" label="GST rate" value={rate} onChange={setRate} />
        ) : (
          <>
            <RatePicker id="r-low" label="Rate up to the limit" value={low} onChange={setLow} />
            <RatePicker id="r-high" label="Rate above the limit" value={high} onChange={setHigh} />
            <Field label="Price limit per piece, before tax, in rupees" htmlFor="r-upto">
              <Input id="r-upto" inputMode="numeric" value={upTo} onChange={(e) => setUpTo(e.target.value)} />
            </Field>
          </>
        )}
        <DataTable data={codes} columns={columns} caption="Rate change preview" />
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void apply()}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
