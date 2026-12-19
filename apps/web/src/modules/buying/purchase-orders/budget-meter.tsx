"use client";

import { budgetMeterText, type Budget, type BudgetUse } from "@enzi/domain/procurement/budget";
import { SegmentedProgress } from "@enzi/ui";
import { useProductTree } from "@/src/modules/stock/product-setup/data";
import { useBudgets } from "../budgets/data";

/** Budgets and the "{season} · {department}" label the meter and the order sentences use. */
export function useBudgetLabels() {
  const { budgets } = useBudgets();
  const tree = useProductTree();
  const label = (b: Pick<Budget, "season" | "departmentId">) =>
    `${b.season} · ${tree.departments.find((d) => d.id === b.departmentId)?.name ?? "A department that is no longer listed"}`;
  return { budgets, label };
}

/** How much of a budget is committed, and what this order adds; without a current order it shows the budget alone. */
export function BudgetMeter({ label, use }: { label: string; use: BudgetUse }) {
  return (
    <section aria-label="Budget" className="flex flex-col gap-2">
      <SegmentedProgress
        aria-label={`${use.committedPct + use.thisPct} % of the budget used`}
        total={use.budgetInr}
        segments={[
          { value: use.committedInr, tone: use.over ? "warning" : "ink" },
          { value: use.thisInr, tone: use.over ? "warning" : "primary" },
        ]}
      />
      <p className="text-sm">{budgetMeterText(label, use)}</p>
    </section>
  );
}
