import { ValidationError } from "@enzi/domain";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { bringBack, leftovers, type LeftoverRow } from "@enzi/domain/production/leftover";
import { useQueryClient } from "@tanstack/react-query";

import { locationRepo, useMasters } from "../../buying/masters";
import { ALL_ROWS, poHooks, poRepo } from "../../buying/purchase-orders/data";
import { supplierRepo } from "../../buying/suppliers/data";
import { ledgerRepo, MOVEMENTS_KEY, useMovements } from "../../stock/ledger/data";
import { ALL } from "../../stock/styles/data";
import { productionOrderHooks, productionOrderRepo } from "../production-orders/data";
import { serial } from "../tech-packs/data";

const ALL_PAGES = { pageSize: Number.MAX_SAFE_INTEGER };

export type Back = { qty: number; toLocationId: string; note?: string };
export const rowKey = (r: LeftoverRow) => [r.locationId, r.materialId, r.lotId ?? "", r.ownerId].join("|");

/** What is left of our materials at every factory. */
export function useLeftovers() {
  const pos = poHooks.useList(ALL_ROWS);
  const orders = productionOrderHooks.useList(ALL);
  const movements = useMovements();
  const m = useMasters();
  const failed = pos.isError || orders.isError || movements.isError;
  const loading = !failed && (pos.isPending || orders.isPending || movements.isPending || m.loading);
  const rows = loading || failed ? [] : leftovers({ movements: movements.data!, suppliers: m.suppliers, pos: pos.data!.items, productionOrders: orders.data!.items });
  return { rows, loading, failed };
}

/** Brings material back. Everything is re-read inside the queue, so it never moves what is no longer free. */
export function useBringBack() {
  const qc = useQueryClient();
  return (key: string, input: Back, ctx: Ctx): Promise<string | undefined> =>
    serial(async () => {
      const [movements, suppliers, pos, orders, places] = await Promise.all([
        ledgerRepo.list(ALL_PAGES),
        supplierRepo.list(ALL_PAGES),
        poRepo.list(ALL_PAGES),
        productionOrderRepo.list(ALL_PAGES),
        locationRepo.list(ALL_PAGES),
      ]);
      const row = leftovers({ movements: movements.items, suppliers: suppliers.items, pos: pos.items, productionOrders: orders.items }).find((r) => rowKey(r) === key);
      if (!row) return "That material is no longer at the factory.";
      const r = bringBack(row, input, ctx, places.items);
      if (!r.ok) return r.error;
      try {
        await ledgerRepo.append(r.patch);
      } catch (e) {
        const why = e instanceof ValidationError ? Object.values(e.fieldErrors).flat()[0] : e instanceof Error ? e.message : undefined;
        return why ?? "The stock could not be written.";
      }
      await qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
      return undefined;
    });
}
