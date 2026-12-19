"use client";

import { BudgetSchema, budgetProblem, budgetUse, type Budget } from "@enzi/domain/procurement/budget";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import {
  Button,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  SegmentedProgress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusPill,
  formatINR,
  toast,
} from "@enzi/ui";
import Link from "next/link";
import { useRef, useState, type ComponentProps, type FormEvent } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { useProductTree } from "@/src/modules/stock/product-setup/data";
import { poHooks } from "../purchase-orders/data";
import { budgetHooks, useBudgets } from "./data";

const ALL = { pageSize: 10_000 };

type Dept = { id: string; name: string };

type DialogProps = {
  /** The budget whose amount is being changed; absent when adding. */
  existing?: Budget;
  budgets: readonly Budget[];
  /** Active departments for a new budget; the existing budget's own department is always listed. */
  departments: readonly Dept[];
  onClose: () => void;
};

export function BudgetDialog({ existing, budgets, departments, onClose }: DialogProps) {
  const create = budgetHooks.useCreate();
  const update = budgetHooks.useUpdate();
  const [season, setSeason] = useState(existing?.season ?? "");
  const [departmentId, setDepartmentId] = useState(existing?.departmentId ?? "");
  const [amount, setAmount] = useState(existing ? String(existing.amountInr) : "");
  const [errors, setErrors] = useState<{ season?: string; department?: string; amount?: string }>({});
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    const cleanSeason = season.trim().toUpperCase();
    const n = amount.trim() === "" ? 0 : Number(amount);
    const found: typeof errors = {};
    if (!existing) {
      const parsed = BudgetSchema.safeParse({ id: "new", createdAt: "", updatedAt: "", season: cleanSeason, departmentId, amountInr: Number.isNaN(n) ? 0 : n });
      for (const issue of parsed.error?.issues ?? []) {
        const key = issue.path[0] === "season" ? "season" : issue.path[0] === "departmentId" ? "department" : "amount";
        found[key] ??= issue.message;
      }
      const name = departments.find((d) => d.id === departmentId)?.name ?? "";
      const dup = !found.season && !found.department ? budgetProblem({ season: cleanSeason, departmentId }, budgets, name) : null;
      if (dup) found.season = dup;
    } else {
      const parsed = BudgetSchema.shape.amountInr.safeParse(Number.isNaN(n) ? 0 : n);
      if (!parsed.success) found.amount = parsed.error.issues[0].message;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    inFlight.current = true;
    setSaving(true);
    try {
      if (existing) {
        await update.mutateAsync({ id: existing.id, patch: { amountInr: n } });
        const name = departments.find((d) => d.id === existing.departmentId)?.name ?? "";
        toast(`Budget ${existing.season} · ${name} changed to ${formatINR(n)}.`);
      } else {
        await create.mutateAsync({ season: cleanSeason, departmentId, amountInr: n });
        toast(`Budget ${cleanSeason} · ${departments.find((d) => d.id === departmentId)?.name ?? ""} saved.`);
      }
      onClose();
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogTitle className="font-display text-base font-semibold">{existing ? "Change amount" : "New budget"}</DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground">One budget per season and department, before GST.</DialogDescription>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Season" htmlFor="bud-season" hint="For example SS27" error={errors.season}>
            <Input id="bud-season" value={season} disabled={!!existing} onChange={(e) => setSeason(e.target.value)} />
          </Field>
          <Field label="Department" htmlFor="bud-department" error={errors.department}>
            <Select value={departmentId} onValueChange={setDepartmentId} disabled={!!existing}>
              <SelectTrigger id="bud-department"><SelectValue placeholder="Choose a department" /></SelectTrigger>
              <SelectContent>
                {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Budget in ₹, before GST" htmlFor="bud-amount" error={errors.amount}>
            <Input id="bud-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button type="button" variant="outline">Cancel</Button>
            </DialogClose>
            <Button type="submit" disabled={saving}>{existing ? "Save" : "Add budget"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Row = { budget: Budget; department: string; committedInr: number; leftInr: number; over: boolean; committedPct: number };

export function BudgetsPage() {
  const { can } = useSession();
  const manage = can("approvals.manage");
  const { budgets, loading } = useBudgets();
  const tree = useProductTree();
  const { data } = poHooks.useList(ALL);
  const [adding, setAdding] = useState(false);

  const pos: PurchaseOrder[] = data?.items ?? [];
  const name = (id: string) => tree.departments.find((d) => d.id === id)?.name ?? "A department that is no longer listed";
  const rows: Row[] = budgets
    .map((b) => {
      const u = budgetUse(b, pos);
      return { budget: b, department: name(b.departmentId), committedInr: u.committedInr, leftInr: u.leftInr, over: u.over, committedPct: u.committedPct };
    })
    .sort((a, b) => b.budget.season.localeCompare(a.budget.season) || a.department.localeCompare(b.department));

  const columns: ComponentProps<typeof DataTable<Row>>["columns"] = [
    {
      id: "season",
      header: "Season",
      accessorFn: (r) => r.budget.season,
      cell: ({ row }) => (
        <Link href={recordHref("budgets", row.original.budget.id)} className="font-semibold text-primary-text underline">
          {row.original.budget.season}
        </Link>
      ),
    },
    { id: "department", header: "Department", accessorFn: (r) => r.department },
    { id: "budget", header: "Budget", meta: { numeric: true }, accessorFn: (r) => formatINR(r.budget.amountInr) },
    { id: "committed", header: "Committed", meta: { numeric: true }, accessorFn: (r) => formatINR(r.committedInr) },
    { id: "left", header: "Left", meta: { numeric: true }, accessorFn: (r) => formatINR(r.leftInr) },
    {
      id: "used",
      header: "Used",
      accessorFn: (r) => r.committedPct,
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <SegmentedProgress
            aria-label={`${row.original.committedPct} % of the budget used`}
            total={row.original.budget.amountInr}
            className="w-24"
            segments={[{ value: row.original.committedInr, tone: row.original.over ? "warning" : "ink" }]}
          />
          <span className="font-mono text-xs">{row.original.committedPct} %</span>
        </div>
      ),
    },
    { id: "state", header: "", enableSorting: false, accessorFn: (r) => (r.over ? "Over budget" : ""), cell: ({ row }) => (row.original.over ? <StatusPill tone="red">Over budget</StatusPill> : null) },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Buying"
        title="Budgets"
        subtitle={`Open-to-buy: what each season and department may spend on orders, before GST.${manage ? "" : " Only the founder sets budgets."}`}
        actions={manage && <Button onClick={() => setAdding(true)}>New budget</Button>}
      />
      {!loading && budgets.length === 0 ? (
        <EmptyState title="No budgets yet." description="Set one per season and department; orders then show how much of it they use." />
      ) : (
        <DataTable data={rows} columns={columns} caption={`${rows.length} budgets`} loading={loading || tree.isPending} />
      )}
      {adding && <BudgetDialog budgets={budgets} departments={tree.departments.filter((d) => d.status === "active")} onClose={() => setAdding(false)} />}
    </div>
  );
}
