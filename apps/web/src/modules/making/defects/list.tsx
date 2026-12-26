"use client";

import { DEFECT_GROUPS, DefectTypeSchema, type DefectType } from "@enzi/domain/production/defect-type";
import { DEFECT_CLASSES } from "@enzi/domain/production/inspection";
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle, Field, FieldError, Input, Select, SelectContent, SelectFilter, SelectItem, SelectTrigger, SelectValue, StatusPill, toast } from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";

import { useSession } from "@/src/data/session";
import { ListScreen } from "@/src/shell/list-screen";
import { useZodForm } from "@/src/shell/use-zod-form";

import { CLASS_LABELS } from "../inspections/data";
import { ALL, defectTypeHooks, saveDefectType } from "./data";

const FormSchema = DefectTypeSchema.pick({ name: true, group: true, class: true });
const label = (group: string) => group.charAt(0).toUpperCase() + group.slice(1);
const GROUPS = DEFECT_GROUPS.map((value) => ({ value, label: label(value) }));
const CLASSES = DEFECT_CLASSES.map((value) => ({ value, label: CLASS_LABELS[value] }));

/** Making › Defect types: the one list of faults quality control picks from. */
export function DefectTypeList() {
  const { user, can } = useSession();
  const qc = useQueryClient();
  const { data, isPending } = defectTypeHooks.useList(ALL);
  const [group, setGroup] = useState("all");
  /** The type in the dialog; "new" when adding. */
  const [editing, setEditing] = useState<DefectType | "new">();
  // Stable until the data or the filter changes: a table resets to its first page when its rows change identity.
  const rows = useMemo(
    () => (data?.items ?? []).filter((t) => group === "all" || t.group === group).sort((a, b) => a.name.localeCompare(b.name)),
    [data, group],
  );
  const mayEdit = can("inspection.record");

  const flip = async (t: DefectType) => {
    const r = await saveDefectType({ active: !t.active }, user, t.id);
    if (!r.ok) return void toast(r.error);
    await qc.invalidateQueries({ queryKey: ["defect-types"] });
    toast(`${r.patch.name} is switched ${t.active ? "off" : "on"}.`);
  };

  return (
    <>
      <ListScreen<DefectType>
        eyebrow="Making"
        title="Defect types"
        subtitle="The faults quality control picks from. A type that is no longer wanted is switched off, never deleted."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/making/defects/report">Defect report</Link>
            </Button>
            {mayEdit ? <Button onClick={() => setEditing("new")}>Add defect type</Button> : null}
          </>
        }
        filters={<SelectFilter label="Group" allLabel="All groups" options={GROUPS} value={group} onValueChange={setGroup} />}
        rows={rows}
        total={data?.items.length ?? 0}
        noun="defect types"
        searchable
        loading={isPending}
        emptyText="No defect type matches."
        columns={[
          { id: "name", header: "Name", accessorFn: (t) => t.name },
          { id: "group", header: "Group", accessorFn: (t) => label(t.group) },
          { id: "class", header: "Usual class", accessorFn: (t) => CLASS_LABELS[t.class] },
          {
            id: "status",
            header: "Status",
            accessorFn: (t) => (t.active ? "In use" : "Switched off"),
            cell: ({ row: { original: t } }) => <StatusPill tone={t.active ? "green" : "neutral"}>{t.active ? "In use" : "Switched off"}</StatusPill>,
          },
          ...(mayEdit
            ? [
                {
                  id: "actions",
                  header: "Actions",
                  enableSorting: false,
                  cell: ({ row: { original: t } }: { row: { original: DefectType } }) => (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" aria-label={`Switch ${t.active ? "off" : "on"} ${t.name}`} onClick={() => void flip(t)}>
                        {t.active ? "Switch off" : "Switch on"}
                      </Button>
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {editing && <DefectTypeDialog existing={editing === "new" ? undefined : editing} onClose={() => setEditing(undefined)} />}
    </>
  );
}

function DefectTypeDialog({ existing, onClose }: { existing?: DefectType; onClose: () => void }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const f = useZodForm(FormSchema, { name: existing?.name ?? "", group: existing?.group ?? "", class: existing?.class ?? "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const data = f.parse();
    if (!data) return;
    // An edit sends only what differs from what the dialog opened with, so another tab's change stays.
    const changed = existing && Object.fromEntries(Object.entries(data).filter(([k, v]) => v !== existing[k as keyof typeof data]));
    if (changed && Object.keys(changed).length === 0) return onClose();
    setBusy(true);
    try {
      const r = changed ? await saveDefectType(changed, user, existing.id) : await saveDefectType({ ...data, active: true }, user);
      if (!r.ok) return setError(r.error);
      await qc.invalidateQueries({ queryKey: ["defect-types"] });
      toast("Defect type saved.");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const choice = (name: "group" | "class", title: string, options: readonly { value: string; label: string }[]) => (
    <Field label={title} htmlFor={`defect-${name}`} error={f.errors[name]}>
      <Select value={f.values[name]} onValueChange={(v) => f.set(name, v)}>
        <SelectTrigger id={`defect-${name}`}>
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">{existing ? "Edit defect type" : "Add defect type"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">The usual class is where an inspection starts; it can be changed there.</DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Name" htmlFor="defect-name" error={f.errors.name}>
            <Input id="defect-name" {...f.field("name")} />
          </Field>
          {choice("group", "Group", GROUPS)}
          {choice("class", "Usual class", CLASSES)}
          {error && <FieldError>{error}</FieldError>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
