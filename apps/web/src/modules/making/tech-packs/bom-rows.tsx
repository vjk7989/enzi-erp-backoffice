"use client";

import type { Material } from "@enzi/domain";
import { Button, Field, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";

export type BomRow = { materialId: string; qty: string; uom: string; colourCode: string; shrinkage: string };

export const ALL_COLOURS = "all";
export const BLANK_BOM_ROW: BomRow = { materialId: "", qty: "", uom: "m", colourCode: ALL_COLOURS, shrinkage: "" };

/** A line is counted in its material's own unit; the saved unit stands only while the material is unknown. */
export function bomRowUom(row: BomRow, materials: readonly Pick<Material, "id" | "uom">[]): string {
  return materials.find((m) => m.id === row.materialId)?.uom ?? row.uom;
}

/** The name a BOM line shows for a material, with a suffix for semi-finished items. */
export function bomMaterialLabel(m: Pick<Material, "name" | "colour" | "kind">): string {
  const base = m.colour ? `${m.name} · ${m.colour}` : m.name;
  return m.kind === "semi-finished" ? `${base} · semi-finished` : base;
}

type Props = {
  rows: BomRow[];
  onChange: (rows: BomRow[]) => void;
  materials: readonly Material[];
  colours: readonly { code: string; name: string }[];
  idPrefix?: string;
};

/** The editable materials list shared by the tech pack form and the semi-finished material form. */
export function BomRows({ rows, onChange, materials, colours, idPrefix = "bom" }: Props) {
  const set = (i: number, patch: Partial<BomRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <>
      {rows.map((b, i) => {
        const uom = bomRowUom(b, materials);
        return (
          <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_6rem_6rem_10rem_7rem_auto]">
            <Field label="Material" htmlFor={`${idPrefix}-mat-${i}`}>
              <Select value={b.materialId} onValueChange={(v) => set(i, { materialId: v, uom: bomRowUom({ ...b, materialId: v }, materials) })}>
                <SelectTrigger id={`${idPrefix}-mat-${i}`}>
                  <SelectValue placeholder="Choose a material" />
                </SelectTrigger>
                <SelectContent>
                  {materials.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {bomMaterialLabel(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Quantity" htmlFor={`${idPrefix}-qty-${i}`}>
              <Input id={`${idPrefix}-qty-${i}`} inputMode="decimal" value={b.qty} onChange={(e) => set(i, { qty: e.target.value })} />
            </Field>
            <Field label="Unit" htmlFor={`${idPrefix}-uom-${i}`}>
              <output id={`${idPrefix}-uom-${i}`} className="flex h-9 items-center text-sm text-muted-foreground">
                {b.materialId ? uom : "-"}
              </output>
            </Field>
            <Field label="Colour" htmlFor={`${idPrefix}-col-${i}`}>
              <Select value={b.colourCode} onValueChange={(v) => set(i, { colourCode: v })}>
                <SelectTrigger id={`${idPrefix}-col-${i}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_COLOURS}>All colours</SelectItem>
                  {colours.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Shrinkage %" htmlFor={`${idPrefix}-shr-${i}`}>
              <Input id={`${idPrefix}-shr-${i}`} inputMode="decimal" value={b.shrinkage} onChange={(e) => set(i, { shrinkage: e.target.value })} />
            </Field>
            <Button type="button" variant="outline" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
              Remove
            </Button>
            {uom !== b.uom && <p className="col-span-full text-xs text-muted-foreground">Quantity is per garment in {uom}</p>}
          </div>
        );
      })}
      <div>
        <Button type="button" variant="outline" onClick={() => onChange([...rows, BLANK_BOM_ROW])}>
          Add a material
        </Button>
      </div>
    </>
  );
}
