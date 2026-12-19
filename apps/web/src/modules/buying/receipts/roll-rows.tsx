"use client";

import { Button, Field, FieldHint, Input } from "@enzi/ui";

export interface RollInput {
  qty: string;
  lot: string;
  shade: string;
}

/** The "Rolls" block under one fabric receipt line: one row per roll (quantity, dye lot, optional shade). */
export function RollRows({ line, uom, rolls, onChange }: { line: number; uom: string; rolls: RollInput[]; onChange: (next: RollInput[]) => void }) {
  const n = line + 1;
  const set = (r: number, patch: Partial<RollInput>) => onChange(rolls.map((x, j) => (j === r ? { ...x, ...patch } : x)));
  const total = Math.round(rolls.reduce((t, r) => t + (Number(r.qty) || 0), 0) * 1000) / 1000;
  return (
    <div className="flex flex-col gap-2 md:col-span-4">
      {rolls.map((r, j) => (
        <div key={j} className="flex flex-wrap items-end gap-2">
          <Field label={`Roll ${j + 1} quantity, line ${n}`} htmlFor={`rc-roll-qty-${line}-${j}`}>
            <Input id={`rc-roll-qty-${line}-${j}`} className="w-28" inputMode="decimal" value={r.qty} onChange={(e) => set(j, { qty: e.target.value })} />
          </Field>
          <Field label={`Roll ${j + 1} dye lot, line ${n}`} htmlFor={`rc-roll-lot-${line}-${j}`}>
            <Input id={`rc-roll-lot-${line}-${j}`} className="w-36" value={r.lot} onChange={(e) => set(j, { lot: e.target.value })} />
          </Field>
          <Field label={`Roll ${j + 1} shade, line ${n}`} htmlFor={`rc-roll-shade-${line}-${j}`}>
            <Input id={`rc-roll-shade-${line}-${j}`} className="w-28" value={r.shade} onChange={(e) => set(j, { shade: e.target.value })} />
          </Field>
          <Button type="button" variant="outline" size="sm" onClick={() => onChange(rolls.filter((_, k) => k !== j))}>
            {`Remove roll ${j + 1}, line ${n}`}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rolls, { qty: "", lot: "", shade: "" }])}>
          {`Add a roll, line ${n}`}
        </Button>
        <FieldHint>{rolls.length > 0 ? `${rolls.length} ${rolls.length === 1 ? "roll" : "rolls"} · ${`${total.toLocaleString("en-IN")} ${uom}`}` : "No rolls recorded: this fabric goes straight to ready stock."}</FieldHint>
      </div>
    </div>
  );
}
