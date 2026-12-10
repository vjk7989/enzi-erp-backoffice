"use client";

import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "@enzi/ui";
import { CANCEL_REASONS, CANCEL_REASON_LABELS, cancelProblem, type CancelInput, type CancelReason } from "@enzi/domain/procurement/purchase-order";
import { useState } from "react";

/** Asks why an order is cancelled. `rest` is the part-received case, where only what is still pending is cancelled. */
export function CancelOrderDialog({ rest, description, onConfirm, onClose }: { rest: boolean; description: string; onConfirm: (input: CancelInput) => void; onClose: () => void }) {
  const [reason, setReason] = useState<CancelReason | "">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const label = rest ? "Cancel the remainder" : "Cancel the order";

  const submit = () => {
    const input = { reason: reason || undefined, note };
    const problem = cancelProblem(input);
    if (problem || !reason) return setError(problem);
    onConfirm({ reason, note: note.trim() || undefined });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{rest ? "Cancel the rest of the order" : "Cancel order"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
        <Field label="Reason" htmlFor="cancel-reason" error={reason ? null : error}>
          <Select value={reason} onValueChange={(v) => { setReason(v as CancelReason); setError(null); }}>
            <SelectTrigger id="cancel-reason" aria-label="Reason">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {CANCEL_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {CANCEL_REASON_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={reason === "other" ? "Note (required)" : "Note"} htmlFor="cancel-note" error={reason ? error : null}>
          <Textarea id="cancel-note" value={note} onChange={(e) => { setNote(e.target.value); setError(null); }} />
        </Field>
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Keep the order</Button>
          </DialogClose>
          <Button variant="destructive" onClick={submit}>
            {label}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
