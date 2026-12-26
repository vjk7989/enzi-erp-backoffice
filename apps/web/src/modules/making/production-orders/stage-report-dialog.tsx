"use client";

import { LATE_REASONS, LATE_REASON_LABELS, type LateReason } from "@enzi/domain/procurement/purchase-order";
import { stageDone, type ProductionOrder, type Stage, type StageReportInput } from "@enzi/domain/production/order";
import { stageLabel, stagesOf } from "@enzi/domain/production/stages";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  FieldError,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@enzi/ui";
import { useState } from "react";

const whole = (v: string) => (v.trim() === "" ? NaN : Number(v));

/** Asks for one stage report. The domain checks the numbers; its message (from `onSubmit`) shows under the form. */
export function StageReportDialog({
  order,
  today,
  onSubmit,
  onClose,
}: {
  order: ProductionOrder;
  today: string;
  /** Returns a problem to show, or null when saved. */
  onSubmit: (input: StageReportInput) => Promise<string | null>;
  onClose: () => void;
}) {
  const names = stagesOf(order).map((s) => s.name);
  const open = names.filter((s) => !stageDone(order, s));
  const [stage, setStage] = useState<Stage>(open[0] ?? names[0] ?? "cut");
  const [on, setOn] = useState(today);
  const [qtyIn, setIn] = useState("");
  const [good, setGood] = useState("");
  const [rejected, setRejected] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
  };

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const problem = await onSubmit({ stage, on, in: whole(qtyIn), good: whole(good), rejected: whole(rejected), done });
      if (problem) setError(problem);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Report progress</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">What the factory told us for {order.number}. Reports are never edited afterwards.</DialogDescription>
        <Field label="Stage" htmlFor="rep-stage">
          <Select value={stage} onValueChange={edit((v: string) => setStage(v as Stage))}>
            <SelectTrigger id="rep-stage" aria-label="Stage">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {names.map((s) => (
                <SelectItem key={s} value={s}>
                  {stageLabel(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Day" htmlFor="rep-on">
          <Input id="rep-on" type="date" max={today} value={on} onChange={(e) => edit(setOn)(e.target.value)} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="In" htmlFor="rep-in">
            <Input id="rep-in" inputMode="numeric" value={qtyIn} onChange={(e) => edit(setIn)(e.target.value)} />
          </Field>
          <Field label="Good" htmlFor="rep-good">
            <Input id="rep-good" inputMode="numeric" value={good} onChange={(e) => edit(setGood)(e.target.value)} />
          </Field>
          <Field label="Rejected" htmlFor="rep-rejected">
            <Input id="rep-rejected" inputMode="numeric" value={rejected} onChange={(e) => edit(setRejected)(e.target.value)} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={done} onChange={(e) => edit(setDone)(e.target.checked)} />
          This stage is done
        </label>
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Not now</Button>
          </DialogClose>
          <Button onClick={() => void submit()} loading={saving}>
            Save report
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Asks why a stage is late; the note is required for "Other". The domain has the last word. */
export function StageLateDialog({
  title,
  newDate,
  onSubmit,
  onClose,
}: {
  title: string;
  /** Also asks for a new finish date, not before `min`. */
  newDate?: { min: string };
  /** Returns a problem to show, or null when saved. `exFactory` is empty unless `newDate` asks for it. */
  onSubmit: (input: { exFactory: string; reason: LateReason["reason"]; note?: string }) => Promise<string | null>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<LateReason["reason"] | "">("");
  const [note, setNote] = useState("");
  const [exFactory, setExFactory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    if (newDate && !exFactory) return setError("Give the new finish date.");
    if (!reason) return setError("Pick the reason first.");
    if (reason === "other" && !note.trim()) return setError("Say what the reason is when you choose Other.");
    setSaving(true);
    try {
      const problem = await onSubmit({ exFactory, reason, note: note.trim() || undefined });
      if (problem) setError(problem);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {newDate ? "The first date stays for the factory scorecard." : "Why is it late? The sourcing lead sees it."}
        </DialogDescription>
        {newDate ? (
          <Field label="New finish date" htmlFor="new-finish-date">
            <Input
              id="new-finish-date"
              type="date"
              min={newDate.min}
              value={exFactory}
              onChange={(e) => {
                setExFactory(e.target.value);
                setError(null);
              }}
            />
          </Field>
        ) : null}
        <Field label="Reason" htmlFor="stage-late-reason">
          <Select
            value={reason}
            onValueChange={(v) => {
              setReason(v as LateReason["reason"]);
              setError(null);
            }}
          >
            <SelectTrigger id="stage-late-reason" aria-label="Reason">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {LATE_REASONS.map((r) => (
                <SelectItem key={r} value={r}>
                  {LATE_REASON_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={reason === "other" ? "Note (required)" : "Note"} htmlFor="stage-late-note">
          <Textarea
            id="stage-late-note"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setError(null);
            }}
          />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Not now</Button>
          </DialogClose>
          <Button onClick={() => void submit()} loading={saving}>
            {newDate ? "Save date" : "Save reason"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
