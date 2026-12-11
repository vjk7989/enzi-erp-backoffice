import { z } from "zod";
import { nextNumber } from "../masters";
import type { Sales4w } from "../stock/levels";
import type { Movement } from "../stock/ledger";
import type { Transfer } from "../stock/transfer";
import { pickPath, transferPickRows, type PickRow } from "./pick";

export const DISPATCH_DAYS = ["Tue", "Fri"] as const;
export const BATCH_STATUSES = ["open", "picked", "dispatched"] as const;

export const TransferBatchSchema = z.object({
  id: z.string().min(1),
  number: z.string().regex(/^TB-\d{6}$/),
  transferIds: z.array(z.string().min(1)).min(1, "Choose at least one transfer"),
  dispatchDay: z.enum(DISPATCH_DAYS),
  status: z.enum(BATCH_STATUSES),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TransferBatch = z.infer<typeof TransferBatchSchema>;
export type NewBatch = Omit<TransferBatch, "id" | "createdAt" | "updatedAt">;

/**
 * A new open batch. Every transfer must still be requested, all from one place, and in no other open batch.
 */
export function createBatch(
  input: { transferIds: readonly string[]; dispatchDay: (typeof DISPATCH_DAYS)[number] },
  transfers: readonly Pick<Transfer, "id" | "status" | "fromLocationId">[],
  batches: readonly Pick<TransferBatch, "number" | "status" | "transferIds">[],
): { ok: true; batch: NewBatch } | { ok: false; error: string } {
  if (!DISPATCH_DAYS.includes(input.dispatchDay)) return { ok: false, error: "Batches dispatch on Tuesday or Friday." };
  const ids = [...new Set(input.transferIds)];
  if (ids.length === 0) return { ok: false, error: "Choose at least one transfer." };
  const picked = ids.map((id) => transfers.find((t) => t.id === id));
  if (picked.some((t) => !t)) return { ok: false, error: "A chosen transfer could not be found." };
  const ts = picked as Pick<Transfer, "id" | "status" | "fromLocationId">[];
  if (ts.some((t) => t.status !== "requested")) return { ok: false, error: "Only requested transfers can go in a batch." };
  if (new Set(ts.map((t) => t.fromLocationId)).size > 1) return { ok: false, error: "A batch picks from one warehouse." };
  if (batches.some((b) => b.status === "open" && b.transferIds.some((id) => ids.includes(id)))) return { ok: false, error: "A transfer is already in an open batch." };
  return { ok: true, batch: { number: nextNumber("TB", batches.map((b) => b.number)), transferIds: ids, dispatchDay: input.dispatchDay, status: "open" } };
}

export type CombinedRow = PickRow & { transferIds: string[] };

/** One pick list for the batch: lines merged per SKU, taken from ready stock by `transferPickRows`, in bin-path order. */
export function combinedPickRows(
  transfers: readonly Pick<Transfer, "id" | "lines">[],
  ledger: readonly Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">[],
  locationId: string,
  ownerId: string,
): { rows: CombinedRow[]; unfilled: { skuId: string; qty: number }[] } {
  const want = new Map<string, number>();
  for (const t of transfers) for (const l of t.lines) want.set(l.skuId, (want.get(l.skuId) ?? 0) + l.qty);
  const { rows, unfilled } = transferPickRows([...want].map(([skuId, qty]) => ({ skuId, qty })), ledger, locationId, ownerId);
  const needing = (skuId: string) => transfers.filter((t) => t.lines.some((l) => l.skuId === skuId)).map((t) => t.id);
  return { rows: pickPath(rows.map((r) => ({ ...r, transferIds: needing(r.skuId) }))), unfilled };
}

export interface Allocation {
  transferId: string;
  skuId: string;
  qty: number;
}

/**
 * Splits what was picked per SKU back to the transfers. When there is not enough, the store that sells least over four weeks
 * is cut first (ties: the later request is cut first); whole pieces; nobody gets more than asked.
 */
export function allocatePicked(
  pickedPerSku: Readonly<Record<string, number>>,
  transfers: readonly Pick<Transfer, "id" | "toLocationId" | "lines" | "requestedAt">[],
  sales4w: readonly Sales4w[],
): Allocation[] {
  const sold = (loc: string, sku: string) => sales4w.find((s) => s.locationId === loc && s.skuId === sku)?.units ?? 0;
  const out: Allocation[] = [];
  const skus = [...new Set(transfers.flatMap((t) => t.lines.map((l) => l.skuId)))];
  for (const skuId of skus) {
    const asks = transfers
      .map((t, i) => ({ t, i, qty: t.lines.filter((l) => l.skuId === skuId).reduce((s, l) => s + l.qty, 0) }))
      .filter((a) => a.qty > 0);
    const raw = Object.hasOwn(pickedPerSku, skuId) ? pickedPerSku[skuId]! : 0;
    const have = Math.max(0, Math.floor(Number.isFinite(raw) ? raw : 0));
    let cut = Math.max(0, asks.reduce((s, a) => s + a.qty, 0) - have);
    const cutOrder = [...asks].sort(
      (a, b) => sold(a.t.toLocationId, skuId) - sold(b.t.toLocationId, skuId) || b.t.requestedAt.localeCompare(a.t.requestedAt) || b.i - a.i,
    );
    const lose = new Map<string, number>();
    for (const a of cutOrder) {
      const take = Math.min(a.qty, cut);
      lose.set(a.t.id, take);
      cut -= take;
    }
    for (const a of asks) out.push({ transferId: a.t.id, skuId, qty: a.qty - (lose.get(a.t.id) ?? 0) });
  }
  return out;
}
