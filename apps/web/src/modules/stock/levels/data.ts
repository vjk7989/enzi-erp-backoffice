"use client";

import { StockLevelSchema, type Sales4w, type StockLevel } from "@enzi/domain/stock/levels";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/stock/levels.json";
import salesSeed from "@/src/data/seed/stock/sales-4w.json";

export const ALL = { pageSize: 10_000 } as const;

export const levelRepo = createLocalRepository<StockLevel>({
  name: "stock-levels",
  schema: StockLevelSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "lvl",
});
export const levelHooks = createEntityHooks("stock-levels", levelRepo);

/** Four-week sales per store and SKU: a stand-in until Selling exists. */
export const sales4w: readonly Sales4w[] = salesSeed;

/** The warehouse that supplies the stores, and the company that owns the stock it sends. */
export const WAREHOUSE_ID = "loc-bhiwandi";
export const OWNER_ID = "co-in";
