import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/requisitions.json";

import { RequisitionSchema, type Requisition } from "@enzi/domain/procurement/requisition";

export const requisitionRepo = createLocalRepository({
  name: "requisitions",
  schema: RequisitionSchema,
  seed: seed as unknown as Omit<Requisition, "createdAt" | "updatedAt">[],
  version: 1,
});

export const requisitionHooks = createEntityHooks("requisitions", requisitionRepo);
