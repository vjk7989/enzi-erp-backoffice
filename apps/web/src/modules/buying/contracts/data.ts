"use client";

import { localToday } from "@enzi/domain/dates";
import type { AttentionItem } from "@enzi/domain/activity";
import { ContractSchema, contractAttention, type Contract } from "@enzi/domain/procurement/contract";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/contracts.json";
import { ALL, supplierHooks } from "../suppliers/data";

export const contractRepo = createLocalRepository<Contract>({
  name: "contracts",
  schema: ContractSchema,
  seed: seed as Array<Omit<Contract, "createdAt" | "updatedAt">>,
  version: 1,
});

export const contractHooks = createEntityHooks("contracts", contractRepo);

export const today = () => localToday();

/** Attention items for contracts that are expiring or ended and not renewed; for Today and Needs attention. */
export function useContractAttention(): AttentionItem[] {
  const { data: contracts } = contractHooks.useList(ALL);
  const { data: suppliers } = supplierHooks.useList(ALL);
  const name = (id: string) => suppliers?.items.find((s) => s.id === id)?.name ?? "A supplier";
  return (contracts?.items ?? [])
    .map((c) => contractAttention(c, name(c.supplierId), today()))
    .filter((a): a is AttentionItem => a !== undefined);
}
