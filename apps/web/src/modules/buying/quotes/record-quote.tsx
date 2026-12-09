"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@enzi/ui";
import { useState, type ReactNode } from "react";

import { SupplierQuoteSchema, type Rfq, type SupplierQuote } from "@enzi/domain/procurement/quote-request";
import { localToday } from "@enzi/domain/dates";
import { useMasters } from "../masters";

/** One supplier's answer: a rate per line they priced, lead time, how long it holds, and a note. */
export function RecordQuoteDialog({
  rfq,
  trigger,
  onRecord,
}: {
  rfq: Rfq;
  trigger: ReactNode;
  onRecord: (quote: SupplierQuote) => void;
}) {
  const [open, setOpen] = useState(false);
  const { fxToInr, supplierCurrency, supplierName } = useMasters();
  const [supplierId, setSupplierId] = useState("");
  const [rates, setRates] = useState<Record<string, string>>({});
  const [lead, setLead] = useState("");
  const [valid, setValid] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const currency = supplierId ? supplierCurrency(supplierId) : "INR";

  const submit = () => {
    const priced = Object.fromEntries(
      rfq.lines.flatMap((l) => (rates[l.id]?.trim() ? [[l.id, Number(rates[l.id])] as const] : [])),
    );
    const check = SupplierQuoteSchema.safeParse({
      supplierId,
      receivedAt: localToday(),
      currency,
      fxToInr: fxToInr(currency),
      leadTimeDays: lead.trim() === "" ? Number.NaN : Number(lead),
      validUntil: valid,
      ...(note.trim() ? { note: note.trim() } : {}),
      rates: priced,
    });
    if (!check.success) {
      const e: Record<string, string> = {};
      for (const i of check.error.issues) {
        const key = String(i.path[0]);
        e[key] ??= key === "supplierId" ? "Choose who sent this quote" : key === "leadTimeDays" ? "Enter the lead time in days" : key === "validUntil" ? "Say until when the prices hold" : "Enter a rate above zero, or leave the line empty";
      }
      setErrors(e);
      return;
    }
    onRecord(check.data);
    setOpen(false);
    setSupplierId("");
    setRates({});
    setLead("");
    setValid("");
    setNote("");
    setErrors({});
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Record a supplier&apos;s quote</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          Enter the rate for each line they priced. A line left empty counts as not quoted.
        </DialogDescription>
        <Field label="Who sent it?" htmlFor="quote-supplier" error={errors.supplierId}>
          <Select value={supplierId} onValueChange={setSupplierId}>
            <SelectTrigger id="quote-supplier">
              <SelectValue placeholder="Choose a supplier" />
            </SelectTrigger>
            <SelectContent>
              {rfq.supplierIds.map((id) => (
                <SelectItem key={id} value={id}>
                  {supplierName(id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {rfq.lines.map((l) => (
          <Field
            key={l.id}
            label={`${l.description} · rate per ${l.uom} in ${currency}`}
            htmlFor={`quote-rate-${l.id}`}
            error={errors.rates && l.id === rfq.lines[0].id ? errors.rates : undefined}
          >
            <Input
              id={`quote-rate-${l.id}`}
              inputMode="decimal"
              className="font-mono"
              value={rates[l.id] ?? ""}
              onChange={(e) => setRates((r) => ({ ...r, [l.id]: e.target.value }))}
            />
          </Field>
        ))}
        <Field label="Lead time in days" htmlFor="quote-lead" error={errors.leadTimeDays}>
          <Input id="quote-lead" inputMode="numeric" className="max-w-32 font-mono" value={lead} onChange={(e) => setLead(e.target.value)} />
        </Field>
        <Field label="Prices hold until" htmlFor="quote-valid" error={errors.validUntil}>
          <Input id="quote-valid" type="date" className="max-w-48" value={valid} onChange={(e) => setValid(e.target.value)} />
        </Field>
        <Field label="Anything to remember about it?" htmlFor="quote-note">
          <Input id="quote-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Not now
          </Button>
          <Button onClick={submit}>Save this quote</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
