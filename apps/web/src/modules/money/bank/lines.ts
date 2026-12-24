import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { BankLineSchema, type BankLine } from "@enzi/domain/finance/bank-match";
import { importProblems, newLines, parseStatement, type StatementMapping } from "@enzi/domain/finance/bank-statement";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { serial } from "../../making/tech-packs/data";
import { bankRepo } from "./data";
import { runAutoMatch } from "./match";
import { reconciledTo } from "./reconcile";

export const lineRepo = createLocalRepository<BankLine>({ name: "bank-lines", schema: BankLineSchema, seed: [], version: 1, idPrefix: "bline" });
export const lineHooks = createEntityHooks("bank-lines", lineRepo);

export const linesOf = async (accountId: string) => (await lineRepo.list({ filters: { accountId }, pageSize: 100_000 })).items;

export type ImportResult = { ok: true; added: number; alreadyImported: number } | { ok: false; error: string };

/** Adds the statement's new lines, all or none, remembers the column mapping on the account, then auto-matches. */
export async function importStatement(accountId: string, text: string, mapping: StatementMapping, ctx: Ctx): Promise<ImportResult> {
  const result = await serial<ImportResult>(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can import statements." };
    const account = await bankRepo.get(accountId);
    if (!account) return { ok: false, error: "We could not find this bank account." };
    const parsed = parseStatement(text, mapping);
    if ("error" in parsed) return { ok: false, error: parsed.error };
    const { add, alreadyImported } = newLines(parsed.lines, await linesOf(accountId));
    const [problem] = importProblems(add, { startOn: account.startOn, today: localToday(), reconciledTo: await reconciledTo(accountId) });
    if (problem) return { ok: false, error: problem };
    await bankRepo.update(accountId, { mapping });
    const importId = `import-${globalThis.crypto.randomUUID()}`;
    await lineRepo.saveAll({ create: add.map((l) => ({ ...l, accountId, importId })), update: [] });
    return { ok: true, added: add.length, alreadyImported };
  });
  if (result.ok) await runAutoMatch(accountId, ctx);
  return result;
}

/** Takes out every line of one import, unless one is reconciled or its match posted a journal. */
export function removeImport(accountId: string, importId: string, ctx: Ctx): Promise<{ ok: true } | { ok: false; error: string }> {
  return serial(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can remove an import." };
    const lines = (await linesOf(accountId)).filter((l) => l.importId === importId);
    const to = await reconciledTo(accountId);
    if (to && lines.some((l) => l.date <= to)) return { ok: false, error: `This import has lines on or before ${to}, the last reconciled date. Undo that reconciliation first.` };
    if (lines.some((l) => l.match?.posted)) return { ok: false, error: "A line of this import has a posted journal. Undo that match first." };
    for (const line of lines) await lineRepo.remove(line.id);
    return { ok: true };
  });
}
