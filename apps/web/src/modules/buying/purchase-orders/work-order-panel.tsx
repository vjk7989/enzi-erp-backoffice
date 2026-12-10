"use client";

import { Button, Card, DataTable, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, formatDateTime, formatQty } from "@enzi/ui";
import type { PurchaseOrder, WorkOrderComponent } from "@enzi/domain/procurement/purchase-order";
import { issuedQty, maxIssuable, requiredQty, toIssueQty } from "@enzi/domain/procurement/work-order";
import { useState } from "react";
import { materialLabel } from "./format";
import type { useMasters } from "../masters";
import type { Columns } from "./ui";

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
              {i.lines.map((l) => `${materialLabel(m.material(l.materialId))} ${formatQty(l.qty, components.find((c) => c.materialId === l.materialId)?.uom ?? "")}`).join(" · ")} · {i.by} · {formatDateTime(i.at)}
              {i.note ? ` · ${i.note}` : ""}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Asks how much of each material is handed over now; blank means none. */
export function IssueMaterialsDialog({ po, m, onConfirm, onClose }: { po: PurchaseOrder; m: Masters; onConfirm: (lines: { materialId: string; qty: number }[], note: string) => void; onClose: () => void }) {
  const components = po.components ?? [];
  const [qty, setQty] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const lines = components.map((c) => ({ materialId: c.materialId, qty: Number(qty[c.materialId] ?? "") })).filter((l) => Number.isFinite(l.qty) && l.qty > 0);
    if (lines.length === 0) return setError("Enter a quantity to issue");
    const over = lines.find((l) => issuedQty(po, l.materialId) + l.qty > maxIssuable(po, components.find((c) => c.materialId === l.materialId)!) + 1e-9);
    if (over) return setError(`${materialLabel(m.material(over.materialId))}: that is more than the 5% allowed over what the work order needs`);
    onConfirm(lines, note);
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
        <Field label="Note" htmlFor="issue-note">
          <Input id="issue-note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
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
