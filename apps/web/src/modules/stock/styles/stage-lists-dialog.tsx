"use client";

import { STAGE_MODES, isStandard, stagesOf, stageListProblems, styleStageProblems, type StageDef } from "@enzi/domain/production/stages";
import type { Style } from "@enzi/domain/product/style";
import { Button, Checkbox, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@enzi/ui";
import { useState } from "react";
import { useLogActivity } from "@/src/data/activity";
import { useSession } from "@/src/data/session";
import { stylesHooks } from "./data";

const MAX_STAGES = 10;
const MODE_LABELS: Record<StageDef["mode"], string> = { "in-house": "In-house", "job-work": "Job work" };

type Row = { name: string; mode: StageDef["mode"]; minutes: string };

const toRows = (list: readonly StageDef[]): Row[] => list.map((s) => ({ name: s.name, mode: s.mode, minutes: s.minutes === undefined ? "" : String(s.minutes) }));
const toStages = (rows: Row[]): StageDef[] =>
  rows.map((r) => ({
    name: r.name.trim().toLowerCase(),
    mode: r.mode,
    ...(r.minutes.trim() === "" ? {} : { minutes: Number(r.minutes) }),
  }));

function ListRows({ rows, onChange, prefix }: { rows: Row[]; onChange: (rows: Row[]) => void; prefix: string }) {
  const set = (i: number, patch: Partial<Row>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const next = [...rows];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, i) => {
        const n = i + 1;
        return (
          <div key={i} className="grid grid-cols-[1fr_9rem_7rem_auto] items-end gap-2">
            <Field label={`${prefix}Stage ${n} name`} htmlFor={`${prefix}sn-${i}`}>
              <Input id={`${prefix}sn-${i}`} value={r.name} onChange={(e) => set(i, { name: e.target.value })} />
            </Field>
            <Field label="Done by" htmlFor={`${prefix}sm-${i}`}>
              <Select value={r.mode} onValueChange={(v) => set(i, { mode: v as StageDef["mode"] })}>
                <SelectTrigger id={`${prefix}sm-${i}`} aria-label={`${prefix}Stage ${n} done by`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STAGE_MODES.map((m) => (
                    <SelectItem key={m} value={m}>
                      {MODE_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Standard minutes" htmlFor={`${prefix}st-${i}`}>
              <Input id={`${prefix}st-${i}`} aria-label={`${prefix}Stage ${n} standard minutes`} inputMode="decimal" value={r.minutes} onChange={(e) => set(i, { minutes: e.target.value })} />
            </Field>
            <div className="flex gap-1">
              <Button variant="outline" size="sm" aria-label={`Move ${prefix}stage ${n} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                Up
              </Button>
              <Button variant="outline" size="sm" aria-label={`Move ${prefix}stage ${n} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                Down
              </Button>
              <Button variant="outline" size="sm" aria-label={`Remove ${prefix}stage ${n}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          </div>
        );
      })}
      <div>
        <Button variant="outline" size="sm" disabled={rows.length >= MAX_STAGES} onClick={() => onChange([...rows, { name: "", mode: "in-house", minutes: "" }])}>
          {prefix ? "Add alternate stage" : "Add stage"}
        </Button>
      </div>
    </div>
  );
}

export function StageListsDialog({ style, onClose }: { style: Style; onClose: () => void }) {
  const { user } = useSession();
  const update = stylesHooks.useUpdate();
  const log = useLogActivity();
  const [rows, setRows] = useState<Row[]>(() => toRows(stagesOf(style)));
  const [hasAlt, setHasAlt] = useState(style.altStages !== undefined);
  const [altName, setAltName] = useState(style.altStages?.name ?? "");
  const [altRows, setAltRows] = useState<Row[]>(() => toRows(style.altStages?.stages ?? stagesOf(style)));
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const stages = toStages(rows);
    const altStages = hasAlt ? { name: altName.trim(), stages: toStages(altRows) } : undefined;
    const found = styleStageProblems({ stages, altStages });
    // An empty default list is not covered by the style check above; stageListProblems says so.
    const all = [...new Set([...stageListProblems(stages), ...found])];
    setProblems(all);
    if (all.length > 0) return;
    setSaving(true);
    try {
      await update.mutateAsync({ id: style.id, patch: { stages: isStandard(stages) ? undefined : stages, altStages } });
      await log({ recordType: "style", recordId: style.id, by: user.name, text: `Changed the stage lists of ${style.name}.` });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">Edit stage lists</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">The default list is what a new production order of {style.name} starts with. An alternate list is an extra choice.</DialogDescription>
        <h3 className="text-sm font-medium">Default list</h3>
        <ListRows rows={rows} onChange={setRows} prefix="" />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={hasAlt} onChange={(e) => setHasAlt(e.target.checked)} />
          Alternate list
        </label>
        {hasAlt && (
          <>
            <Field label="Alternate list name" htmlFor="alt-name">
              <Input id="alt-name" value={altName} onChange={(e) => setAltName(e.target.value)} />
            </Field>
            <ListRows rows={altRows} onChange={setAltRows} prefix="Alternate " />
          </>
        )}
        {problems.map((p) => (
          <FieldError key={p}>{p}</FieldError>
        ))}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Not now</Button>
          </DialogClose>
          <Button onClick={() => void save()} loading={saving}>
            Save stage lists
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
