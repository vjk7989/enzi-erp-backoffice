"use client";

import { returnPlaces, type LeftoverRow } from "@enzi/domain/production/leftover";
import { Button, DataTable, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, ErrorState, Field, FieldError, Input, Select, SelectContent, SelectFilter, SelectItem, SelectTrigger, SelectValue, formatQty, toast } from "@enzi/ui";
import { useRef, useState, type FormEvent } from "react";

import { useSession } from "@/src/data/session";
import { PageHeader } from "@/src/shell/page-header";

import { useMasters } from "../../buying/masters";
import type { Columns } from "../../buying/purchase-orders/ui";
import { downloadCsv, toCsv } from "../../buying/reports/csv";
import { useActor } from "../../buying/requisitions/ctx";
import { rowKey, useBringBack, useLeftovers, type Back } from "./data";

/** Our material still at factories, what open orders hold of it, and the way home for the rest (E34.7). */
export function LeftoversPage() {
  const { can } = useSession();
  const { ctx } = useActor();
  const m = useMasters();
  const { rows, loading, failed } = useLeftovers();
  const move = useBringBack();
  const [factory, setFactory] = useState("all");
  const [material, setMaterial] = useState("all");
  const [target, setTarget] = useState<LeftoverRow | null>(null);

  const shown = rows.filter((r) => (factory === "all" || r.factoryId === factory) && (material === "all" || r.materialId === material));
  const options = (ids: string[], label: (id: string) => string) => [...new Set(ids)].map((value) => ({ value, label: label(value) }));
  const qty = (r: LeftoverRow, n: number) => formatQty(n, m.material(r.materialId)?.uom ?? r.uom ?? "");

  const columns: Columns<LeftoverRow> = [
    { id: "factory", header: "Factory", accessorFn: (r) => m.supplierName(r.factoryId) },
    { id: "material", header: "Material", accessorFn: (r) => m.materialLabel(r.materialId) },
    { id: "roll", header: "Roll", accessorFn: (r) => r.lotId ?? "Loose" },
    { id: "there", header: "There", accessorFn: (r) => r.onHand, cell: ({ row: { original: r } }) => qty(r, r.onHand), meta: { numeric: true } },
    { id: "held", header: "Held", accessorFn: (r) => r.held, cell: ({ row: { original: r } }) => qty(r, r.held), meta: { numeric: true } },
    { id: "for", header: "Held for", accessorFn: (r) => r.heldFor.join(", ") || "—" },
    { id: "free", header: "Free", accessorFn: (r) => r.free, cell: ({ row: { original: r } }) => qty(r, r.free), meta: { numeric: true } },
    ...(can("production.manage")
      ? [
          {
            id: "back",
            header: "",
            cell: ({ row: { original: r } }) =>
              r.free > 0 ? (
                <Button variant="outline" size="sm" aria-label={`Bring back ${m.materialLabel(r.materialId)}${r.lotId ? ` roll ${r.lotId}` : ""} from ${m.supplierName(r.factoryId)}`} onClick={() => setTarget(r)}>
                  Bring back
                </Button>
              ) : null,
          } as Columns<LeftoverRow>[number],
        ]
      : []),
  ];

  const download = () =>
    downloadCsv(
      "leftover-at-factories.csv",
      toCsv(
        ["Factory", "Material", "Roll", "Unit", "There", "Held", "Held for", "Free"],
        shown.map((r) => [m.supplierName(r.factoryId), m.materialLabel(r.materialId), r.lotId ?? "", m.material(r.materialId)?.uom ?? r.uom ?? "", r.onHand, r.held, r.heldFor.join(", "), r.free]),
      ),
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Making" title="Leftover at factories" subtitle="Our material still at factories, and what can come back." />
      <div className="flex flex-wrap items-end gap-3">
        <SelectFilter label="Factory" allLabel="All factories" options={options(rows.map((r) => r.factoryId), m.supplierName)} value={factory} onValueChange={setFactory} />
        <SelectFilter label="Material" allLabel="All materials" options={options(rows.map((r) => r.materialId), m.materialLabel)} value={material} onValueChange={setMaterial} />
        <Button variant="outline" disabled={!shown.length} onClick={download}>
          Download CSV
        </Button>
      </div>
      {failed ? (
        <ErrorState message="The leftover material could not be loaded." />
      ) : (
        <DataTable caption="Leftover at factories" data={shown.map((r) => ({ ...r, id: rowKey(r) }))} columns={columns} loading={loading} emptyText="No material of ours is at a factory." />
      )}
      {target ? (
        <BringBackDialog
          row={target}
          onClose={() => setTarget(null)}
          onSubmit={async (input) => {
            const problem = await move(rowKey(target), input, ctx());
            if (!problem) {
              setTarget(null);
              toast("The material is brought back.");
            }
            return problem;
          }}
        />
      ) : null}
    </div>
  );
}

/** Quantity, place and note; the domain checks them and its sentence shows under the form. */
function BringBackDialog({ row, onSubmit, onClose }: { row: LeftoverRow; onSubmit: (input: Back) => Promise<string | undefined>; onClose: () => void }) {
  const m = useMasters();
  const places = returnPlaces(row, m.locations);
  const [qty, setQty] = useState(String(row.free));
  const [place, setPlace] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const uom = m.material(row.materialId)?.uom ?? row.uom ?? "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      setError((await onSubmit({ qty: qty.trim() === "" ? NaN : Number(qty), toLocationId: place, note })) ?? "");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Bring back {m.materialLabel(row.materialId)}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">
          {formatQty(row.free, uom)} free{row.lotId ? ` on roll ${row.lotId}` : ""} at {m.supplierName(row.factoryId)}.
        </DialogDescription>
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Field label={`Quantity (${uom})`} htmlFor="back-qty">
            <Input id="back-qty" inputMode="decimal" value={qty} onChange={(e) => (setQty(e.target.value), setError(""))} />
          </Field>
          <Field label="Back to" htmlFor="back-place">
            <Select value={place} onValueChange={(v) => (setPlace(v), setError(""))}>
              <SelectTrigger id="back-place" aria-label="Back to">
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
          {row.restAt ? (
            <p className="text-sm text-muted-foreground">
              The rest of this roll is at {m.location(row.restAt)?.name ?? row.restAt}, so it goes back there.
            </p>
          ) : null}
          <Field label="Note (optional)" htmlFor="back-note">
            <Input id="back-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error && <FieldError>{error}</FieldError>}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={saving}>
              Bring back
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
