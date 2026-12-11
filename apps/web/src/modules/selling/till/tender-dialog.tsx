"use client";

import { LOYALTY_RULES } from "@enzi/domain/sales/customer";
import type { TenderMethod } from "@enzi/domain/sales/till";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input } from "@enzi/ui";
import { useState } from "react";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

export type Tenders = { method: TenderMethod; amount: number }[];

/** How the customer pays: card (demo approval), cash with change, store credit and points. Points and credit only when the customer has them. */
export function TenderDialog({
  open,
  onOpenChange,
  total,
  availablePoints,
  availableCredit,
  onComplete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  total: number;
  /** Undefined when there is no member to pay with points. */
  availablePoints: number | undefined;
  availableCredit: number | undefined;
  /** Resolves to an error sentence, or nothing when the sale went through. */
  onComplete: (tenders: Tenders) => Promise<string | undefined>;
}) {
  const [text, setText] = useState({ cash: "", card: "", credit: "", points: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof text) => (e: React.ChangeEvent<HTMLInputElement>) => setText({ ...text, [k]: e.target.value });

  const n = (s: string) => (s.trim() === "" ? 0 : Number(s));
  const cash = n(text.cash);
  const card = n(text.card);
  const credit = n(text.credit);
  const points = n(text.points);
  const pointsValue = r2(points * LOYALTY_RULES.pointValue);
  const paid = r2(cash + card + credit + pointsValue);
  const left = r2(total - paid);
  const change = left < 0 ? r2(-left) : 0;
  const valid = [cash, card, credit, points].every((x) => Number.isFinite(x) && x >= 0);

  const submit = async () => {
    const tenders: Tenders = [
      { method: "cash" as const, amount: cash },
      { method: "card" as const, amount: card },
      { method: "store-credit" as const, amount: credit },
      { method: "points" as const, amount: pointsValue },
    ].filter((t) => t.amount > 0);
    setBusy(true);
    try {
      const failed = await onComplete(tenders);
      if (failed) setError(failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Take payment</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Total to pay {money(total)}</DialogDescription>
        <Field label="Cash received (₹)" htmlFor="tender-cash">
          <Input id="tender-cash" inputMode="decimal" value={text.cash} onChange={set("cash")} />
        </Field>
        <Field label="Card (₹)" htmlFor="tender-card" hint="Approved (demo): no card machine is connected.">
          <Input id="tender-card" inputMode="decimal" value={text.card} onChange={set("card")} />
        </Field>
        {availableCredit !== undefined && (
          <Field label="Store credit (₹)" htmlFor="tender-credit" hint={`Available ${money(availableCredit)}`}>
            <Input id="tender-credit" inputMode="decimal" value={text.credit} onChange={set("credit")} />
          </Field>
        )}
        {availablePoints !== undefined && (
          <Field label="Points to use" htmlFor="tender-points" hint={`Available ${availablePoints} points`}>
            <Input id="tender-points" inputMode="numeric" value={text.points} onChange={set("points")} />
          </Field>
        )}
        <p role="status" className="text-sm font-medium">
          {left > 0 ? `Still to pay ${money(left)}` : change > 0 ? `Change to give ${money(change)}` : "Paid in full"}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Back to the till</Button>
          </DialogClose>
          <Button loading={busy} disabled={!valid || left > 0} onClick={submit}>
            Complete sale
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
