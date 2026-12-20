"use client";

import { localToday } from "@enzi/domain/dates";
import { fromMinor } from "@enzi/domain/finance/money";
import type { PayableInvoice, PayableNote } from "@enzi/domain/finance/payables";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Field, Input, formatDate, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useActor } from "../../buying/requisitions/ctx";
import { applyCreditNow, refundNow } from "./credits";

const money = (minor: number, ccy: string) => advanceMoney(fromMinor(minor, ccy), ccy);

function Shell({ title, description, error, busy, action, disabled, onSubmit, onClose, children }: {
  title: string; description: string; error: string; busy: boolean; action: string; disabled: boolean; onSubmit: () => void; onClose: () => void; children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
        {children}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Not yet
          </Button>
          <Button loading={busy} disabled={disabled} onClick={onSubmit}>
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Links an open credit to one approved invoice of the same supplier; nothing is posted until "Post new events". */
export function ApplyDialog({ credit, invoices, onClose }: { credit: PayableNote; invoices: readonly PayableInvoice[]; onClose: () => void }) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const [invoiceId, setInvoiceId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const options = invoices.filter((i) => i.supplierId === credit.supplierId && i.currency === credit.currency);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await applyCreditNow(credit.id, invoiceId, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast(`${credit.number} is applied.`);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title={`Apply ${credit.number} to an invoice`} description={`${money(credit.totalMinor, credit.currency)} is taken off the invoice you choose.`} error={error} busy={busy} action="Apply" disabled={invoiceId === ""} onSubmit={() => void submit()} onClose={onClose}>
      {options.length === 0 ? (
        <p className="text-sm text-muted-foreground">No invoice of this supplier is due in {credit.currency}.</p>
      ) : (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[13px] font-semibold">Invoice</legend>
          {options.map((i) => (
            <label key={i.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name="apply-invoice" className="size-4 accent-primary" checked={invoiceId === i.id} onChange={() => setInvoiceId(i.id)} />
              Invoice {i.number} · due {formatDate(i.dueDate)} · {money(i.totalMinor, i.currency)}
            </label>
          ))}
        </fieldset>
      )}
    </Shell>
  );
}

/** Records the supplier's refund of the whole credit. */
export function RefundDialog({ credit, onClose }: { credit: PayableNote; onClose: () => void }) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const [date, setDate] = useState(localToday());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await refundNow(credit.id, date, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast(`The refund of ${credit.number} is saved.`);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell title={`Record a refund of ${credit.number}`} description={`The supplier paid back ${money(credit.totalMinor, credit.currency)} to our bank.`} error={error} busy={busy} action="Record refund" disabled={date === ""} onSubmit={() => void submit()} onClose={onClose}>
      <Field label="Refund date" htmlFor="refund-date">
        <Input id="refund-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
    </Shell>
  );
}
