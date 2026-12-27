"use client";

import { IncomingShipmentSchema, type IncomingShipment } from "@enzi/domain/warehouse/incoming";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/incoming-shipments.json";

export const incomingRepo = createLocalRepository<IncomingShipment>({
  name: "incoming-shipments",
  schema: IncomingShipmentSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "ish",
});
export const incomingHooks = createEntityHooks("incoming-shipments", incomingRepo);
