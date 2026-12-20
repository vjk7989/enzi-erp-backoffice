"use client";

import { TransferDocSchema, type TransferDoc } from "@enzi/domain/warehouse/transfer-doc";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

/** The tax invoice of a stock transfer between own GSTINs; one per transfer, found by `transferId`. */
export const transferDocRepo = createLocalRepository<TransferDoc>({
  name: "transfer-docs",
  schema: TransferDocSchema as never,
  seed: [] as never,
  version: 1,
  idPrefix: "std",
});
export const transferDocHooks = createEntityHooks("transfer-docs", transferDocRepo);

/** The page of a transfer's tax invoice (the id is the transfer's, not the document's). */
export const transferDocHref = (transferId: string) => `/warehouse/transfer-docs/view?id=${encodeURIComponent(transferId)}`;
