"use client";

import { freeCash, TILL_CASH_REASONS, type CashMove } from "@enzi/domain/sales/till";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, formatDateTime, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import { useRef, useState, type FormEvent } from "react";
import { toastFailure } from "@/src/shell/toast-failure";
import { ALL, saleHooks, useCashMove, type SessionRow } from "./data";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The session's cash in and out; nothing at all for a session without movements. */
export function CashMoves({ moves }: { moves: readonly CashMove[] | undefined }) {
  if (!moves?.length) return null;
  return (
    <section className="flex flex-col gap-1 text-sm">
      <h3 className="font-semibold">Cash in and out</h3>
      <ul aria-label="Cash in and out" className="flex flex-col gap-1">
        {moves.map((m, i) => (
          <li key={i}>
            {TILL_CASH_REASONS[m.reason].label} · {TILL_CASH_REASONS[m.reason].way} {money(m.amount)} · {m.note} · {formatDateTime(m.at)} by {m.by}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Records one movement of cash into or out of the open till. */
export function CashDialog({ session, onOpenChange }: { session: SessionRow; onOpenChange: (open: boolean) => void }) {
  const move = useCashMove();
  const { data: sales } = saleHooks.useList(ALL);
  const [reason, setReason] = useState<CashMove["reason"]>("expense");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const sending = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const res = await move(session.id, { reason, amount: amount.trim() === "" ? NaN : Number(amount), note });
      if (res.ok) onOpenChange(false);
      else setError(res.error);
    } catch (e) {
      toastFailure(e);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Cash in or out</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {sales ? `Up to ${money(freeCash(session, sales.items))} can be taken out; the float stays in the till.` : "Working out the cash in the till."}
        </DialogDescription>
        <form onSubmit={submit} noValidate className="contents">
          <Field label="Reason" htmlFor="cash-reason">
            <Select value={reason} onValueChange={(v) => setReason(v as CashMove["reason"])}>
              <SelectTrigger id="cash-reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TILL_CASH_REASONS).map(([value, r]) => (
                  <SelectItem key={value} value={value}>
                    {r.label} (cash {r.way})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Amount (₹)" htmlFor="cash-amount">
            <Input id="cash-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Note" htmlFor="cash-note">
            <Input id="cash-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">Back to the till</Button>
            </DialogClose>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
