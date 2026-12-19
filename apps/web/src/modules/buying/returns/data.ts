import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/returns.json";
import { ReturnNoteSchema, recordSupplierCredit, type ReturnNote } from "@enzi/domain/procurement/return-note";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";

export const returnRepo = createLocalRepository<ReturnNote>({
  name: "returns",
  schema: ReturnNoteSchema,
  seed: seed as never,
  version: 1,
});
export const returnHooks = createEntityHooks("returns", returnRepo);

export const ALL_ROWS = { pageSize: 500 };

let creditQueue: Promise<unknown> = Promise.resolve();

/** Records the supplier's credit note on one of our notes. Saves run one at a time, each judged against the stored notes. */
export function recordSupplierCreditNow(
  noteId: string,
  input: { ref: string; date: string; amount: number },
  ctx: Ctx,
): Promise<Result<ReturnNote>> {
  const run = async (): Promise<Result<ReturnNote>> => {
    const all = (await returnRepo.list(ALL_ROWS)).items;
    const note = all.find((n) => n.id === noteId);
    if (!note) return { ok: false, error: "We could not find this note." };
    const r = recordSupplierCredit(note, input, all, ctx);
    if (!r.ok) return r;
    return { ok: true, patch: await returnRepo.update(noteId, r.patch) };
  };
  const next = creditQueue.then(run, run);
  creditQueue = next.catch(() => undefined);
  return next;
}
