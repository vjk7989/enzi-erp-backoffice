import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { can } from "@enzi/domain/access";
import { isRealDate, localToday } from "@enzi/domain/dates";
import { BankReconciliationSchema, finishProblems, undoProblem, type BankReconciliation } from "@enzi/domain/finance/bank-reconcile";
import { postingRefusal } from "@enzi/domain/finance/periods";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, periodRepo } from "../data";
import { bankRepo } from "./data";
import { linesOf } from "./lines";

export const reconRepo = createLocalRepository<BankReconciliation>({
  name: "bank-reconciliations",
  schema: BankReconciliationSchema,
  seed: [],
  version: 1,
  idPrefix: "brec",
});
export const reconHooks = createEntityHooks("bank-reconciliations", reconRepo);

const ALL = { pageSize: 10_000 } as const;
export const reconsOf = async (accountId: string) => (await reconRepo.list({ filters: { accountId }, ...ALL })).items;

/** The end date of the latest finished reconciliation among one account's records. */
export const lastReconciled = (recs: readonly BankReconciliation[]) =>
  recs
    .filter((r) => r.status === "finished")
    .map((r) => r.endDate)
    .sort()
    .at(-1);
/** Lines dated on or before this are locked. */
export const reconciledTo = async (accountId: string) => lastReconciled(await reconsOf(accountId));

type Done = { ok: true } | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });
const NOT_ALLOWED = "Only finance or the founder can reconcile.";

let queue: Promise<unknown> = Promise.resolve();
function queued<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}

/** Finishes the statement if, on fresh data, nothing stops it (R9). */
export function finishReconciliation(accountId: string, statement: { endDate: string; closingMinor: number }, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
    const account = await bankRepo.get(accountId);
    if (!account) return refuse("We could not find this bank account.");
    if (!isRealDate(statement.endDate)) return refuse("Choose the statement end date.");
    const [lines, journals, recs] = await Promise.all([linesOf(accountId), journalRepo.list(ALL), reconsOf(accountId)]);
    const problems = finishProblems(account, journals.items, lines, recs, statement, { today: localToday() });
    if (problems.length > 0) return refuse(problems.join(" "));
    await reconRepo.create({ accountId, ...statement, status: "finished", finishedBy: ctx.user.id, finishedAt: ctx.at });
    return { ok: true };
  });
}

/** Undoes the latest reconciliation while its month is open. The record stays, marked undone. */
export function undoReconciliation(id: string, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
    const rec = await reconRepo.get(id);
    const account = rec && (await bankRepo.get(rec.accountId));
    if (!rec || !account) return refuse("We could not find this reconciliation.");
    const [recs, periods] = await Promise.all([reconsOf(rec.accountId), periodRepo.list(ALL)]);
    const periodOpen = postingRefusal(periods.items, account.companyId, rec.endDate) === undefined;
    const problem = undoProblem(rec, recs, { periodOpen });
    if (problem) return refuse(problem);
    await reconRepo.update(id, { status: "undone", undoneBy: ctx.user.id, undoneAt: ctx.at });
    return { ok: true };
  });
}
