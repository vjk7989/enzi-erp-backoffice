import { localToday } from "@enzi/domain/dates";
import { periodOf, type Period } from "@enzi/domain/finance/calendar";
import { lockProblem, moduleOf, movesForward, type LockModule } from "@enzi/domain/finance/locks";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { serial } from "../../making/tech-packs/data";
import { draftRepo, lockRepo } from "../data";
import { loadPostingData, pendingPostings } from "../posting";
import type { ActionResult } from "./data";

const ALL = { pageSize: 10_000 } as const;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What the new lock would newly shut out, or undefined: dated on or before `through`, after the lock now, in a month not closed.
 * An exception counts by its legs, so an India event that also posts in Singapore counts there; one with no legs built counts for any company.
 */
async function waiting(companyId: string, module: LockModule, current: string | undefined, through: string, periods: readonly Period[]): Promise<string | undefined> {
  const newly = (date: string) => date <= through && (current === undefined || date > current) && periodOf(periods, date)?.status !== "closed";
  const newlyLeg = (l: { companyId: string; date: string }) => l.companyId === companyId && newly(l.date);
  const pending = pendingPostings(await loadPostingData());
  const events = pending.drafts.filter((d) => newlyLeg(d) && moduleOf(d.source.type) === module).length;
  const exceptions = pending.exceptions.filter((e) => moduleOf(e.sourceType) === module && (e.legs ? e.legs.some(newlyLeg) : e.date !== undefined && newly(e.date))).length;
  const drafts = module === "money" ? (await draftRepo.list(ALL)).items.filter(newlyLeg).length : 0;
  const found = [
    ...(events ? [plural(events, "event is not posted", "events are not posted")] : []),
    ...(exceptions ? [plural(exceptions, "posting exception is open", "posting exceptions are open")] : []),
    ...(drafts ? [plural(drafts, "draft journal is unposted", "draft journals are unposted")] : []),
  ];
  return found.length ? `On or before ${through}: ${found.join(", ")}. Clear them before locking.` : undefined;
}

type Target = { companyId: string; module: LockModule };

function change({ companyId, module }: Target, through: string | undefined, reason: string, ctx: Ctx): Promise<ActionResult> {
  return serial(async () => {
    const id = `${companyId}:${module}`;
    const lock = await lockRepo.get(id);
    const periods = (await loadPostingData()).periods.filter((p) => p.companyId === companyId);
    const next = { current: lock?.through, through, reason, periods, today: localToday() };
    const problem = lockProblem(next, ctx.user) ?? (movesForward(next) ? await waiting(companyId, module, next.current, through!, periods) : undefined);
    if (problem) return { ok: false, error: problem };
    const entry = { by: ctx.user.id, at: ctx.at, through, ...(reason.trim() ? { reason: reason.trim() } : {}) };
    const row = { companyId, module, through, history: [...(lock?.history ?? []), entry] };
    if (lock) await lockRepo.update(id, row);
    else await lockRepo.createWithId(id, row);
    return { ok: true };
  });
}

/** Locks a module of one company up to the end of an ended month. An earlier date than now moves the lock back and needs a reason. */
export function setLock(target: Target & { through: string; reason?: string }, ctx: Ctx): Promise<ActionResult> {
  return change(target, target.through, target.reason ?? "", ctx);
}

/** Removes a lock; needs a reason. */
export function clearLock(target: Target & { reason: string }, ctx: Ctx): Promise<ActionResult> {
  return change(target, undefined, target.reason, ctx);
}
