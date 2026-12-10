"use client";

import { PriceListSchema, type PriceListEntry } from "@enzi/domain/procurement/price-list";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/price-lists.json";

export const priceListRepo = createLocalRepository<PriceListEntry>({
  name: "price-lists",
  schema: PriceListSchema,
  seed: seed as Array<Omit<PriceListEntry, "createdAt" | "updatedAt">>,
  version: 1,
});

export const priceListHooks = createEntityHooks("price-lists", priceListRepo);
