"use client";

import { OrderSchema, type Order } from "@enzi/domain/sales/order";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/selling/orders.json";

export const ALL = { pageSize: 10_000 } as const;

export const orderRepo = createLocalRepository<Order>({
  name: "sales-orders",
  schema: OrderSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "ord",
});
export const orderHooks = createEntityHooks("sales-orders", orderRepo);
