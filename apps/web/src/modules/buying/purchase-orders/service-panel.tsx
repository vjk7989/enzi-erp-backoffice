"use client";

import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input } from "@enzi/ui";
import { lineRemaining, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { useRef, useState } from "react";
import { materialLabel } from "./format";
import type { useMasters } from "../masters";

type Masters = ReturnType<typeof useMasters>;

/** One row per line: what was ordered and done so far, and how much is done now (it starts at what remains). */
export function ConfirmDoneDialog({
  po,
  m,
  onConfirm,
  onClose,
}: {
  po: PurchaseOrder;
  m: Masters;
  onConfirm: (done: { lineId: string; qty: number }[], note: string) => Promise<void>;
  onClose: () => void;
}) {
  const [qty, setQty] = useState<string[]>(() => po.lines.map((l) => String(lineRemaining(l))));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const submit = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await onConfirm(po.lines.map((l, i) => ({ lineId: l.id, qty: qty[i]!.trim() === "" ? 0 : Number(qty[i]) })), note);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not save. Try again.");
      busy.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Confirm done</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Say how much of the work is done now. A part is fine.</DialogDescription>
        {po.lines.map((l, i) => (
          <Field key={l.id} label={`${materialLabel(m.material(l.materialId))}. Ordered ${l.qty} · done so far ${l.receivedQty}`} htmlFor={`done-qty-${i}`}>
            <Input id={`done-qty-${i}`} inputMode="decimal" value={qty[i]} onChange={(e) => { setQty((s) => s.map((x, j) => (j === i ? e.target.value : x))); setError(null); }} />
          </Field>
        ))}
        <Field label="Note" htmlFor="done-note">
          <Input id="done-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void submit()}>Confirm done</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
