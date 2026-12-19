"use client";

import { localToday } from "@enzi/domain/dates";
import { advanceMoney } from "@enzi/domain/finance/supplier-advance";
import { proposeNotes, returnTotals, type ReturnNote } from "@enzi/domain/procurement/return-note";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, formatDate, toast } from "@enzi/ui";
import { useState } from "react";
import { useMasters } from "../masters";
import { useActor } from "../requisitions/ctx";
import { recordSupplierCreditNow } from "./data";

/** Records the number on the supplier's own credit note against one of our open notes. */
export function SupplierCreditDialog({ notes, onClose }: { notes: readonly ReturnNote[]; onClose: () => void }) {
  const m = useMasters();
  const { ctx } = useActor();
  const [supplierId, setSupplierId] = useState("");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(localToday());
  const [amount, setAmount] = useState("");
  const [noteId, setNoteId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ofSupplier = notes.filter((n) => n.supplierId === supplierId);
  const currency = ofSupplier[0]?.currency ?? "INR";
  const amountNum = Number(amount);
  const proposals = supplierId ? proposeNotes(supplierId, currency, Number.isFinite(amountNum) ? amountNum : 0, ofSupplier) : [];
  const agrees = (n: ReturnNote) => amount.trim() !== "" && Math.round(returnTotals(n).total * 100) === Math.round(amountNum * 100);
  const touch = () => setError(null);

  const submit = async () => {
    if (saving) return;
    const target = notes.find((n) => n.id === noteId);
    if (!target) return setError("Choose the note this credit note is for.");
    setSaving(true);
    try {
      const r = await recordSupplierCreditNow(target.id, { ref, date, amount: amountNum }, ctx());
      if (r.ok) {
        toast(`${r.patch.supplierCredit?.ref ?? ref} recorded on ${target.number}.`);
        onClose();
      } else setError(r.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Record a supplier credit note</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Enter what the supplier sent, then pick the note it answers. The amounts must agree.</DialogDescription>
        <Field label="Supplier" htmlFor="sc-supplier">
          <select
            id="sc-supplier"
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setNoteId("");
              touch();
            }}
          >
            <option value="">Choose a supplier</option>
            {m.suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Supplier's credit note number" htmlFor="sc-ref">
          <Input id="sc-ref" value={ref} onChange={(e) => (setRef(e.target.value), touch())} />
        </Field>
        <Field label="Credit note date" htmlFor="sc-date">
          <Input id="sc-date" type="date" max={localToday()} value={date} onChange={(e) => (setDate(e.target.value), touch())} />
        </Field>
        <Field label="Amount" htmlFor="sc-amount">
          <Input id="sc-amount" inputMode="decimal" value={amount} onChange={(e) => (setAmount(e.target.value), touch())} />
        </Field>
        {supplierId ? (
          proposals.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open notes for this supplier.</p>
          ) : (
            <fieldset className="flex flex-col gap-2 text-sm">
              <legend className="mb-1 font-medium">Which note is it for?</legend>
              {proposals.map((n) => (
                <label key={n.id} className="flex items-center gap-2">
                  <input type="radio" name="sc-note" value={n.id} checked={noteId === n.id} onChange={() => (setNoteId(n.id), touch())} />
                  <span>
                    {n.number} · {advanceMoney(returnTotals(n).total, n.currency)} · raised {formatDate(n.raisedOn)}
                    {agrees(n) ? " · amounts agree" : ""}
                  </span>
                </label>
              ))}
            </fieldset>
          )
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void submit()} loading={saving}>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
