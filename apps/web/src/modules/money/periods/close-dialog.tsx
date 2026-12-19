"use client";

import type { Period } from "@enzi/domain/finance/calendar";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger, Field, Textarea, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useActor } from "../../buying/requisitions/ctx";
import { reopenPeriod } from "./data";

/** Reopens a closed period (founder only): needs a reason, which goes in the history. */
export function ReopenDialog({ period }: { period: Period }) {
  const { ctx } = useActor();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const show = (next: boolean) => {
    setOpen(next);
    setReason("");
    setError("");
  };
  const confirm = async () => {
    setBusy(true);
    try {
      const r = await reopenPeriod(period.id, reason, ctx());
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries();
      toast(`${period.id} is open again.`);
      show(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Reopen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Reopen {period.id}?</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">The reason is kept in the period history.</DialogDescription>
        <Field label="Your reason" htmlFor="reopen-reason">
          <Textarea id="reopen-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={() => show(false)}>
            Keep it closed
          </Button>
          <Button loading={busy} disabled={reason.trim() === ""} onClick={() => void confirm()}>
            Reopen period
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
