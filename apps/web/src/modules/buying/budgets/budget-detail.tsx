"use client";

import { budgetMeterText, budgetUse, budgetValueInr, countsAgainstBudget } from "@enzi/domain/procurement/budget";
import { poStatusLabel, type PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { Button, DataTable, EmptyState, FactCell, FactRow, SegmentedProgress, Skeleton, formatINR } from "@enzi/ui";
import Link from "next/link";
import { useState, type ComponentProps } from "react";
import { useSession } from "@/src/data/session";
import { recordHref } from "@/src/shell/links";
import { PageHeader } from "@/src/shell/page-header";
import { RecordGate } from "@/src/shell/record-gate";
import { useProductTree } from "@/src/modules/stock/product-setup/data";
import { useMasters } from "../masters";
import { poHooks } from "../purchase-orders/data";
import { BudgetDialog } from "./budgets-page";
import { budgetHooks } from "./data";

export function BudgetDetail({ id }: { id: string }) {
  const { can } = useSession();
  const m = useMasters();
  const tree = useProductTree();
  const { data: budget, isPending } = budgetHooks.useOne(id);
  const { data } = poHooks.useList({ pageSize: 10_000 });
  const [editing, setEditing] = useState(false);

  return (
    <RecordGate
      id={id}
      isPending={isPending || m.loading || tree.isPending}
      record={budget}
      noun="budget"
      back={{ label: "Back to budgets", href: "/buying/budgets" }}
      loading={<Skeleton className="h-40 w-full" aria-busy />}
    >
      {(budget) => {
        const pos: PurchaseOrder[] = data?.items ?? [];
        const department = tree.departments.find((d) => d.id === budget.departmentId)?.name ?? "A department that is no longer listed";
        const label = `${budget.season} · ${department}`;
        const use = budgetUse(budget, pos);
        const counted = pos.filter((p) => p.budgetId === budget.id && countsAgainstBudget(p)).sort((a, b) => b.orderDate.localeCompare(a.orderDate));

        const columns: ComponentProps<typeof DataTable<PurchaseOrder>>["columns"] = [
          {
            id: "number",
            header: "PO number",
            accessorFn: (p) => p.number,
            cell: ({ row }) => (
              <Link href={recordHref("purchase-orders", row.original.id)} className="font-semibold text-primary-text underline">
                {row.original.number}
              </Link>
            ),
          },
          { id: "supplier", header: "Supplier", accessorFn: (p) => m.supplierName(p.supplierId) },
          { id: "status", header: "Status", accessorFn: (p) => poStatusLabel(p) },
          { id: "value", header: "Counted value", meta: { numeric: true }, accessorFn: (p) => formatINR(budgetValueInr(p)) },
        ];

        return (
          <div className="flex flex-col gap-6">
            <PageHeader
              eyebrow="Buying"
              title={label}
              back={{ label: "Buying · Budgets", href: "/buying/budgets" }}
              actions={can("approvals.manage") && <Button onClick={() => setEditing(true)}>Change amount</Button>}
            />
            <FactRow className="max-w-lg">
              <FactCell label="Budget" value={formatINR(budget.amountInr)} />
              <FactCell label="Committed" value={formatINR(use.committedInr)} />
              <FactCell label="Left" value={formatINR(use.leftInr)} highlight={use.over} />
            </FactRow>
            <div className="flex max-w-lg flex-col gap-2">
              <SegmentedProgress aria-label={`${use.committedPct} % of the budget used`} total={budget.amountInr} segments={[{ value: use.committedInr, tone: use.over ? "warning" : "ink" }]} />
              <p className="text-sm">{budgetMeterText(label, use)}</p>
            </div>
            <section className="flex flex-col gap-2">
              <h2 className="font-display text-base font-semibold">Orders counted</h2>
              {counted.length === 0 ? (
                <EmptyState title="No orders use this budget yet." />
              ) : (
                <DataTable data={counted} columns={columns} caption={`${counted.length} orders counted`} />
              )}
            </section>
            {editing && <BudgetDialog existing={budget} budgets={[budget]} departments={tree.departments} onClose={() => setEditing(false)} />}
          </div>
        );
      }}
    </RecordGate>
  );
}
