"use client";

import { ArrivalSchema, type Arrival } from "@enzi/domain/warehouse/arrival";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/warehouse/arrivals.json";

export const arrivalRepo = createLocalRepository<Arrival>({
  name: "arrivals",
  schema: ArrivalSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "arr",
});
export const arrivalHooks = createEntityHooks("arrivals", arrivalRepo);
