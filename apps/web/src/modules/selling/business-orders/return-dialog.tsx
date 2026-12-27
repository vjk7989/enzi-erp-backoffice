"use client";

import type { BusinessOrder, Delivery } from "@enzi/domain/sales/business-order";
import type { Style } from "@enzi/domain/product/style";
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogTitle, Field, Input, toast } from "@enzi/ui";
import { useRef, useState } from "react";
import { skuLabel } from "@/src/modules/stock/styles/data";
import { toastFailure } from "@/src/shell/toast-failure";
import { money2 } from "../tax-invoices/format";
import { useGoodsBack } from "./data";

/** The lines of a delivery with pieces that have not come back, and how many those are. */
export function stillOut(delivery: Delivery): { skuId: string; qty: number }[] {
  const back = delivery.returns.flatMap((r) => r.lines);
  return delivery.lines
    .map((l) => ({ skuId: l.skuId, qty: l.qty - back.reduce((s, x) => s + (x.skuId === l.skuId ? x.qty : 0), 0) }))
    .filter((l) => l.qty > 0);
}

/** Goods of one delivery that came back: the pieces, which of them are damaged, and a note. */
export function ReturnDialog({ order, delivery, styles, onClose }: { order: BusinessOrder; delivery: Delivery; styles: Style[]; onClose: () => void }) {
  const goodsBack = useGoodsBack();
  const [out] = useState(() => stillOut(delivery));
  const [qty, setQty] = useState<Record<string, string>>({});
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const save = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const lines = out.map((l) => ({ skuId: l.skuId, qty: Number(qty[l.skuId] || 0), good: !damaged[l.skuId] })).filter((l) => l.qty !== 0);
      const res = await goodsBack(order.id, delivery.id, { lines, note });
      if (!res.ok) return setError(res.error);
      toast(`Credit note ${res.number} for ${money2(res.total)} is made.`);
      onClose();
    } catch (e) {
      toastFailure(e);
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Goods back from {delivery.id}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">A credit note is made, dated today. Good pieces go back on sale; damaged ones do not.</DialogDescription>
        {out.map((l) => (
          <div key={l.skuId} className="flex flex-col gap-2">
            <Field label={`Pieces back of ${skuLabel(l.skuId, styles)}`} htmlFor={`return-qty-${l.skuId}`} hint={`${l.qty} can come back`}>
              <Input
                id={`return-qty-${l.skuId}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={l.qty}
                value={qty[l.skuId] ?? ""}
                onChange={(e) => (setQty({ ...qty, [l.skuId]: e.target.value }), setError(""))}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={damaged[l.skuId] ?? false} onChange={(e) => (setDamaged({ ...damaged, [l.skuId]: e.target.checked }), setError(""))} />
              Damaged
            </label>
          </div>
        ))}
        <Field label="Note" htmlFor="return-note">
          <Input id="return-note" value={note} onChange={(e) => (setNote(e.target.value), setError(""))} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div>
          <Button loading={busy} onClick={() => void save()}>
            Take goods back
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
