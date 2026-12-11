"use client";

import { accountedFor, missingQty, type ResolutionLine, type Transfer } from "@enzi/domain/stock/transfer";
import { Button, Field, Input, Sheet, SheetContent, SheetDescription, SheetTitle, Textarea } from "@enzi/ui";
import { useState } from "react";

const KINDS = [
  { key: "found", label: "Found" },
  { key: "claimed", label: "Claim from the courier" },
  { key: "writtenOff", label: "Write off" },
] as const;

type Draft = Record<string, Record<(typeof KINDS)[number]["key"], string>>;

/** Console p13: every missing piece is found, claimed from the courier, or written off with a reason. */
export function ResolveSheet({
  transfer,
  open,
  onOpenChange,
  skuName,
  onResolve,
  busy,
}: {
  transfer: Transfer;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  skuName: (skuId: string) => string;
  onResolve: (lines: ResolutionLine[], reason: string) => void;
  busy: boolean;
}) {
  const short = transfer.lines.filter((l) => missingQty(l) > 0);
  const [draft, setDraft] = useState<Draft>({});
  const [reason, setReason] = useState("");
  const num = (sku: string, k: (typeof KINDS)[number]["key"]) => Math.max(0, Number(draft[sku]?.[k] || 0)) || 0;
  const lines: ResolutionLine[] = short.map((l) => ({ skuId: l.skuId, found: num(l.skuId, "found"), claimed: num(l.skuId, "claimed"), writtenOff: num(l.skuId, "writtenOff") }));
  const { done, of } = accountedFor(transfer, lines);
  const complete = done === of && lines.every((r, i) => r.found + r.claimed + r.writtenOff === missingQty(short[i]));
  const writeOff = lines.some((r) => r.writtenOff > 0);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetTitle>Resolve the difference</SheetTitle>
        <SheetDescription>
          {transfer.number} arrived short. Account for every missing piece: found, claimed from the courier, or written off.
        </SheetDescription>
        <p role="status" className="text-sm font-semibold" data-numeric>
          {done} of {of} pieces accounted for
        </p>
        {short.map((l) => (
          <fieldset key={l.skuId} className="flex flex-col gap-2 border-0 p-0">
            <legend className="text-sm font-medium">
              {skuName(l.skuId)} <span className="text-muted-foreground">· {missingQty(l)} missing</span>
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {KINDS.map((k) => (
                <Field key={k.key} label={k.label} htmlFor={`rs-${l.skuId}-${k.key}`}>
                  <Input
                    id={`rs-${l.skuId}-${k.key}`}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={draft[l.skuId]?.[k.key] ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, [l.skuId]: { ...(d[l.skuId] ?? { found: "", claimed: "", writtenOff: "" }), [k.key]: e.target.value } }))}
                  />
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        <Field label="Reason for the write-off" htmlFor="rs-reason" hint={writeOff ? "Needed because some pieces are written off." : "Only needed when pieces are written off."}>
          <Textarea id="rs-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Button disabled={!complete || (writeOff && reason.trim() === "")} loading={busy} onClick={() => onResolve(lines, reason)}>
          Resolve the difference
        </Button>
      </SheetContent>
    </Sheet>
  );
}
