import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { nextNumber } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { advanceMoney, advanceProblems, AdvanceSchema, postAdvance, type Advance } from "@enzi/domain/finance/supplier-advance";
import type { RateRow } from "@enzi/domain/finance/money";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { poRepo } from "../../buying/purchase-orders/data";
import { bookRepo, postJournals } from "../data";

export const advanceRepo = createLocalRepository<Advance>({ name: "money-supplier-advances", schema: AdvanceSchema, seed: [], version: 1 });
export const advanceHooks = createEntityHooks("money-supplier-advances", advanceRepo);

export type AdvanceInput = { poId: string; amount: number; paidOn: string };
export type AdvanceResult = { ok: true; advance: Advance; journalNumber?: string } | { ok: false; error: string };

const ALL = { pageSize: 10_000 } as const;
const CLOSED = /is closed; nothing can be posted/;

// postJournals runs in the shared serial queue, so waiting on it from inside that queue would never finish; this one is its own.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Checks the advance, posts its journal in the Singapore book, then saves the record with the journal number. A refusal saves nothing.
 * A paid-on date in a closed month is saved without a journal: the books stay as they are and finance decides what to do.
 * One at a time, on fresh reads.
 */
export function recordAdvance(input: AdvanceInput, rates: readonly RateRow[], ctx: Ctx): Promise<AdvanceResult> {
  const run = async (): Promise<AdvanceResult> => {
    const [po, advances, books] = await Promise.all([poRepo.get(input.poId), advanceRepo.list(ALL), bookRepo.list(ALL)]);
    if (!po) return { ok: false, error: "We can't find that order." };
    const problem = advanceProblems(po, input.amount, input.paidOn, advances.items, localToday(), ctx.user);
    if (problem) return { ok: false, error: problem };
    const number = nextNumber("ADV", advances.items.map((a) => a.number));
    const id = number.toLowerCase();
    const base = {
      number,
      poId: po.id,
      supplierId: po.supplierId,
      currency: po.currency,
      amount: input.amount,
      paidOn: input.paidOn,
      status: "open" as const,
      history: [{ at: ctx.at, by: ctx.user.name, text: `${ctx.user.name} recorded an advance of ${advanceMoney(input.amount, po.currency)} for ${po.number}.` }],
    };
    const posted = postAdvance({ advance: { ...base, id }, rates, books: books.items });
    if ("refusal" in posted) return { ok: false, error: posted.refusal };
    const res = await postJournals(posted.drafts.map((d) => ({ ...d, by: ctx.user.id, at: ctx.at })), ctx);
    if (!res.ok) {
      const error = res.refusals.map((r) => r.error).join(" ");
      if (res.refusals.every((r) => CLOSED.test(r.error))) return { ok: true, advance: await advanceRepo.createWithId(id, base) };
      return { ok: false, error };
    }
    const journalNumber = res.posted[0]?.number;
    if (!journalNumber) return { ok: false, error: "This advance is already posted." };
    return { ok: true, advance: await advanceRepo.createWithId(id, { ...base, journalNumber }), journalNumber };
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
