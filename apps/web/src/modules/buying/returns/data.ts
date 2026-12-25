import { ValidationError } from "@enzi/domain";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/returns.json";
import { ReturnNoteSchema, recordSupplierCredit, sendReturn, type ReturnNote, type SendRow } from "@enzi/domain/procurement/return-note";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import { STYLE_SIZES } from "@enzi/domain/product/style";
import { balances } from "@enzi/domain/stock/ledger";
import { CUSTOMS_FROM, CUSTOMS_TO, skuIdFor } from "@enzi/domain/stock/receipt-stock";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { materialRepo } from "../materials/data";
import { poRepo } from "../purchase-orders/data";

export const returnRepo = createLocalRepository<ReturnNote>({
  name: "returns",
  schema: ReturnNoteSchema,
  seed: seed as never,
  version: 1,
});
export const returnHooks = createEntityHooks("returns", returnRepo);

export const ALL_ROWS = { pageSize: 500 };

let queue: Promise<unknown> = Promise.resolve();

/** Saves run one at a time, so each is judged against what the one before it stored. */
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/** Records the supplier's credit note on one of our notes. */
export function recordSupplierCreditNow(
  noteId: string,
  input: { ref: string; date: string; amount: number },
  ctx: Ctx,
): Promise<Result<ReturnNote>> {
  return inTurn(async (): Promise<Result<ReturnNote>> => {
    const all = (await returnRepo.list(ALL_ROWS)).items;
    const note = all.find((n) => n.id === noteId);
    if (!note) return { ok: false, error: "We could not find this note." };
    const r = recordSupplierCredit(note, input, all, ctx);
    if (!r.ok) return r;
    return { ok: true, patch: await returnRepo.update(noteId, r.patch) };
  });
}

/**
 * Sends a goods return: the stock leaves the ledger in one batch, then the note is updated. When an earlier try wrote the
 * stock but not the note, only the note is completed, from what left.
 */
export function sendReturnNow(noteId: string, rows: readonly SendRow[], locationId: string, ctx: Ctx): Promise<Result<ReturnNote>> {
  return inTurn(async (): Promise<Result<ReturnNote>> => {
    const note = await returnRepo.get(noteId);
    if (!note) return { ok: false, error: "We could not find this note." };
    const po = await poRepo.get(note.poId);
    if (!po) return { ok: false, error: "We could not find the purchase order." };
    const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
    const skuIdsByLine = note.lines.map(({ materialId }) => {
      const m = materials.find((x) => x.id === materialId);
      if (m?.kind !== "garment") return materialId ? [materialId] : [];
      return m.styleCode && m.colourCode ? STYLE_SIZES.map((size) => skuIdFor(m.styleCode!, m.colourCode!, size)) : [];
    });
    const ledger = (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
    const gone = ledger.filter((m) => m.kind === "supplier-return" && m.refId === noteId);

    if (gone.length > 0) {
      const left = gone.map((m) => ({ skuId: m.skuId, state: m.state as SendRow["state"], have: -m.qty, qty: -m.qty }));
      const done = sendReturn(note, left, { ownerId: gone[0]!.ownerId, locationId: gone[0]!.locationId, skuIdsByLine }, { ...ctx, at: gone[0]!.at });
      if (!done.ok) return done;
      return { ok: true, patch: await returnRepo.update(noteId, done.patch.patch) };
    }

    const ownerId = po.companyId;
    const skuIds = new Set(skuIdsByLine.flat());
    const ours = ledger.filter((m) => skuIds.has(m.skuId));
    if (
      note.status === "raised" &&
      ownerId === CUSTOMS_FROM &&
      !balances(ours, { ownerId }).some((b) => b.qty > 0) &&
      ours.some((m) => m.kind === "owner-change" && m.ownerId === CUSTOMS_TO && m.qty > 0)
    ) {
      return { ok: false, error: "These goods were cleared to ENZI India, so they cannot go back on this order." };
    }
    // What each row has is read again here; what was on screen may be stale.
    const stock = balances(ours, { locationId, ownerId });
    const fresh = rows.map((r) => ({
      ...r,
      have: stock.find((b) => b.skuId === r.skuId && b.state === r.state && (b.binId ?? "") === (r.binId ?? "") && (b.lotId ?? "") === (r.lotId ?? ""))?.qty ?? 0,
    }));
    const r = sendReturn(note, fresh, { ownerId, locationId, skuIdsByLine }, ctx);
    if (!r.ok) return r;
    try {
      await ledgerRepo.append(r.patch.movements);
    } catch (e) {
      const why = e instanceof ValidationError ? Object.values(e.fieldErrors).flat()[0] : undefined;
      return { ok: false, error: why ?? "The stock could not be written." };
    }
    return { ok: true, patch: await returnRepo.update(noteId, r.patch.patch) };
  });
}
