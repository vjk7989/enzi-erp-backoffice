"use client";

import { TransferBatchSchema, type TransferBatch } from "@enzi/domain/warehouse/transfer-batch";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

export const transferBatchRepo = createLocalRepository<TransferBatch>({
  name: "transfer-batches",
  schema: TransferBatchSchema as never,
  seed: [] as never,
  version: 1,
  idPrefix: "tb",
});
export const transferBatchHooks = createEntityHooks("transfer-batches", transferBatchRepo);
