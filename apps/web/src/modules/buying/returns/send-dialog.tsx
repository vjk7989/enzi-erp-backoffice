"use client";

import { lineInStock, sendRows, type ReturnNote, type SendRow } from "@enzi/domain/procurement/return-note";
import { skusOf } from "@enzi/domain/product/style";
import { isMaterialSku, round3 } from "@enzi/domain/stock/ledger";
import { Button, DataTable, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { MOVEMENTS_KEY, useMovements } from "@/src/modules/stock/ledger/data";
import { STATE_LABEL } from "@/src/modules/stock/overview/views";
import { ALL as ALL_STYLES, stylesHooks } from "@/src/modules/stock/styles/data";
import { useMasters } from "../masters";
import { poHooks } from "../purchase-orders/data";
import type { Columns } from "../purchase-orders/ui";
import { receiptHooks } from "../receipts/data";
import { useActor } from "../requisitions/ctx";
import { ALL_ROWS, clearedRefusal, returnHooks, sendReturnNow, skuIdsOfLines } from "./data";

type Line = SendRow & { item: string; size: string; typed: string; label: string; set: (value: string) => void };

// Stable, so a box keeps its focus while the figures change.
const column = (id: string, header: string, value: (l: Line) => string | number, numeric = false): Columns<Line>[number] => ({
  id,
  header,
  accessorFn: value,
  enableSorting: false,
  meta: { numeric },
});
const COLUMNS: Columns<Line> = [
  column("item", "Item", (l) => l.item),
  column("size", "Size", (l) => l.size),
  column("state", "State", (l) => STATE_LABEL[l.state]),
  column("bin", "Bin", (l) => l.binId ?? ""),
  column("roll", "Roll", (l) => l.lotId ?? ""),
  column("have", "Have", (l) => l.have, true),
  {
    id: "send",
    header: "Send",
    enableSorting: false,
    cell: ({ row }) => <Input aria-label={row.original.label} className="w-20" inputMode="decimal" value={row.original.typed} onChange={(e) => row.original.set(e.target.value)} />,
  },
];

/** Picks which stock leaves for the supplier, then sends the goods return. */
export function SendDialog({ note, onClose }: { note: ReturnNote; onClose: () => void }) {
  const m = useMasters();
  const qc = useQueryClient();
  const { ctx } = useActor();
  const { data: po } = poHooks.useOne(note.poId);
  const { data: allReceipts } = receiptHooks.useList({ pageSize: 10_000 });
  const { data: movements } = useMovements();
  const { data: returns } = returnHooks.useList(ALL_ROWS);
  const { data: styles } = stylesHooks.useList(ALL_STYLES);
  const [chosen, setChosen] = useState("");
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const skus = useMemo(() => new Map((styles?.items ?? []).flatMap((s) => skusOf(s).map((k) => [k.id, { item: `${s.name} · ${k.colour.name}`, size: k.size }] as const))), [styles]);

  const receipts = allReceipts?.items.filter((r) => r.poId === note.poId) ?? [];
  const receipt = receipts.find((r) => r.id === note.receiptId);
  const ready = !m.loading && po && movements && returns && styles && allReceipts;
  const skuIds = skuIdsOfLines(note.lines, m.materials);
  const rowsAt = (locationId: string) => (ready ? sendRows(note, skuIds, movements, locationId, po.companyId, returns.items, receipts) : []);
  const place = chosen || receipt?.locationId || m.locations.find((l) => rowsAt(l.id).length > 0)?.id || "";
  const name = (skuId: string) => skus.get(skuId) ?? { item: m.materialLabel(skuId), size: "" };
  // An earlier try took the stock but did not save the note: sending again only completes it.
  const left = !!movements?.some((x) => x.kind === "supplier-return" && x.refId === note.id);
  const cleared = ready && !left ? clearedRefusal(po.companyId, skuIds.flat(), movements) : null;

  const lines: Line[] = (left || cleared ? [] : rowsAt(place)).map((r) => {
    const key = [place, r.skuId, r.state, r.binId ?? "", r.lotId ?? ""].join("|");
    const { item, size } = name(r.skuId);
    return {
      ...r,
      item,
      size,
      typed: typed[key] ?? String(r.qty),
      label: ["Send", item, size, STATE_LABEL[r.state], r.binId, r.lotId].filter(Boolean).join(" "),
      set: (value) => {
        setTyped((t) => ({ ...t, [key]: value }));
        setError(null);
      },
    };
  });
  const total = round3(lines.reduce((s, l) => s + (Number(l.typed) || 0), 0));
  // both totals are in the stock unit; it is named when every line is a material counted in the same one
  const inStock = note.lines.map((l) => lineInStock(l, receipts, note.receiptId));
  const raised = round3(inStock.reduce((s, l) => s + l.qty, 0));
  const unit = skuIds.flat().every(isMaterialSku) && new Set(inStock.map((l) => l.uom)).size === 1 ? ` ${inStock[0]!.uom}` : "";
  const nothing = !left && !cleared && lines.length === 0;

  /** The rules name stock by its code; people know it by name. Longest first, so no code is replaced inside another. */
  const readable = (text: string) =>
    [...new Set(skuIds.flat())]
      .sort((a, b) => b.length - a.length)
      .reduce((t, id) => t.replaceAll(id, [name(id).item, name(id).size].filter(Boolean).join(" · ")), text);

  const submit = async () => {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const rows = lines.map(({ skuId, state, binId, lotId, have, typed }) => ({ skuId, state, binId, lotId, have, qty: Number(typed) }));
      // A throw is answered like a refusal: the stock may already have left, so both are read again on every path.
      const r = await sendReturnNow(note.id, rows, place, ctx()).catch(() => ({ ok: false as const, error: "The return could not be saved. Try again." }));
      await Promise.all([qc.invalidateQueries({ queryKey: ["returns"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
      if (r.ok) {
        toast(`${note.number} is sent.`);
        onClose();
      } else setError(readable(r.error));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Send {note.number} back</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Choose where the goods leave from and how many of each. The stock is taken out when you send.</DialogDescription>
        {!ready ? (
          <Skeleton className="h-32 w-full" aria-busy />
        ) : left ? (
          <p className="text-sm">The stock for this note has already left. Send again to finish the note.</p>
        ) : cleared ? (
          <FieldError>{cleared}</FieldError>
        ) : (
          <>
            <Field label="Place" htmlFor="send-place">
              <Select value={place} onValueChange={(v) => (setChosen(v), setTyped({}), setError(null))}>
                <SelectTrigger id="send-place">
                  <SelectValue placeholder="Choose a place" />
                </SelectTrigger>
                <SelectContent>
                  {m.locations.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {nothing ? (
              <p className="text-sm">There is no stock of these goods here. Choose another place.</p>
            ) : (
              <>
                <DataTable data={lines} columns={COLUMNS} caption="Stock that can be sent" />
                <p className="text-sm font-medium">
                  {total} of {raised}{unit} raised
                </p>
              </>
            )}
          </>
        )}
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void submit()} loading={sending} disabled={!ready || sending || nothing || !!cleared}>
            Send
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
