"use client";

import { BusinessCustomerSchema, businessHistory, businessProblem, type BusinessCustomer, type BusinessCustomerInput } from "@enzi/domain/sales/business";
import { useQueryClient } from "@tanstack/react-query";
import type { Actor } from "@enzi/domain/procurement/requisition";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/selling/business-customers.json";

export const businessRepo = createLocalRepository<BusinessCustomer>({
  name: "business-customers",
  schema: BusinessCustomerSchema,
  seed: seed as Array<Omit<BusinessCustomer, "createdAt" | "updatedAt">>,
  version: 1,
});

export const businessHooks = createEntityHooks("business-customers", businessRepo);

export const ALL = { pageSize: 10_000 } as const;

export type SaveResult = { ok: true; row: BusinessCustomer } | { ok: false; error: string };

let tail: Promise<unknown> = Promise.resolve();
/** Runs check-then-write work one at a time, so two saves cannot both use the same GSTIN. */
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

/** Checks against fresh reads, then adds (no `id`) or saves the customer with its history. */
export function useSaveBusiness() {
  const qc = useQueryClient();
  return async (id: string | undefined, change: (before: BusinessCustomer | undefined) => BusinessCustomerInput, user: Actor): Promise<SaveResult> => {
    const result = await serial(async (): Promise<SaveResult> => {
      const before = id ? await businessRepo.get(id) : undefined;
      const next = change(before);
      const error = businessProblem(next, before, (await businessRepo.list(ALL)).items, user);
      if (error) return { ok: false, error };
      const history = businessHistory(next, before, { user, at: new Date().toISOString() });
      const row = before ? await businessRepo.update(before.id, { ...next, history }) : await businessRepo.create({ ...next, history });
      return { ok: true, row };
    });
    await qc.invalidateQueries({ queryKey: ["business-customers"] });
    return result;
  };
}
