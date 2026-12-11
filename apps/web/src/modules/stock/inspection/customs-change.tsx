"use client";

import { can } from "@enzi/domain/access";
import { Button, Input, toast } from "@enzi/ui";
import { useState } from "react";
import { useSession } from "@/src/data/session";
import { useCustomsChange } from "./data";

interface Props {
  skuId: string;
  locationId: string;
  country: string;
  state: Parameters<ReturnType<typeof useCustomsChange>>[0]["state"];
  /** Pieces ENZI Singapore owns here in this state. */
  max: number;
  receiptId?: string;
}

/** "Change owner at customs": moves a chosen number of pieces from ENZI Singapore to ENZI India. Head office only. */
export function CustomsChange({ skuId, locationId, country, state, max, receiptId }: Props) {
  const { user } = useSession();
  const change = useCustomsChange();
  const [qty, setQty] = useState(String(max));
  const [busy, setBusy] = useState(false);
  if (!can(user, "stock.adjust") || country !== "India" || state !== "ready") return null;
  const n = Number(qty);
  const whole = Number.isInteger(n);
  const run = async () => {
    setBusy(true);
    const err = await change({ skuId, locationId, country, state, qty: n, receiptId });
    setBusy(false);
    toast(err ?? `${n} pieces now belong to ENZI India.`);
  };
  return (
    <span className="flex items-center gap-2">
      <Input aria-label={`Pieces to change owner, ${skuId} ${state}`} className="w-20" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
      <Button size="sm" variant="outline" loading={busy} disabled={!(whole && n > 0 && n <= max)} onClick={() => void run()}>
        Change owner at customs
      </Button>
    </span>
  );
}
