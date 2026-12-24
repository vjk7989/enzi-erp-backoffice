import { can } from "@enzi/domain/access";
import { isRealDate, localToday } from "@enzi/domain/dates";
import { periodOf } from "@enzi/domain/finance/calendar";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { fxRepo } from "../../buying/masters";
import { serial } from "../../making/tech-packs/data";
import { bookRepo, periodRepo } from "../data";
import type { ActionResult } from "../periods/data";

const ALL = { pageSize: 10_000 } as const;
const NOT_ALLOWED = "Only finance or the founder can change exchange rates.";
const GONE = "This rate is no longer listed.";

export type RateInput = { date: string; from: string; to: string; rate: number };

/** The first of `dates` that falls in a month closed in either book, as a refusal. */
async function closedProblem(dates: readonly string[]): Promise<string | undefined> {
  const [periods, books] = await Promise.all([periodRepo.list(ALL), bookRepo.list(ALL)]);
  for (const date of dates) {
    for (const book of books.items) {
      if (periodOf(periods.items.filter((p) => p.companyId === book.companyId), date)?.status === "closed") {
        return `The month of ${date} is closed for ${book.name}; its rates cannot change.`;
      }
    }
  }
  return undefined;
}

/** Adds a rate, or changes the rate `id`. */
export function saveRate({ id, date, from, to, rate }: RateInput & { id?: string }, ctx: Ctx): Promise<ActionResult> {
  return serial(async () => {
    const refuse = (error: string): ActionResult => ({ ok: false, error });
    if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
    if (!isRealDate(date)) return refuse("Pick a date.");
    if (from === to) return refuse("Pick two different currencies.");
    if (!(Number.isFinite(rate) && rate > 0)) return refuse("Enter a rate above zero.");
    if (date > localToday()) return refuse("The date cannot be after today.");
    const rows = (await fxRepo.list(ALL)).items;
    const old = id === undefined ? undefined : rows.find((r) => r.id === id);
    if (id !== undefined && !old) return refuse(GONE);
    const closed = await closedProblem(old ? [old.date, date] : [date]);
    if (closed) return refuse(closed);
    if (rows.some((r) => r.id !== id && r.date === date && r.from === from && r.to === to)) {
      return refuse(`A ${from}→${to} rate for ${date} is already listed.`);
    }
    if (old) await fxRepo.update(old.id, { date, from, to, rate });
    else await fxRepo.create({ date, from, to, rate });
    return { ok: true };
  });
}

export function deleteRate(id: string, ctx: Ctx): Promise<ActionResult> {
  return serial(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: NOT_ALLOWED };
    const old = await fxRepo.get(id);
    if (!old) return { ok: false, error: GONE };
    const closed = await closedProblem([old.date]);
    if (closed) return { ok: false, error: closed };
    await fxRepo.remove(id);
    return { ok: true };
  });
}
