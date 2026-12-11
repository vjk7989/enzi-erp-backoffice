import { z } from "zod";
import { balances, type Movement } from "../stock/ledger";

type Placed = Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">;

export interface PathRow {
  binId?: string;
  zone?: string;
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const rackOf = (binId: string) => binId.split("-")[0] ?? binId;

/** Walking order: zone, rack (first part of the bin code), bin. Rows with no bin come last. Returns a new array. */
export function pickPath<T extends PathRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (!a.binId || !b.binId) return Number(!a.binId) - Number(!b.binId);
    return collator.compare(a.zone ?? "", b.zone ?? "") || collator.compare(rackOf(a.binId), rackOf(b.binId)) || collator.compare(a.binId, b.binId);
  });
}

export interface PickLine {
  skuId: string;
  qty: number;
}
export interface PickRow {
  skuId: string;
  binId?: string;
  qty: number;
}

/**
 * Where to take each line from: the owner's ready stock at the place, binned first in path order, the receiving area (no bin) last.
 * Never more than is available; what cannot be covered comes back in `unfilled`.
 */
export function transferPickRows(
  lines: readonly PickLine[],
  ledger: readonly Placed[],
  locationId: string,
  ownerId: string,
): { rows: PickRow[]; unfilled: PickLine[] } {
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const rows: PickRow[] = [];
  const unfilled: PickLine[] = [];
  // Pieces earlier lines of the same SKU already took, per bin, so lines share one budget.
  const taken = new Map<string, number>();
  for (const l of lines) {
    const ready = balances(ledger, { skuId: l.skuId, locationId, state: "ready", ownerId });
    const bySource = new Map<string, number>();
    for (const b of ready) bySource.set(b.binId ?? "", (bySource.get(b.binId ?? "") ?? 0) + b.qty);
    for (const [bin, q] of bySource) bySource.set(bin, r3(q - (taken.get(`${l.skuId}|${bin}`) ?? 0)));
    const sources = pickPath([...bySource].filter(([, q]) => q > 0).map(([bin, qty]) => ({ ...(bin ? { binId: bin } : {}), qty })));
    // Bad (negative) rows count against the total, as in a dispatch.
    let budget = Math.max(0, r3([...bySource.values()].reduce((s, q) => s + q, 0)));
    let left = l.qty;
    for (const s of sources) {
      const take = Math.min(left, s.qty, budget);
      if (take <= 0) break;
      taken.set(`${l.skuId}|${s.binId ?? ""}`, r3((taken.get(`${l.skuId}|${s.binId ?? ""}`) ?? 0) + take));
      rows.push({ skuId: l.skuId, ...(s.binId ? { binId: s.binId } : {}), qty: take });
      left = r3(left - take);
      budget = r3(budget - take);
    }
    if (left > 0) unfilled.push({ skuId: l.skuId, qty: left });
  }
  return { rows: pickPath(rows), unfilled };
}

/** Pieces a picker could not find, with the reason, so the shortfall is on record. */
export const PickShortSchema = z.object({
  id: z.string().min(1),
  at: z.iso.datetime(),
  by: z.string().min(1),
  locationId: z.string().min(1),
  binId: z.string().min(1).optional(),
  skuId: z.string().min(1),
  qty: z.number().int().positive(),
  reason: z.string().trim().min(1, "Give a reason"),
  refType: z.enum(["transfer-batch", "shipment"]),
  refId: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PickShort = z.infer<typeof PickShortSchema>;
