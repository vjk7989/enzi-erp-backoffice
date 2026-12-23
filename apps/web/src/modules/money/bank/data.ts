import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/money/bank-accounts.json";

import { can } from "@enzi/domain/access";
import { BankAccountSchema, nextLedgerCode, type BankAccount } from "@enzi/domain/finance/bank-account";
import { chartFrom } from "@enzi/domain/finance/chart";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { serial } from "../../making/tech-packs/data";
import { accountRepo } from "../chart/data";

export const bankRepo = createLocalRepository<BankAccount>({
  name: "bank-accounts",
  schema: BankAccountSchema,
  seed: seed as unknown as Omit<BankAccount, "createdAt" | "updatedAt">[],
  version: 1,
  idPrefix: "bank",
});
export const bankHooks = createEntityHooks("bank-accounts", bankRepo);

/** 1100 is each company's main account: a system chart account that keeps its own name. */
export const MAIN_CODE = "1100";
const ALL = { pageSize: 10_000 } as const;

export type BankValues = Pick<BankAccount, "name" | "companyId" | "kind" | "bankName" | "last4" | "startOn">;
export type BankResult = { ok: true; account: BankAccount } | { ok: false; error: string };

/**
 * Adds an account (with its own chart account) or saves changes to `id`. The chart account is written
 * first and put back if the bank record then fails, so neither stays alone.
 */
export function saveBankAccount(values: BankValues, ctx: Ctx, id?: string): Promise<BankResult> {
  return serial(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can change bank accounts." };
    const records = (await accountRepo.list(ALL)).items;
    const name = values.name.trim();

    if (id === undefined) {
      const next = nextLedgerCode(chartFrom(records));
      if (!next.ok) return next;
      const ledger = await accountRepo.create({ code: next.code, name, type: "asset", subType: "cash", status: "active" });
      try {
        return { ok: true, account: await bankRepo.create({ ...values, name, ledgerCode: next.code }) };
      } catch (error) {
        await accountRepo.remove(ledger.id);
        throw error;
      }
    }

    const before = await bankRepo.get(id);
    if (!before) return { ok: false, error: "We could not find this bank account." };
    if (before.ledgerCode === MAIN_CODE && values.companyId !== before.companyId) return { ok: false, error: "The main bank account stays with its company." };
    const ledger = before.ledgerCode === MAIN_CODE ? undefined : records.find((r) => r.code === before.ledgerCode);
    if (ledger) await accountRepo.update(ledger.id, { name });
    try {
      return { ok: true, account: await bankRepo.update(id, { ...values, name }) };
    } catch (error) {
      if (ledger) await accountRepo.update(ledger.id, { name: ledger.name });
      throw error;
    }
  });
}
