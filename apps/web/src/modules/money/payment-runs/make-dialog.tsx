"use client";

import { localToday } from "@enzi/domain/dates";
import { formatMinor } from "@enzi/domain/finance/money";
import { payableWord, type PayableInvoice, type PayableNote } from "@enzi/domain/finance/payables";
import { PAYING_COMPANY } from "@enzi/domain/finance/payment-run";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogTitle, Field, FilterChips, Input, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useActor } from "../../buying/requisitions/ctx";
import { createRun, lessTds } from "./data";

/** Pick what to pay: due invoices per supplier, and open credits to take off. The run is one currency; nothing is converted. */
export function MakeDialog({
  due,
  credits,
  supplierName,
  onClose,
  onMade,
}: {
  due: readonly PayableInvoice[];
  credits: readonly PayableNote[];
  supplierName: (id: string) => string;
  onClose: () => void;
  onMade: (id: string) => void;
}) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const currencies = [...new Set(due.map((i) => i.currency))].sort();
  const [currency, setCurrency] = useState(currencies[0] ?? "INR");
  const [payDate, setPayDate] = useState(localToday());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const invoices = due.filter((i) => i.currency === currency);
  const notes = credits.filter((n) => n.currency === currency);
  const supplierIds = [...new Set([...invoices.map((i) => i.supplierId), ...notes.map((n) => n.supplierId)])].sort((a, b) => supplierName(a).localeCompare(supplierName(b)));
  const toggle = (id: string, on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const amount = (minor: number) => `${formatMinor(minor, currency)} ${currency}`;

  const submit = async () => {
    const items = supplierIds
      .map((supplierId) => ({
        supplierId,
        invoiceIds: invoices.filter((i) => i.supplierId === supplierId && picked.has(i.id)).map((i) => i.id),
        creditNoteIds: notes.filter((n) => n.supplierId === supplierId && picked.has(n.id)).map((n) => n.id),
      }))
      .filter((it) => it.invoiceIds.length > 0 || it.creditNoteIds.length > 0);
    setBusy(true);
    setError("");
    try {
      const made = await createRun({ companyId: PAYING_COMPANY, currency, payDate, items }, ctx());
      if (!made.ok) return setError(made.error);
      await qc.invalidateQueries({ queryKey: ["money-payment-runs"] });
      toast(`${made.id} is saved as a draft.`);
      onMade(made.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Make a payment run</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Singapore pays. Choose what to pay; credits are taken off the supplier&apos;s total.</DialogDescription>
        <Field label="Currency" htmlFor="run-currency">
          <FilterChips
            id="run-currency"
            aria-label="Currency"
            options={(currencies.length > 0 ? currencies : [currency]).map((c) => ({ value: c, label: c }))}
            value={currency}
            onValueChange={(c) => {
              setCurrency(c);
              setPicked(new Set());
            }}
          />
        </Field>
        <Field label="Pay date" htmlFor="run-date">
          <Input id="run-date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
        </Field>
        {supplierIds.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is due in {currency}.</p>
        ) : (
          supplierIds.map((sid) => (
            <fieldset key={sid} className="flex flex-col gap-1">
              <legend className="mb-1 text-[13px] font-semibold">{supplierName(sid)}</legend>
              {invoices
                .filter((i) => i.supplierId === sid)
                .map((i) => (
                  <label key={i.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={picked.has(i.id)} onChange={(e) => toggle(i.id, e.target.checked)} />
                    {payableWord(i)} {i.number} · due {formatDate(i.dueDate)} · {i.tdsMinor ? lessTds(i) : amount(i.totalMinor)}
                  </label>
                ))}
              {notes
                .filter((n) => n.supplierId === sid)
                .map((n) => (
                  <label key={n.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={picked.has(n.id)} onChange={(e) => toggle(n.id, e.target.checked)} />
                    Credit {n.number} · minus {amount(n.totalMinor)}
                  </label>
                ))}
            </fieldset>
          ))
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Not yet
          </Button>
          <Button loading={busy} disabled={picked.size === 0 || payDate === ""} onClick={() => void submit()}>
            Save as draft
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
