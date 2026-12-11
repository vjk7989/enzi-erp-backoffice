"use client";

import { PickShortSchema, type PickShort } from "@enzi/domain/warehouse/pick";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

export const pickShortRepo = createLocalRepository<PickShort>({
  name: "pick-shorts",
  schema: PickShortSchema as never,
  seed: [] as never,
  version: 1,
  idPrefix: "psh",
});
export const pickShortHooks = createEntityHooks("pick-shorts", pickShortRepo);
