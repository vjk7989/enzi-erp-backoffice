"use client";

import type { Department } from "@enzi/domain/product/hierarchy";
import { hsnMovePlan, type HsnCode } from "@enzi/domain/product/hsn";
import type { Style } from "@enzi/domain/product/style";
import {
  Button,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@enzi/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ComponentProps } from "react";

import { applyHsnMove } from "./bulk";

type Row = { kind: "Style" | "Department"; name: string; department: string; change: string };
type Columns = ComponentProps<typeof DataTable<Row>>["columns"];

const EVERY = "all";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Move the styles (and department defaults) that use one HSN code to another, at once. Materials never move. */
export function MoveHsnDialog({ codes, styles, departments, onClose }: { codes: HsnCode[]; styles: Style[]; departments: Department[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [dept, setDept] = useState(EVERY);
  const [shown, setShown] = useState<string | null>(null);
  const saving = useRef(false);

  const deptName = (id?: string) => departments.find((d) => d.id === id)?.name ?? "";
  const plan = from && to ? hsnMovePlan({ from, to, departmentId: dept === EVERY ? undefined : dept }, styles, departments) : null;
  const problem = plan && "problem" in plan ? plan.problem : null;
  const rows: Row[] =
    plan && !("problem" in plan)
      ? [
          ...plan.styles.map((s) => ({ kind: "Style" as const, name: s.name, department: deptName(s.departmentId), change: `${from} → ${to}` })),
          ...plan.departments.map((d) => ({ kind: "Department" as const, name: d.name, department: d.name, change: `${from} → ${to}` })),
        ]
      : [];

  const columns: Columns = [
    { accessorKey: "kind", header: "Kind" },
    { accessorKey: "name", header: "Name" },
    { accessorKey: "department", header: "Department" },
    { accessorKey: "change", header: "Change" },
  ];

  const apply = async () => {
    if (saving.current) return;
    if (!from || !to) return setShown("Pick the HSN codes to move from and to.");
    if (!plan || "problem" in plan) return setShown(problem);
    saving.current = true;
    try {
      await applyHsnMove(plan, to);
      await qc.invalidateQueries();
      const parts = [
        plan.styles.length ? plural(plan.styles.length, "style") : "",
        plan.departments.length ? plural(plan.departments.length, "department") : "",
      ].filter(Boolean);
      const n = plan.styles.length + plan.departments.length;
      toast(`${parts.join(" and ")} ${parts.length === 1 && n === 1 ? "now uses" : "now use"} HSN ${to}.`);
      onClose();
    } catch (e) {
      saving.current = false;
      throw e;
    }
  };

  const options = codes.map((c) => (
    <SelectItem key={c.code} value={c.code}>
      {c.code} · {c.description}
    </SelectItem>
  ));
  const refusal = problem ?? shown;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="font-display text-base font-semibold">Move styles to another HSN code</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">The move takes effect at once. Materials are not moved.</DialogDescription>
        <Field label="From HSN code" htmlFor="mv-from">
          <Select value={from} onValueChange={(v) => { setFrom(v); setShown(null); }}>
            <SelectTrigger id="mv-from">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>{options}</SelectContent>
          </Select>
        </Field>
        <Field label="To HSN code" htmlFor="mv-to" error={refusal ?? undefined}>
          <Select value={to} onValueChange={(v) => { setTo(v); setShown(null); }}>
            <SelectTrigger id="mv-to">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>{options}</SelectContent>
          </Select>
        </Field>
        <Field label="Department" htmlFor="mv-dept">
          <Select value={dept} onValueChange={setDept}>
            <SelectTrigger id="mv-dept">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERY}>Every department</SelectItem>
              {departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <DataTable data={rows} columns={columns} caption="Move preview" emptyText="Nothing to move yet." />
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button onClick={() => void apply()}>Apply</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
