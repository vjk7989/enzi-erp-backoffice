"use client";

import { SupplierSchema, type Supplier } from "@enzi/domain";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/suppliers.json";

export const supplierRepo = createLocalRepository<Supplier>({
  name: "suppliers",
  schema: SupplierSchema,
  seed: seed as Array<Omit<Supplier, "createdAt" | "updatedAt">>,
  version: 1,
});

export const supplierHooks = createEntityHooks("suppliers", supplierRepo);

export const ALL = { pageSize: 10_000 } as const;
