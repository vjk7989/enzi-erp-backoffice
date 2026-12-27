"use client";

import { policy } from "@enzi/domain/policy";
import { fabricScore, overFabricLimit } from "@enzi/domain/stock/fabric-score";
import type { RollRow } from "@enzi/domain/stock/roll";
import { Button, Card, CardContent, Dialog, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, toast } from "@enzi/ui";
import { useRef, useState, type FormEvent } from "react";
import { useRollCheck } from "./data";

const toNumber = (text: string) => (text.trim() === "" ? NaN : Number(text));

/** The 4-point check of one roll: the score and the advice show while typing (E32.4). */
export function FabricCheck({ roll }: { roll: RollRow }) {
  const record = useRollCheck();
  const busy = useRef(false);
  const [points, setPoints] = useState(String(roll.check?.points ?? ""));
  // the metres the receipt measured, even when the roll is kept in kilos; never a converted figure
  const measured = roll.measured ?? { qty: roll.received, uom: roll.uom };
  const [length, setLength] = useState(String(roll.check?.lengthM ?? (measured.uom === "m" ? measured.qty : "")));
  const [width, setWidth] = useState(String(roll.check?.widthCm ?? ""));
  const [error, setError] = useState("");

  const input = { points: toNumber(points), lengthM: toNumber(length), widthCm: toNumber(width) };
  const result = fabricScore(input.points, input.lengthM, input.widthCm);
  const typed = [points, length, width].every((v) => v.trim() !== "");

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try {
      const problem = await record(roll, input);
      setError(problem ?? "");
      if (!problem) toast(`The check of roll ${roll.code} is saved.`);
    } finally {
      busy.current = false;
    }
  };

  const fields = [
    { id: "check-points", label: "Points", value: points, set: setPoints },
    { id: "check-length", label: "Length (m)", value: length, set: setLength },
    { id: "check-width", label: "Width (cm)", value: width, set: setWidth },
  ];

  return (
    <Card>
      <CardContent className="pt-6">
        <h2 className="mb-2 font-display text-base font-semibold">4-point check</h2>
        <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            {fields.map((f) => (
              <Field key={f.id} label={f.label} htmlFor={f.id}>
                <Input id={f.id} inputMode="decimal" value={f.value} onChange={(e) => (f.set(e.target.value), setError(""))} />
              </Field>
            ))}
          </div>
          <p className="text-sm" aria-live="polite">
            {!typed
              ? "Enter the points, length and width to see the score."
              : "error" in result
                ? result.error
                : `${result.score.toFixed(2)} points per 100 m². ${overFabricLimit(result) ? "Over" : "Within"} the limit of ${policy("quality.fabricPointsLimit")}: ${overFabricLimit(result) ? "reject" : "pass"} is suggested.`}
          </p>
          {error && <FieldError>{error}</FieldError>}
          <div>
            <Button type="submit" variant="outline">
              Save check
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Asks for the note a pass over the limit needs (R5). `onSave` returns a sentence when nothing was saved. */
export function PassNoteDialog({ title, rolls, onSave, onClose }: { title: string; rolls: readonly RollRow[]; onSave: (note: string) => Promise<string | undefined>; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const problem = await onSave(note).catch(() => "The decision could not be saved. Try again.");
    setBusy(false);
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{title}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          Over the limit of {policy("quality.fabricPointsLimit")} points per 100 m²:{" "}
          {rolls.map((r) => `roll ${r.code} (${r.check?.score.toFixed(2)})`).join(", ")}. Say why it is passed.
        </DialogDescription>
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Field label="Note" htmlFor="pass-note">
            <Input id="pass-note" value={note} onChange={(e) => (setNote(e.target.value), setError(""))} />
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Pass
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
