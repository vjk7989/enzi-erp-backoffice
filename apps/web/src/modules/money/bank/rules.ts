import { useMemo } from "react";

import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { can } from "@enzi/domain/access";
import { bankPostAccounts } from "@enzi/domain/finance/bank-account";
import { BankRuleSchema, type BankRule } from "@enzi/domain/finance/bank-rule";
import type { ChartAccount } from "@enzi/domain/finance/books";
import { chartFrom } from "@enzi/domain/finance/chart";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { bankRepo } from "./data";

export const ruleRepo = createLocalRepository<BankRule>({ name: "bank-rules", schema: BankRuleSchema, seed: [], version: 1, idPrefix: "brule" });
export const ruleHooks = createEntityHooks("bank-rules", ruleRepo);

const ALL = { pageSize: 10_000 } as const;

export function useRules() {
  const q = ruleHooks.useList(ALL);
  const rules = useMemo(() => q.data?.items ?? [], [q.data]);
  return { rules, isPending: q.isPending, isError: q.isError, refetch: q.refetch };
}

/** The rules whose account can still be posted to; a retired or disallowed one is skipped. */
export function usableRules(rules: readonly BankRule[], chart: readonly ChartAccount[]): BankRule[] {
  const allowed = new Set(bankPostAccounts(chart).map((c) => c.code));
  return rules.filter((r) => allowed.has(r.ledgerCode));
}

/** "Money out containing 'BANK CHARGES' → 6500 Bank charges". */
export function ruleSentence(rule: Pick<BankRule, "direction" | "text" | "ledgerCode">, chart: readonly ChartAccount[]): string {
  const name = chart.find((c) => c.code === rule.ledgerCode)?.name ?? "";
  return `Money ${rule.direction} containing '${rule.text}' → ${rule.ledgerCode} ${name}`.trim();
}

export type RuleInput = Pick<BankRule, "accountId" | "text" | "direction" | "ledgerCode" | "storeId">;
type Done = { ok: true } | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });
const NOT_ALLOWED = "Only finance or the founder can change bank rules.";

/** Adds a rule, or changes the rule `id`. Nothing is posted and posted lines stay as they are. */
export async function saveRule(input: RuleInput, ctx: Ctx, id?: string): Promise<Done> {
  if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
  const text = BankRuleSchema.shape.text.safeParse(input.text);
  if (!text.success) return refuse(text.error.issues[0]!.message);
  const account = await bankRepo.get(input.accountId);
  if (!account) return refuse("We could not find this bank account.");
  const chart = chartFrom((await accountRepo.list(ALL)).items);
  const chosen = bankPostAccounts(chart).find((c) => c.code === input.ledgerCode);
  if (!chosen) return refuse("Choose an account.");
  const storeKept = account.companyId === "co-in" && (chosen.type === "income" || chosen.type === "expense");
  const rule = { ...input, text: text.data, storeId: storeKept ? input.storeId : undefined };
  if (id === undefined) await ruleRepo.create(rule);
  else await ruleRepo.update(id, rule);
  return { ok: true };
}

export async function deleteRule(id: string, ctx: Ctx): Promise<Done> {
  if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
  await ruleRepo.remove(id);
  return { ok: true };
}
