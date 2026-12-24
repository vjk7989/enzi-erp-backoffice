import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/money/bank-accounts.json";

import { can } from "@enzi/domain/access";
import { BankAccountSchema, nextLedgerCode, type BankAccount } from "@enzi/domain/finance/bank-account";
import { chartFrom } from "@enzi/domain/finance/chart";
import type { ChartAccount } from "@enzi/domain/finance/books";
import { trialBalance, type Journal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { serial } from "../../making/tech-packs/data";
import { accountRepo } from "../chart/data";
import { journalRepo } from "../data";
import { linesOf } from "./lines";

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

/** The account's balance in the books, in minor units. */
export function balanceOf(a: Pick<BankAccount, "companyId" | "ledgerCode">, journals: readonly Journal[], chart: readonly ChartAccount[]): number {
  const rows = trialBalance(journals, { companyId: a.companyId, from: "0001-01-01", to: "9999-12-31" }, chart);
  return rows.find((r) => r.code === a.ledgerCode)?.closing ?? 0;
}

/** Whether any journal of the account's company, reversed ones included, has a line on its ledger code. */
export const hasEntries = (a: Pick<BankAccount, "companyId" | "ledgerCode">, journals: readonly Journal[]): boolean =>
  journals.some((j) => j.companyId === a.companyId && j.lines.some((l) => l.account === a.ledgerCode));
export const HAS_ENTRIES = "This account has entries in the books, so its company cannot change.";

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
    if ((values.companyId !== before.companyId || values.startOn !== before.startOn) && (await linesOf(id)).length > 0) {
      return { ok: false, error: "A statement has been imported, so the company and start date cannot change." };
    }
    if (values.companyId !== before.companyId && hasEntries(before, (await journalRepo.list(ALL)).items)) return { ok: false, error: HAS_ENTRIES };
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
