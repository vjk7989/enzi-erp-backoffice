"use client";

import { expectedAmounts, TENDER_METHODS, type Amounts } from "@enzi/domain/sales/till";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Input } from "@enzi/ui";
import { useState } from "react";
import { CashMoves } from "./cash-dialog";
import { ALL, METHOD_LABEL, saleHooks, useCloseSession, type SessionRow } from "./data";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** End of day: Expected / Counted / Difference per payment method, then close and send to head office. */
export function CloseDialog({ session, onOpenChange, onClosed }: { session: SessionRow; onOpenChange: (open: boolean) => void; onClosed?: () => void }) {
  const close = useCloseSession();
  const { data: sales } = saleHooks.useList(ALL);
  const [text, setText] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const expected = expectedAmounts(session, sales?.items ?? []);
  /** UPI is settled by the bank: shown as expected only. */
  const counted = Object.fromEntries(TENDER_METHODS.map((m) => [m, m === "upi" ? expected.upi : (text[m] ?? "").trim() === "" ? NaN : Number(text[m])])) as Amounts;
  const diff = (m: (typeof TENDER_METHODS)[number]) => r2(counted[m] - expected[m]);
  const filled = TENDER_METHODS.every((m) => Number.isFinite(counted[m]));
  const off = filled && TENDER_METHODS.some((m) => diff(m) !== 0);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await close(session.id, counted, reason);
      if (res.ok) {
        setError("");
        onClosed?.();
        onOpenChange(false);
      } else setError(res.error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Close the till</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Count each method and enter what you counted.</DialogDescription>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-y border-border text-left">
              <th className="px-2 py-1.5">Method</th>
              <th className="px-2 py-1.5 text-right">Expected</th>
              <th className="px-2 py-1.5 text-right">Counted</th>
              <th className="px-2 py-1.5 text-right">Difference</th>
            </tr>
          </thead>
          <tbody>
            {TENDER_METHODS.map((m) => (
              <tr key={m} className="border-b border-border">
                <td className="px-2 py-1.5">{METHOD_LABEL[m]}</td>
                <td className="px-2 py-1.5 text-right">{money(expected[m])}</td>
                <td className="px-2 py-1.5 text-right">
                  {m === "upi" ? "-" : <Input aria-label={`Counted ${METHOD_LABEL[m].toLowerCase()}`} inputMode="decimal" value={text[m] ?? ""} onChange={(e) => setText({ ...text, [m]: e.target.value })} />}
                </td>
                <td className="px-2 py-1.5 text-right">{m === "upi" ? "-" : Number.isFinite(counted[m]) ? money(diff(m)) : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <CashMoves moves={session.cashMoves} />
        {off && (
          <Field label="Reason for the difference" htmlFor="close-reason">
            <Input id="close-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Back to the till</Button>
          </DialogClose>
          <Button loading={busy} disabled={!filled} onClick={submit}>
            Close and send to head office
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
