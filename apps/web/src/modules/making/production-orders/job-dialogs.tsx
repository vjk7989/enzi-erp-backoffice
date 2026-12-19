"use client";

import type { ProductionOrder } from "@enzi/domain/production/order";
import { lastJobRate, type SendInput } from "@enzi/domain/production/stage-jobs";
import { stageLabel, type StageJob } from "@enzi/domain/production/stages";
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

export type JobberOption = { id: string; name: string };

const whole = (v: string) => (v.trim() === "" ? NaN : Number(v));

function useSaving(onSubmit: () => Promise<string | null>) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const problem = await onSubmit();
      if (problem) setError(problem);
    } finally {
      setSaving(false);
    }
  };
  return { error, setError, saving, submit };
}

/** Asks which jobber gets how many pieces, at what rate. The domain checks them; its message shows under the form. */
export function SendJobDialog({
  stage,
  ready,
  jobbers,
  orders,
  today,
  onSubmit,
  onClose,
}: {
  stage: string;
  ready: number;
  jobbers: readonly JobberOption[];
  orders: readonly Pick<ProductionOrder, "jobs">[];
  today: string;
  /** Returns a problem to show, or null when saved. */
  onSubmit: (input: SendInput) => Promise<string | null>;
  onClose: () => void;
}) {
  const [jobberId, setJobberId] = useState("");
  const [qty, setQty] = useState(String(ready));
  const [rate, setRate] = useState("");
  const [on, setOn] = useState(today);
  const s = useSaving(() => onSubmit({ stage, jobberId, qty: whole(qty), rate: whole(rate), on }));
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    s.setError(null);
  };
  const pick = (id: string) => {
    edit(setJobberId)(id);
    const last = lastJobRate(orders, id, stage);
    setRate(last === undefined ? "" : String(last));
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Send {stage} pieces</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Ready: {ready.toLocaleString("en-IN")}</DialogDescription>
        <Field label="Jobber" htmlFor="js-jobber">
          <Select value={jobberId} onValueChange={pick}>
            <SelectTrigger id="js-jobber" aria-label="Jobber">
              <SelectValue placeholder="Pick one" />
            </SelectTrigger>
            <SelectContent>
              {jobbers.map((j) => (
                <SelectItem key={j.id} value={j.id}>
                  {j.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Pieces to send" htmlFor="js-qty">
          <Input id="js-qty" inputMode="numeric" value={qty} onChange={(e) => edit(setQty)(e.target.value)} />
        </Field>
        <Field label="Rate per piece (₹)" htmlFor="js-rate">
          <Input id="js-rate" inputMode="decimal" value={rate} onChange={(e) => edit(setRate)(e.target.value)} />
        </Field>
        <Field label="Sent on" htmlFor="js-on">
          <Input id="js-on" type="date" max={today} value={on} onChange={(e) => edit(setOn)(e.target.value)} />
        </Field>
        {s.error ? <FieldError>{s.error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void s.submit()} loading={s.saving}>
            Send
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export type ReceiveChoice =
  | { kind: "receive"; good: number; rejected: number; on: string; done: boolean }
  | { kind: "close"; good: number; rejected: number; on: string; reason: string };

/** Asks what came back on one job, or closes it short. The domain checks the numbers. */
export function ReceiveJobDialog({
  job,
  today,
  onSubmit,
  onClose,
}: {
  job: StageJob;
  today: string;
  /** Returns a problem to show, or null when saved. */
  onSubmit: (input: ReceiveChoice) => Promise<string | null>;
  onClose: () => void;
}) {
  const [good, setGood] = useState("");
  const [rej, setRej] = useState("");
  const [on, setOn] = useState(today);
  const [done, setDone] = useState(false);
  const [close, setClose] = useState(false);
  const [reason, setReason] = useState("");
  const count = (v: string) => (v.trim() === "" ? 0 : Number(v));
  const s = useSaving(() =>
    onSubmit(close ? { kind: "close", good: count(good), rejected: count(rej), on, reason } : { kind: "receive", good: count(good), rejected: count(rej), on, done }),
  );
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    s.setError(null);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Receive {job.challan}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">What the jobber sent back for {job.challan}.</DialogDescription>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Good pieces" htmlFor="jr-good">
            <Input id="jr-good" inputMode="numeric" value={good} onChange={(e) => edit(setGood)(e.target.value)} />
          </Field>
          <Field label="Rejected pieces" htmlFor="jr-rej">
            <Input id="jr-rej" inputMode="numeric" value={rej} onChange={(e) => edit(setRej)(e.target.value)} />
          </Field>
        </div>
        <Field label="Received on" htmlFor="jr-on">
          <Input id="jr-on" type="date" max={today} value={on} onChange={(e) => edit(setOn)(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input id="jr-done" type="checkbox" checked={done} onChange={(e) => edit(setDone)(e.target.checked)} />
          {stageLabel(job.stage)} is done
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input id="jr-close" type="checkbox" checked={close} onChange={(e) => edit(setClose)(e.target.checked)} />
          Close this job; pieces not received are lost
        </label>
        {close ? (
          <Field label="Why are pieces missing?" htmlFor="jr-reason">
            <Textarea id="jr-reason" value={reason} onChange={(e) => edit(setReason)(e.target.value)} />
          </Field>
        ) : null}
        {s.error ? <FieldError>{s.error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void s.submit()} loading={s.saving}>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
