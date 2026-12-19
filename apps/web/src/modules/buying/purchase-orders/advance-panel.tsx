"use client";

import { useSession } from "@/src/data/session";
import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { advanceDue, advanceMoney, advancePct } from "@enzi/domain/finance/supplier-advance";
import { round2, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { Button, Card, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { advanceHooks, recordAdvance } from "../../money/advances/data";
import { fxRepo } from "../masters";

/** What the order's terms ask as an advance, what is paid and what is left; finance and the founder record a payment. */
export function AdvancePanel({ po }: { po: PurchaseOrder }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const { data } = advanceHooks.useList({ pageSize: 10_000, filters: { poId: po.id } });
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(localToday());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const pct = advancePct(po.paymentTerms);
  if (pct === 0) return null;
  const due = advanceDue(po);
  const mine = data?.items ?? [];
  const paid = round2(mine.filter((a) => a.status !== "refunded").reduce((s, a) => s + a.amount, 0));
  const left = Math.max(0, round2(due - paid));
  const c = po.currency;

  const submit = async () => {
    setSaving(true);
    try {
      const rates = (await fxRepo.list({ pageSize: 10_000 })).items;
      const r = await recordAdvance({ poId: po.id, amount: Number(amount), paidOn }, rates, { user, at: new Date().toISOString() });
      if (!r.ok) return setError(r.error);
      toast(r.journalNumber ? `${r.advance.number} recorded and posted as ${r.journalNumber}.` : `${r.advance.number} recorded. Its month is closed, so it is not in the books yet.`);
      await qc.invalidateQueries({ queryKey: ["money-supplier-advances"] });
      setOpen(false);
      setAmount("");
      setError(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="gap-1 px-5 py-4" aria-label="Advance">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] text-muted-foreground">Advance</h3>
        {can(user, "payment.prepare") ? (
          <Button variant="outline" onClick={() => setOpen(true)}>
            Record an advance
          </Button>
        ) : null}
      </div>
      <p className="font-display text-base font-semibold">
        {pct}% advance · {advanceMoney(due, c)}
      </p>
      <p className="text-xs text-muted-foreground">
        paid {advanceMoney(paid, c)} · left {advanceMoney(left, c)}
      </p>
      {mine.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-[13px]">
          {mine.map((a) => (
            <li key={a.id}>
              <span className="font-mono">{a.number}</span> · {advanceMoney(a.amount, c)} · {a.paidOn}
            </li>
          ))}
        </ul>
      ) : null}
      {open ? (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent>
            <DialogTitle className="font-display text-base font-semibold">Record an advance</DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Paid to the supplier on {po.number}. It is posted in the books at the rate of the payment date.
            </DialogDescription>
            <Field label={`Amount paid (${c})`} htmlFor="adv-amount" error={error}>
              <Input id="adv-amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setError(null); }} />
            </Field>
            <Field label="Paid on" htmlFor="adv-date">
              <Input id="adv-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button variant="outline">Cancel</Button>
              </DialogClose>
              <Button disabled={saving} onClick={() => void submit()}>
                Record the advance
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}
