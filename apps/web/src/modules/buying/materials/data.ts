"use client";

import { MaterialSchema, type Material } from "@enzi/domain";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/materials.json";

export const materialRepo = createLocalRepository<Material>({
  name: "materials",
  schema: MaterialSchema,
  seed: seed as Array<Omit<Material, "createdAt" | "updatedAt">>,
  version: 1,
});

export const materialHooks = createEntityHooks("materials", materialRepo);
