import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/budgets.json";
import { BudgetSchema, type Budget } from "@enzi/domain/procurement/budget";

export const budgetRepo = createLocalRepository<Budget>({
  name: "budgets",
  schema: BudgetSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "bud",
});
export const budgetHooks = createEntityHooks("budgets", budgetRepo);

const ALL = { pageSize: 500 };

export function useBudgets(): { budgets: Budget[]; loading: boolean } {
  const { data, isLoading } = budgetHooks.useList(ALL);
  return { budgets: data?.items ?? [], loading: isLoading };
}
