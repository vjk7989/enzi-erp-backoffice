"use client";

import type { Movement } from "@enzi/domain/stock/ledger";
import { reasonsFor, type DecisionReason } from "@enzi/domain/stock/receipt-stock";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, formatDate } from "@enzi/ui";
import { useState, type FormEvent } from "react";
import { ALL, defectTypeHooks } from "../../making/defects/data";

/** Asks what is wrong before goods are held or rejected. `onSave` returns a sentence when nothing was saved. */
export function DefectDialog({ title, onSave, onClose }: { title: string; onSave: (why: DecisionReason) => Promise<string | undefined>; onClose: () => void }) {
  const { data } = defectTypeHooks.useList(ALL);
  const [defectTypeId, setDefectTypeId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const types = (data?.items ?? []).filter((t) => t.active).sort((a, b) => a.name.localeCompare(b.name));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const problem = await onSave({ defectTypeId: defectTypeId || undefined, note }).catch(() => "The decision could not be saved. Try again.");
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Say what is wrong. The reason shows until the goods are decided.</DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Defect type" htmlFor="decision-type">
            <Select value={defectTypeId} onValueChange={(v) => (setDefectTypeId(v), setError(""))}>
              <SelectTrigger id="decision-type">
                <SelectValue placeholder="Pick one" />
              </SelectTrigger>
              <SelectContent>
                {types.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Note (optional)" htmlFor="decision-note">
            <Input id="decision-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "On hold: Shade difference, since 12 Dec, Meera": why these goods are held or rejected, one line per reason with its pieces when there are several. */
export function ReasonLine({ movements, ...key }: { movements: readonly Movement[] } & Parameters<typeof reasonsFor>[1]) {
  const { data } = defectTypeHooks.useList(ALL);
  if (!data) return null;
  const reasons = reasonsFor(movements, key);
  const text = (why: (typeof reasons)[number] | undefined) => {
    const count = why && reasons.length > 1 ? ` (${why.qty})` : "";
    const type = data.items.find((t) => t.id === why?.defectTypeId);
    return why && type
      ? `${key.state === "held" ? "On hold" : "Rejected"}: ${type.name}${count}, since ${formatDate(why.at)}, ${why.by.split(" ")[0]}${why.note ? ` · ${why.note}` : ""}`
      : `No reason recorded${count}`;
  };
  return (reasons.length ? reasons : [undefined]).map((why) => (
    <span key={why?.defectTypeId ?? ""} className="block text-xs text-muted-foreground">
      {text(why)}
    </span>
  ));
}
