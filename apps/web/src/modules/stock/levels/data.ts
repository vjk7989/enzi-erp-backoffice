"use client";

import { StockLevelSchema, storeSales4w, type StockLevel } from "@enzi/domain/stock/levels";
import { localToday } from "@enzi/domain/dates";
import { useMemo } from "react";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/stock/levels.json";
import { useMovements } from "../ledger/data";

export const ALL = { pageSize: 10_000 } as const;

export const levelRepo = createLocalRepository<StockLevel>({
  name: "stock-levels",
  schema: StockLevelSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "lvl",
});
export const levelHooks = createEntityHooks("stock-levels", levelRepo);

/** Four-week store sales per store and SKU, from the ledger; a new till sale moves it at once. */
export function useSales4w() {
  const movements = useMovements().data;
  return useMemo(() => storeSales4w(movements ?? [], localToday()), [movements]);
}

/** The warehouse that supplies the stores, and the company that owns the stock it sends. */
export const WAREHOUSE_ID = "loc-bhiwandi";
export const OWNER_ID = "co-in";
