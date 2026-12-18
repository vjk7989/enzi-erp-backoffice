"use client";

import { localToday } from "@enzi/domain/dates";
import { HsnCodeSchema, rateText, ruleOn, type HsnCode } from "@enzi/domain/product/hsn";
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

/** "T-shirts and vests, knitted · 5% up to ₹2,500 a piece, else 18%" for a known code, else undefined. */
export function hsnHint(code: string, codes: HsnCode[]): string | undefined {
  const record = codes.find((c) => c.code === code.trim());
  if (!record) return undefined;
  const hit = ruleOn(record, localToday());
  return "rule" in hit ? `${record.description} · ${rateText(hit.rule)}` : record.description;
}

export function useHsnCodes() {
  const q = hsnHooks.useList(ALL);
  return { codes: q.data?.items ?? [], isPending: q.isPending };
}
