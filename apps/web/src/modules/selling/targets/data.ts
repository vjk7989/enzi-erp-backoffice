"use client";

import { SalesTargetSchema, type SalesTarget } from "@enzi/domain/sales/target";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

export const salesTargetRepo = createLocalRepository<SalesTarget>({ name: "sales-targets", schema: SalesTargetSchema, seed: [], version: 1 });
export const salesTargetHooks = createEntityHooks("sales-targets", salesTargetRepo);

export type TargetChange = { place: SalesTarget["place"]; amount: number | undefined };

/** One save for a month: an amount sets the target of that place, no amount removes it. */
export function useSaveTargets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ month, changes }: { month: string; changes: TargetChange[] }) => {
      for (const { place, amount } of changes) {
        const id = `${month}:${place}`;
        if (amount === undefined) await salesTargetRepo.remove(id);
        else if (await salesTargetRepo.get(id)) await salesTargetRepo.update(id, { amount });
        else await salesTargetRepo.createWithId(id, { place, month, amount });
      }
    },
    // also after a failure: the places before it are saved
    onSettled: () => qc.invalidateQueries({ queryKey: ["sales-targets"] }),
  });
}
