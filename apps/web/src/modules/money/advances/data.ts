import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";

import { nextNumber } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { advanceMoney, advanceProblems, AdvanceSchema, type Advance } from "@enzi/domain/finance/supplier-advance";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { poRepo } from "../../buying/purchase-orders/data";

export const advanceRepo = createLocalRepository<Advance>({ name: "money-supplier-advances", schema: AdvanceSchema, seed: [], version: 1 });
export const advanceHooks = createEntityHooks("money-supplier-advances", advanceRepo);

export type AdvanceInput = { poId: string; amount: number; paidOn: string };
export type AdvanceResult = { ok: true; advance: Advance } | { ok: false; error: string };

const ALL = { pageSize: 10_000 } as const;

// One at a time, so two quick calls get two numbers.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Checks the advance, then saves it. A refusal saves nothing. The journal is not posted here: the posting runner
 * posts it (Money › Overview → Post new events), and a closed month becomes its exception.
 */
export function recordAdvance(input: AdvanceInput, ctx: Ctx): Promise<AdvanceResult> {
  const run = async (): Promise<AdvanceResult> => {
    const [po, advances] = await Promise.all([poRepo.get(input.poId), advanceRepo.list(ALL)]);
    if (!po) return { ok: false, error: "We can't find that order." };
    const problem = advanceProblems(po, input.amount, input.paidOn, advances.items, localToday(), ctx.user);
    if (problem) return { ok: false, error: problem };
    const number = nextNumber("ADV", advances.items.map((a) => a.number));
    const advance = await advanceRepo.createWithId(number.toLowerCase(), {
      number,
      poId: po.id,
      supplierId: po.supplierId,
      currency: po.currency,
      amount: input.amount,
      paidOn: input.paidOn,
      status: "open",
      history: [{ at: ctx.at, by: ctx.user.name, text: `${ctx.user.name} recorded an advance of ${advanceMoney(input.amount, po.currency)} for ${po.number}.` }],
    });
    return { ok: true, advance };
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
