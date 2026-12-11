"use client";

import type { Movement } from "@enzi/domain/stock/ledger";
import { TransferSchema, type Transfer, type Step } from "@enzi/domain/stock/transfer";
import { useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/stock/transfers.json";
import requestedSeed from "@/src/data/seed/warehouse/transfers-requested.json";
import { ledgerRepo, MOVEMENTS_KEY } from "../ledger/data";

export const ALL = { pageSize: 10_000 } as const;

export const transferRepo = createLocalRepository<Transfer>({
  name: "transfers",
  schema: TransferSchema,
  seed: [...seed, ...requestedSeed] as never,
  version: 1,
  idPrefix: "tr",
});
export const transferHooks = createEntityHooks("transfers", transferRepo);

/**
 * Runs one step against the latest stored transfer: its ledger movements go in first (the ledger may refuse them, and then
 * nothing changes), then the transfer is saved. Returns a sentence when it did not happen.
 */
export function useTransferStep() {
  const qc = useQueryClient();
  return async (id: string, run: (t: Transfer, stock: Movement[]) => Step): Promise<string | undefined> => {
    const latest = await transferRepo.get(id);
    if (!latest) return "We could not find this transfer.";
    const step = run(latest, (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items);
    if (!step.ok) return step.error;
    try {
      if (step.movements.length > 0) await ledgerRepo.append(step.movements);
    } catch (e) {
      const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
      return errors ? Object.values(errors).flat()[0] : "The stock could not be moved.";
    }
    await transferRepo.update(id, step.patch);
    await Promise.all([qc.invalidateQueries({ queryKey: ["transfers"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
    return undefined;
  };
}
