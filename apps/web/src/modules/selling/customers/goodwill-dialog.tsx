"use client";

import { localToday } from "@enzi/domain/dates";
import { goodwillLeft, type CreditEntry } from "@enzi/domain/sales/store-credit";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input } from "@enzi/ui";
import { useRef, useState, type FormEvent } from "react";
import { toastFailure } from "@/src/shell/toast-failure";
import { useGiveGoodwill } from "./data";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Gives one customer goodwill store credit. */
export function GoodwillDialog({ customerId, entries, onOpenChange }: { customerId: string; entries: readonly CreditEntry[] | undefined; onOpenChange: (open: boolean) => void }) {
  const give = useGiveGoodwill();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const sending = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      const res = await give({ customerId, amount: amount.trim() === "" ? NaN : Number(amount), reason });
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
        <DialogTitle className="font-display text-base font-semibold">Give goodwill credit</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {entries ? `${money(goodwillLeft(entries, customerId, localToday()))} can still be given to this customer in 30 days.` : "Working out what is left."}
        </DialogDescription>
        <form onSubmit={submit} noValidate className="contents">
          <Field label="Amount (₹)" htmlFor="goodwill-amount">
            <Input id="goodwill-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Reason" htmlFor="goodwill-reason">
            <Input id="goodwill-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">Cancel</Button>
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
