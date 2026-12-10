"use client";

import { PoTemplateSchema, type PoTemplate } from "@enzi/domain/procurement/po-template";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/po-templates.json";

export const templateRepo = createLocalRepository<PoTemplate>({
  name: "po-templates",
  schema: PoTemplateSchema,
  seed: seed as Array<Omit<PoTemplate, "createdAt" | "updatedAt">>,
  version: 1,
});

export const templateHooks = createEntityHooks("po-templates", templateRepo);
