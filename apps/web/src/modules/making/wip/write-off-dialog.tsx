"use client";

import { issuedQty } from "@enzi/domain/procurement/work-order";
import type { WriteOffInput } from "@enzi/domain/production/write-off";
import { round3 } from "@enzi/domain/stock/ledger";
import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea, formatQty } from "@enzi/ui";
import { useRef, useState } from "react";

import { useMasters } from "../../buying/masters";
import { isEnziPlace, type WipRow } from "./data";

/** Asks where the materials go back to and why; the domain checks the answers and its sentence shows under the form. */
export function WriteOffDialog({ row, onSubmit, onClose }: { row: WipRow; onSubmit: (input: WriteOffInput) => Promise<string | null>; onClose: () => void }) {
  const m = useMasters();
  const { order, po } = row;
  const places = m.locations.filter(isEnziPlace);
  const lines = (po.components ?? [])
    .filter((c) => issuedQty(po, c.materialId) > 0)
    .map((c) => ({ ...c, atFactory: round3(Math.min(issuedQty(po, c.materialId), row.onHand[c.materialId] ?? 0)) }));
  const [back, setBack] = useState<Record<string, string>>({});
  const [place, setPlace] = useState(places.some((p) => p.id === po.deliverToId) ? po.deliverToId : "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setError(null);
  };
  const typed = (id: string) => ((back[id] ?? "0").trim() === "" ? NaN : Number(back[id] ?? "0"));

  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      const problem = await onSubmit({ reason, toLocationId: place, back: lines.map((l) => ({ materialId: l.materialId, qty: typed(l.materialId) })) });
      if (problem) setError(problem);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Write off {order.number}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">What is at the factory goes back to stock or is written off.</DialogDescription>
        {lines.map((l) => {
          const name = m.material(l.materialId)?.name ?? l.materialId;
          const written = round3(l.atFactory - typed(l.materialId));
          return (
            <div key={l.materialId} className="flex flex-col gap-1">
              <p className="text-sm">
                {name} at the factory: {formatQty(l.atFactory, l.uom)}
              </p>
              <Field label={`Back to stock (${l.uom})`} htmlFor={`wo-back-${l.materialId}`}>
                <Input id={`wo-back-${l.materialId}`} inputMode="decimal" value={back[l.materialId] ?? "0"} onChange={(e) => {
                    setBack((b) => ({ ...b, [l.materialId]: e.target.value }));
                    setError(null);
                  }} />
              </Field>
              <p className="text-sm text-muted-foreground" data-numeric>
                Written off: {Number.isFinite(written) ? formatQty(written, l.uom) : "—"}
              </p>
            </div>
          );
        })}
        <Field label="Back to" htmlFor="wo-place">
          <Select value={place} onValueChange={edit(setPlace)}>
            <SelectTrigger id="wo-place" aria-label="Back to">
              <SelectValue placeholder="Pick a place" />
            </SelectTrigger>
            <SelectContent>
              {places.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Why is it written off?" htmlFor="wo-reason">
          <Textarea id="wo-reason" value={reason} onChange={(e) => edit(setReason)(e.target.value)} />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void submit()} loading={saving}>
            Write off
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
