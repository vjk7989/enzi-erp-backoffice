"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  Field,
  StatusPill,
  Textarea,
  formatDateTime,
  statusTone,
} from "@enzi/ui";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { statusLabel, type HistoryEntry } from "@enzi/domain/procurement/requisition";

/** The status in words, with its record number in mono beside it. */
export function StateLine({ status, number, children }: { status: string; number: string; children?: ReactNode }) {
  const label = statusLabel(status);
  return (
    <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
      <StatusPill tone={statusTone(label)}>{label}</StatusPill>
      <span className="font-mono text-[13px] font-semibold text-foreground">{number}</span>
      {children}
    </p>
  );
}

/** Newest first, for HistoryTimeline. */
export const timelineEntries = (history: HistoryEntry[]) =>
  [...history].reverse().map((e) => ({ at: formatDateTime(e.at), text: e.text }));

/** A destructive step that needs a written reason before it goes through. */
export function ReasonDialog({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: (reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  // Every way of closing goes through here, so a half-written reason never survives.
  const close = () => {
    setOpen(false);
    setReason("");
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">{description}</DialogDescription>
        <Field label="Your reason" htmlFor="reason-text">
          <Textarea id="reason-text" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
        </Field>
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            Keep it
          </Button>
          <Button
            variant="destructive"
            disabled={reason.trim() === ""}
            onClick={() => {
              onConfirm(reason.trim());
              close();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** What someone sees at a form or action page their role cannot use. */
export function ViewOnly({ backHref, backLabel, description = "Ask someone with the right role if it needs to change." }: { backHref: string; backLabel: string; description?: string }) {
  return (
    <EmptyState
      title="You can view this but not change it."
      description={description}
      action={
        <Button asChild variant="outline">
          <Link href={backHref}>Back to {backLabel.toLowerCase()}</Link>
        </Button>
      }
    />
  );
}
