"use client";

import { Button, Card, DataTable, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Checkbox, Field, FieldError, Input, formatDateTime, formatQty } from "@enzi/ui";
import type { PurchaseOrder, WorkOrderComponent } from "@enzi/domain/procurement/purchase-order";
import { issuedQty, maxIssuable, requiredQty, toIssueQty } from "@enzi/domain/procurement/work-order";
import { shadeNote } from "@enzi/domain/stock/roll";
import { useRef, useState } from "react";
import { useBalances } from "../../stock/ledger/data";
import { useRolls } from "../../stock/rolls/data";
import { materialLabel } from "./format";
import type { useMasters } from "../masters";
import type { Columns } from "./ui";
import { policy } from "@enzi/domain/policy";

type Masters = ReturnType<typeof useMasters>;

/** What ENZI supplies: required, issued and still to issue per material, then the issues so far. */
export function WorkOrderComponents({ po, m, onIssue }: { po: PurchaseOrder; m: Masters; onIssue?: () => void }) {
  const components = po.components ?? [];
  const columns: Columns<WorkOrderComponent> = [
    { id: "material", header: "Material", accessorFn: (c) => materialLabel(m.material(c.materialId)) },
    { id: "required", header: "Required", accessorFn: (c) => requiredQty(po, c), cell: ({ row }) => formatQty(requiredQty(po, row.original), row.original.uom), meta: { numeric: true } },
    { id: "issued", header: "Issued", accessorFn: (c) => issuedQty(po, c.materialId), cell: ({ row }) => formatQty(issuedQty(po, row.original.materialId), row.original.uom), meta: { numeric: true } },
    { id: "toIssue", header: "To issue", accessorFn: (c) => toIssueQty(po, c), cell: ({ row }) => formatQty(toIssueQty(po, row.original), row.original.uom), meta: { numeric: true } },
  ];
  const issues = po.issues ?? [];
  return (
    <Card className="gap-3 px-5 py-4" aria-label="Materials supplied by ENZI">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold">Materials supplied by ENZI</h3>
        {onIssue ? <Button onClick={onIssue}>Issue materials</Button> : null}
      </div>
      <DataTable data={components} columns={columns} caption="Required is the quantity per unit times the order quantity." />
      <h4 className="text-[13px] text-muted-foreground">Issues</h4>
      {issues.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing has been issued yet.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13.5px]">
          {issues.map((i) => (
            <li key={i.id}>
              {i.lines.map((l) => `${materialLabel(m.material(l.materialId))} ${formatQty(l.qty, components.find((c) => c.materialId === l.materialId)?.uom ?? "")}${l.lotId ? ` · roll ${l.lotId}` : ""}`).join(" · ")} · {i.by} · {formatDateTime(i.at)}
              {i.note ? ` · ${i.note}` : ""}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Asks how much of each material is handed over now; blank means none. */
export function IssueMaterialsDialog({ po, m, factoryLocationId, onConfirm, onClose }: { po: PurchaseOrder; m: Masters; factoryLocationId: string | undefined; onConfirm: (lines: { materialId: string; qty: number; lotId?: string }[], note: string, fromLocationId: string) => Promise<void>; onClose: () => void }) {
  const components = po.components ?? [];
  const { data: ready } = useBalances({ state: "ready" });
  // Places that hold ready stock of one of these materials, other than the factory itself.
  const places = [...new Set((ready ?? []).filter((r) => r.qty > 0 && r.locationId !== factoryLocationId && components.some((c) => c.materialId === r.skuId)).map((r) => r.locationId))];
  const [chosen, setChosen] = useState("");
  const from = chosen || places[0] || "";
  const busy = useRef(false);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [rollQty, setRollQty] = useState<Record<string, string>>({});
  const { rows: allRolls } = useRolls();
  const rolls = allRolls.filter((r) => r.state === "ready" && r.left > 0 && r.locationId === from && components.some((c) => c.materialId === r.materialId));
  const chosenRolls = rolls.filter((r) => ticked[r.code]).map((r) => ({ roll: r, qty: Number(rollQty[r.code] ?? r.left) }));
  const notes = components.map((c) => shadeNote(chosenRolls.filter((x) => x.roll.materialId === c.materialId).map((x) => x.roll))).filter((n): n is string => !!n);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy.current) return;
    const loose: { materialId: string; qty: number; lotId?: string }[] = components.map((c) => ({ materialId: c.materialId, qty: Number(qty[c.materialId] ?? "") }));
    const lines = [...loose, ...chosenRolls.map((x) => ({ materialId: x.roll.materialId, qty: x.qty, lotId: x.roll.code }))].filter((l) => Number.isFinite(l.qty) && l.qty > 0);
    if (lines.length === 0) return setError("Enter a quantity to issue");
    const total = (id: string) => lines.filter((l) => l.materialId === id).reduce((n, l) => n + l.qty, 0);
    const over = lines.find((l) => issuedQty(po, l.materialId) + total(l.materialId) > maxIssuable(po, components.find((c) => c.materialId === l.materialId)!) + 1e-9);
    if (over) return setError(`${materialLabel(m.material(over.materialId))}: that is more than the ${policy("buying.overIssuePct")}% allowed over what the work order needs`);
    busy.current = true;
    try {
      await onConfirm(lines, note, from);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not save. Try again.");
    } finally {
      busy.current = false;
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Issue materials</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">Record what is handed to the job worker now. A partial issue is fine.</DialogDescription>
        {components.map((c) => (
          <Field key={c.materialId} label={`${materialLabel(m.material(c.materialId))} (to issue ${formatQty(toIssueQty(po, c), c.uom)})`} htmlFor={`issue-${c.materialId}`}>
            <Input id={`issue-${c.materialId}`} inputMode="decimal" value={qty[c.materialId] ?? ""} onChange={(e) => { setQty((s) => ({ ...s, [c.materialId]: e.target.value })); setError(null); }} />
          </Field>
        ))}
        {components.map((c) => {
          const mine = rolls.filter((r) => r.materialId === c.materialId);
          if (mine.length === 0) return null;
          return (
            <div key={c.materialId} role="group" aria-label={`Rolls of ${m.material(c.materialId)?.code ?? c.materialId} · ${m.materialLabel(c.materialId)}`} className="flex flex-col gap-2 text-sm">
              {mine.map((r) => (
                <div key={r.code} className="flex items-center gap-2">
                  <Checkbox aria-label={`Issue roll ${r.code}`} checked={!!ticked[r.code]} onChange={(e) => { setTicked((s) => ({ ...s, [r.code]: e.target.checked })); setError(null); }} />
                  <Input id={`issue-roll-${r.code}`} aria-label={`Quantity from roll ${r.code}`} className="w-24" inputMode="decimal" value={rollQty[r.code] ?? String(r.left)} onChange={(e) => { setRollQty((s) => ({ ...s, [r.code]: e.target.value })); setError(null); }} />
                  <span>{formatQty(r.left, r.uom)} left · lot {r.dyeLot}{r.shade ? ` · shade ${r.shade}` : ""}</span>
                </div>
              ))}
            </div>
          );
        })}
        <Field label="From" htmlFor="issue-from">
          <select id="issue-from" className="h-9 rounded-md border bg-background px-2 text-sm" value={from} onChange={(e) => { setChosen(e.target.value); setError(null); }}>
            {places.length === 0 ? <option value="">No place has these materials in stock</option> : null}
            {places.map((id) => (
              <option key={id} value={id}>
                {m.location(id)?.name ?? id}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Note" htmlFor="issue-note">
          <Input id="issue-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {notes.map((n) => (
          <p key={n} className="text-sm text-muted-foreground">{n}</p>
        ))}
        {error ? <FieldError>{error}</FieldError> : null}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={submit}>Issue</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
