"use client";

import { RecordRoute } from "@/src/shell/record-route";

import { BudgetDetail } from "@/src/modules/buying/budgets/budget-detail";

export default function Page() {
  return <RecordRoute backHref="/buying/budgets" backLabel="Budgets" render={(id) => <BudgetDetail id={id} />} />;
}
