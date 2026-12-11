"use client";

import { ShipmentSchema, type Shipment } from "@enzi/domain/sales/shipment";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/selling/shipments.json";

export const shipmentRepo = createLocalRepository<Shipment>({
  name: "shipments",
  schema: ShipmentSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "shp",
});
export const shipmentHooks = createEntityHooks("shipments", shipmentRepo);
export const SHIPMENTS_KEY = "shipments";
