"use client";

import { HsnCodeSchema, type HsnCode } from "@enzi/domain/product/hsn";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/stock/hsn-codes.json";

const ALL = { pageSize: 10_000 };

export const hsnRepo = createLocalRepository<HsnCode>({
  name: "hsn-codes",
  schema: HsnCodeSchema,
  seed: seed as Array<Omit<HsnCode, "createdAt" | "updatedAt">>,
  version: 1,
  idPrefix: "hsn",
});
export const hsnHooks = createEntityHooks("hsn-codes", hsnRepo);

export async function loadHsnCodes(): Promise<HsnCode[]> {
  return (await hsnRepo.list(ALL)).items;
}

export function useHsnCodes() {
  const q = hsnHooks.useList(ALL);
  return { codes: q.data?.items ?? [], isPending: q.isPending };
}
