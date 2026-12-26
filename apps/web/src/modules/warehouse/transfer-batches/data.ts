"use client";

import type { Sales4w } from "@enzi/domain/stock/levels";
import type { NewMovement } from "@enzi/domain/stock/ledger";
import { dispatchTransfer, pickTransfer, type Carton, type Transfer, type TransferCtx } from "@enzi/domain/stock/transfer";
import { allocatePicked, TransferBatchSchema, type TransferBatch } from "@enzi/domain/warehouse/transfer-batch";
import { useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { skuLabel, styleRepo } from "../../stock/styles/data";
import { ledgerRepo, MOVEMENTS_KEY } from "../../stock/ledger/data";
import { useSales4w } from "../../stock/levels/data";
import { transferRepo } from "../../stock/transfers/data";
import { pickShortRepo } from "../pick-shorts/data";
import { prepareDispatchDocs } from "../transfer-docs/data";

export const transferBatchRepo = createLocalRepository<TransferBatch>({
  name: "transfer-batches",
  schema: TransferBatchSchema as never,
  seed: [] as never,
  version: 1,
  idPrefix: "tb",
});
export const transferBatchHooks = createEntityHooks("transfer-batches", transferBatchRepo);

/** One line of the combined pick list as the picker left it. `needed` is what the transfers asked for here; a row with no bin is stock that is not there. */
export interface PickedRow {
  skuId: string;
  binId?: string;
  lotId?: string;
  needed: number;
  picked: number;
  reason?: string;
}

type User = TransferCtx["user"];

let queue: Promise<unknown> = Promise.resolve(); // check-then-write steps run one at a time, each re-reading what it checks, so two screens cannot both pass
const serial = <R>(fn: () => Promise<R>): Promise<R> => {
  const result = queue.then(fn);
  queue = result.catch(() => undefined);
  return result;
};

const ALL_MOVEMENTS = { pageSize: Number.MAX_SAFE_INTEGER };

async function loadBatch(batchId: string, status: TransferBatch["status"], wrongStatus: string) {
  const batch = await transferBatchRepo.get(batchId);
  if (!batch) return "We could not find this batch.";
  if (batch.status !== status) return wrongStatus;
  const transfers: Transfer[] = [];
  for (const id of batch.transferIds) {
    const t = await transferRepo.get(id);
    if (!t) return "A transfer of this batch could not be found.";
    transfers.push(t);
  }
  return { batch, transfers };
}

/** The ledger takes every movement of the steps or none; the sentence it gives back is returned. */
async function appendAll(movements: NewMovement[]): Promise<string | undefined> {
  try {
    if (movements.length > 0) await ledgerRepo.append(movements);
  } catch (e) {
    const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
    return errors ? Object.values(errors).flat()[0] : "The stock could not be moved.";
  }
  return undefined;
}

/**
 * Picks the whole batch in one step: what was picked is split to the transfers (the lower seller loses first when short),
 * then every transfer is picked. If any transfer is refused, nothing is written. Short rows are recorded as pick shorts.
 * Returns a sentence when it did not happen.
 */
export const confirmBatchPicked = (input: { batchId: string; rows: readonly PickedRow[]; sales4w: readonly Sales4w[]; user: User }): Promise<string | undefined> => serial(() => confirm(input));

async function confirm(input: { batchId: string; rows: readonly PickedRow[]; sales4w: readonly Sales4w[]; user: User }): Promise<string | undefined> {
  const loaded = await loadBatch(input.batchId, "open", "This batch has already been picked.");
  if (typeof loaded === "string") return loaded;
  const { batch, transfers } = loaded;
  const rows = input.rows;
  const styles = (await styleRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
  for (const r of rows) {
    if (!Number.isInteger(r.picked) || r.picked < 0 || r.picked > r.needed) return `Pick between 0 and ${r.needed} pieces of ${skuLabel(r.skuId, styles)}.`;
    if (r.picked < r.needed && !(r.reason ?? "").trim()) return `Say why fewer than ${r.needed} pieces of ${skuLabel(r.skuId, styles)} were picked.`;
  }
  const perSku: Record<string, number> = {};
  for (const r of rows) perSku[r.skuId] = (perSku[r.skuId] ?? 0) + r.picked;
  const allocation = allocatePicked(perSku, transfers, input.sales4w);
  const pool = rows.filter((r) => r.picked > 0).map((r) => ({ ...r, left: r.picked }));
  const ctx = { user: input.user, at: new Date().toISOString() };
  const reasonOf = (skuId: string) => [...new Set(rows.filter((r) => r.skuId === skuId && r.picked < r.needed).map((r) => (r.reason ?? "").trim()))].join("; ");
  const steps = [];
  for (const t of transfers) {
    const take: { skuId: string; binId?: string; lotId?: string; qty: number }[] = [];
    for (const a of allocation.filter((x) => x.transferId === t.id)) {
      let want = a.qty;
      for (const p of pool.filter((x) => x.skuId === a.skuId)) {
        const qty = Math.min(want, p.left);
        if (qty <= 0) continue;
        p.left -= qty;
        want -= qty;
        take.push({ skuId: p.skuId, ...(p.binId ? { binId: p.binId } : {}), ...(p.lotId ? { lotId: p.lotId } : {}), qty });
      }
    }
    const reasons = Object.fromEntries(t.lines.map((l) => [l.skuId, reasonOf(l.skuId)]));
    const step = pickTransfer(t, take, ctx, reasons);
    if (!step.ok) return `${t.number}: ${step.error}`;
    steps.push({ t, step });
  }
  const problem = await appendAll(steps.flatMap((s) => s.step.movements));
  if (problem) return problem;
  for (const { t, step } of steps) await transferRepo.update(t.id, step.patch);
  for (const r of rows.filter((x) => x.picked < x.needed)) {
    await pickShortRepo.create({
      at: ctx.at,
      by: input.user.name,
      locationId: transfers[0]!.fromLocationId,
      ...(r.binId ? { binId: r.binId } : {}),
      skuId: r.skuId,
      qty: r.needed - r.picked,
      reason: (r.reason ?? "").trim(),
      refType: "transfer-batch",
      refId: batch.id,
    });
  }
  await transferBatchRepo.update(batch.id, { status: "picked" });
  return undefined;
}

/** Dispatches every transfer of a picked batch, or none. Each must be packed into cartons first. */
export const dispatchBatch = (input: { batchId: string; user: User }): Promise<string | undefined> => serial(() => dispatch(input));

async function dispatch(input: { batchId: string; user: User }): Promise<string | undefined> {
  const loaded = await loadBatch(input.batchId, "picked", "Only a picked batch can be dispatched.");
  if (typeof loaded === "string") return loaded;
  const { batch, transfers } = loaded;
  const stock = (await ledgerRepo.list(ALL_MOVEMENTS)).items;
  const styles = (await styleRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
  const ctx = { user: input.user, at: new Date().toISOString() };
  const steps = [];
  for (const t of transfers) {
    if (!t.cartons?.length) return `Pack ${t.number} into cartons before dispatch.`;
    const step = dispatchTransfer(t, ctx, stock, (sku) => skuLabel(sku, styles));
    if (!step.ok) return `${t.number}: ${step.error}`;
    steps.push({ t, step });
  }
  const docs = await prepareDispatchDocs(transfers.map((t) => t.id), input.user.name);
  if ("error" in docs) return docs.error;
  try {
    await docs.commit();
  } catch (e) {
    return e instanceof Error ? e.message : "The tax invoices could not be made.";
  }
  const problem = await appendAll(steps.flatMap((s) => s.step.movements));
  if (problem) return problem;
  for (const { t, step } of steps) await transferRepo.update(t.id, step.patch);
  await transferBatchRepo.update(batch.id, { status: "dispatched" });
  return undefined;
}

/** Stores the cartons of one picked transfer; no carton may hold more of an item than was picked. */
export const saveCartons = (transferId: string, cartons: Carton[]): Promise<string | undefined> => serial(() => saveCartonsNow(transferId, cartons));

async function saveCartonsNow(transferId: string, cartons: Carton[]): Promise<string | undefined> {
  const t = await transferRepo.get(transferId);
  if (!t) return "We could not find this transfer.";
  if (t.status !== "picked") return "Cartons can only be changed on a picked transfer.";
  const code = new RegExp(`^${t.number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-C\\d+$`);
  if (cartons.some((c) => !code.test(c.code))) return `Carton codes look like ${t.number}-C1.`;
  if (new Set(cartons.map((c) => c.code)).size !== cartons.length) return "Two cartons have the same code.";
  if (cartons.some((c) => c.lines.some((x) => !t.lines.some((l) => l.skuId === x.skuId)))) return "A carton holds an item that is not on this transfer.";
  if (cartons.some((c) => c.lines.some((x) => !Number.isInteger(x.qty)))) return "Carton quantities must be whole pieces.";
  const over = t.lines.find((l) => cartons.reduce((s, c) => s + c.lines.filter((x) => x.skuId === l.skuId).reduce((n, x) => n + x.qty, 0), 0) > (l.pickedQty ?? 0));
  if (over) return `The cartons hold more ${skuLabel(over.skuId, (await styleRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items)} than the ${over.pickedQty ?? 0} that were picked.`;
  try {
    await transferRepo.update(transferId, { cartons });
  } catch (e) {
    const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
    return errors ? Object.values(errors).flat()[0] : "The cartons could not be saved.";
  }
  return undefined;
}

/** The batch steps with the screens' data refreshed afterwards; `/m/pick` uses the same ones. */
export function useBatchActions() {
  const qc = useQueryClient();
  const sales4w = useSales4w();
  const refresh = async () => {
    await Promise.all(["transfers", "transfer-batches", "pick-shorts", MOVEMENTS_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  };
  const after = async (p: Promise<string | undefined>) => {
    const problem = await p;
    if (!problem) await refresh();
    return problem;
  };
  return {
    confirm: (batchId: string, rows: readonly PickedRow[], user: User) => after(confirmBatchPicked({ batchId, rows, sales4w, user })),
    dispatch: (batchId: string, user: User) => after(dispatchBatch({ batchId, user })),
    saveCartons: (transferId: string, cartons: Carton[]) => after(saveCartons(transferId, cartons)),
  };
}
