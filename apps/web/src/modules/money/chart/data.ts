import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import accountsSeed from "@/src/data/seed/money/accounts.json";

import { AccountSchema, chartFrom, type Account } from "@enzi/domain/finance/chart";
import type { Location } from "@enzi/domain";
import { useMemo } from "react";

export const accountRepo = createLocalRepository<Account>({
  name: "money-accounts",
  schema: AccountSchema,
  seed: accountsSeed as unknown as Omit<Account, "createdAt" | "updatedAt">[],
  version: 1,
  idPrefix: "acc",
});
export const accountHooks = createEntityHooks("money-accounts", accountRepo);

const ALL = { pageSize: 10_000 } as const;

/** The live chart (system accounts plus the saved ones) and the saved account records. */
export function useChart() {
  const q = accountHooks.useList(ALL);
  const records = q.data?.items ?? [];
  // Stable until the data changes: a table resets to its first page when its rows change identity.
  const chart = useMemo(() => chartFrom(q.data?.items ?? []), [q.data]);
  return { chart, records, isPending: q.isPending, isError: q.isError };
}

/** Ids of the active stores, sorted by name. */
export const storeIdsOf = (locations: readonly Location[]): string[] =>
  locations
    .filter((l) => l.kind === "store" && l.status !== "inactive")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((l) => l.id);
