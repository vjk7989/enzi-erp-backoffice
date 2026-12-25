import { ValidationError, type ListQuery, type Page } from "@enzi/domain";
import {
  MovementSchema,
  balances,
  validateMovementBatch,
  type BalanceFilter,
  type Movement,
  type NewMovement,
} from "@enzi/domain/stock/ledger";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createLocalRepository } from "@/src/data/local-store";
import orderSeed from "@/src/data/seed/selling/order-movements.json";
import shippedSeed from "@/src/data/seed/selling/shipped-movements.json";
import posSeed from "@/src/data/seed/selling/pos-movements.json";
import returnSeed from "@/src/data/seed/selling/return-movements.json";
import materialSeed from "@/src/data/seed/stock/material-movements.json";
import customsSeed from "@/src/data/seed/stock/customs-movements.json";
import openingSeed from "@/src/data/seed/stock/movements.json";
import historySeed from "@/src/data/seed/stock/sales-history-movements.json";
import receiptSeed from "@/src/data/seed/stock/receipt-movements.json";
import transferSeed from "@/src/data/seed/stock/transfer-movements.json";
import putawaySeed from "@/src/data/seed/warehouse/putaway-movements.json";

/** The ledger is append-only: a mistake is corrected with a reversing movement, never an edit. */
export interface LedgerRepository {
  list(query?: ListQuery): Promise<Page<Movement>>;
  get(id: string): Promise<Movement | undefined>;
  /** Writes every movement of the batch, or none. Throws ValidationError with the reasons. */
  append(batch: NewMovement[]): Promise<Movement[]>;
}

const store = createLocalRepository<Movement>({
  name: "stock-movements",
  schema: MovementSchema,
  seed: [...openingSeed, ...transferSeed, ...receiptSeed, ...orderSeed, ...shippedSeed, ...posSeed, ...returnSeed, ...putawaySeed, ...historySeed, ...materialSeed, ...customsSeed] as never,
  version: 1,
  idPrefix: "mv",
});

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };
const all = async () => (await store.list(ALL)).items;

let queue: Promise<unknown> = Promise.resolve(); // one append at a time, so two batches cannot both pass the check

export const ledgerRepo: LedgerRepository = {
  list: (query) => store.list(query),
  get: (id) => store.get(id),
  append(batch) {
    const run = async (): Promise<Movement[]> => {
      const now = new Date().toISOString();
      const errors: Record<string, string[]> = {};
      batch.forEach((m, i) => {
        const res = MovementSchema.safeParse({ ...m, id: "check", createdAt: now, updatedAt: now });
        if (!res.success) {
          for (const issue of res.error.issues) (errors[`${i}.${issue.path.join(".")}`] ??= []).push(issue.message);
        }
      });
      if (Object.keys(errors).length > 0) throw new ValidationError(errors);
      const problems = validateMovementBatch(await all(), batch);
      if (problems.length > 0) throw new ValidationError({ _: problems });
      if (batch.length === 0) return [];
      return (await store.saveAll({ create: batch, update: [] })).created;
    };
    const result = queue.then(run);
    queue = result.catch(() => undefined);
    return result;
  },
};

export const MOVEMENTS_KEY = "stock-movements";

/** Movements, newest first. */
export function useMovements(filter: BalanceFilter = {}) {
  return useQuery({
    queryKey: [MOVEMENTS_KEY, "movements", filter],
    queryFn: async () => {
      const rows = (await all()).filter(
        (m) =>
          (filter.skuId === undefined || m.skuId === filter.skuId) &&
          (filter.locationId === undefined || m.locationId === filter.locationId) &&
          (filter.binId === undefined || m.binId === filter.binId) &&
          (filter.state === undefined || m.state === filter.state) &&
          (filter.ownerId === undefined || m.ownerId === filter.ownerId),
      );
      return rows.sort((a, b) => b.at.localeCompare(a.at) || b.createdAt.localeCompare(a.createdAt));
    },
  });
}

export function useBalances(filter: BalanceFilter = {}) {
  return useQuery({
    queryKey: [MOVEMENTS_KEY, "balances", filter],
    queryFn: async () => balances(await all(), filter),
  });
}

export function useAppendMovements() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (batch: NewMovement[]) => ledgerRepo.append(batch),
    onSuccess: () => qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] }),
  });
}
