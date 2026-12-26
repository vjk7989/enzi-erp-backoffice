import { z } from "zod";
import { localToday } from "../dates";
import { recordFields } from "../procurement/requisition";
import { STYLE_SIZES, parseSkuId } from "../product/style";
import { onHand, type Movement } from "./ledger";
import { freeToSend, requestTransfer, takenFrom, type Transfer, type TransferCtx } from "./transfer";

type Placed = Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">;

/** The least and most pieces of one SKU a store should hold. */
export const StockLevelSchema = z
  .object({
    ...recordFields,
    skuId: z.string().min(1),
    locationId: z.string().min(1),
    min: z.number().int("Use a whole number").min(0, "The minimum cannot be below zero"),
    max: z.number().int("Use a whole number"),
  })
  .refine((l) => l.max >= l.min, { path: ["max"], message: "The maximum cannot be below the minimum" });
export type StockLevel = z.infer<typeof StockLevelSchema>;

/** Units sold in the last four weeks. */
export type Sales4w = { skuId: string; locationId: string; units: number };

const DAY = 86_400_000;
const dayNo = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;

/**
 * Units sold per store and SKU (sales minus returns) over the 28 local days ending `today` (YYYY-MM-DD), both ends included.
 * When no store sale falls in that window, the 28 days ending at the latest store sale are used instead.
 */
export function storeSales4w(movements: readonly Pick<Movement, "skuId" | "locationId" | "kind" | "qty" | "at">[], today: string): Sales4w[] {
  const stores = movements
    .filter((m) => (m.kind === "sale" || m.kind === "sale-return") && m.locationId.startsWith("loc-store-"))
    .map((m) => ({ ...m, day: dayNo(localToday(new Date(m.at))) }));
  const inWindow = (end: number) => stores.filter((m) => m.day > end - 28 && m.day <= end);
  let end = dayNo(today);
  const sales = stores.filter((m) => m.kind === "sale");
  if (sales.length > 0 && !inWindow(end).some((m) => m.kind === "sale")) end = Math.max(...sales.map((m) => m.day));
  const units = new Map<string, Sales4w>();
  for (const m of inWindow(end)) {
    const key = `${m.locationId}|${m.skuId}`;
    const row = units.get(key) ?? { skuId: m.skuId, locationId: m.locationId, units: 0 };
    row.units -= m.qty;
    units.set(key, row);
  }
  return [...units.values()];
}

/** Sentences for what is wrong with a level; empty when fine. `others` are the levels it must not repeat. */
export function levelProblems(l: Pick<StockLevel, "id" | "skuId" | "locationId" | "min" | "max">, others: readonly Pick<StockLevel, "id" | "skuId" | "locationId">[]): string[] {
  const out: string[] = [];
  if (!Number.isInteger(l.min) || !Number.isInteger(l.max)) out.push("Use whole numbers.");
  else if (l.min < 0) out.push("The minimum cannot be below zero.");
  else if (l.max < l.min) out.push("The maximum cannot be below the minimum.");
  if (others.some((o) => o.id !== l.id && o.skuId === l.skuId && o.locationId === l.locationId)) out.push("This store already has a level for this SKU.");
  return out;
}

/** Below the minimum: strictly fewer ready pieces than `min`. */
export const belowMin = (level: Pick<StockLevel, "min">, sellableReady: number) => sellableReady < level.min;

export interface Suggestion {
  /** `locationId|skuId` */
  id: string;
  locationId: string;
  skuId: string;
  ready: number;
  onTheWay: number;
  min: number;
  max: number;
  /** Pieces on requested or picked transfers from the warehouse to this store. */
  asked: number;
  /** Pieces to reach the maximum, counting what is already on the way or asked for. */
  need: number;
  /** Pieces the warehouse can send; 0 when it has none to give. */
  qty: number;
  reason: string;
  /** Only when the warehouse has none of this SKU: text for a person to act on. */
  similar?: { skuId: string; ready: number };
}

/** A neighbouring size, then the same style in another colour; the first with free stock left after `taken`. */
function similarTo(skuId: string, ledger: readonly Placed[], warehouseId: string, ownerId: string, free: (skuId: string) => number, taken: ReadonlyMap<string, number>): Suggestion["similar"] {
  const p = parseSkuId(skuId);
  if (!p) return undefined;
  const ready = (id: string) => Math.max(0, free(id) - (taken.get(id) ?? 0));
  const at = STYLE_SIZES.indexOf(p.size);
  const near = [STYLE_SIZES[at - 1], STYLE_SIZES[at + 1]].filter(Boolean).map((s) => `sku-${p.styleCode}-${p.colourCode}-${s.toLowerCase()}`);
  for (const id of near) if (ready(id) > 0) return { skuId: id, ready: ready(id) };
  const others = new Set<string>();
  for (const m of ledger) {
    const q = parseSkuId(m.skuId);
    if (m.locationId === warehouseId && m.state === "ready" && m.ownerId === ownerId && q?.styleCode === p.styleCode && q.colourCode !== p.colourCode && q.size === p.size) others.add(m.skuId);
  }
  for (const id of [...others].sort()) if (ready(id) > 0) return { skuId: id, ready: ready(id) };
  return undefined;
}

/** The owner's transfers with the quantity that still counts: asked, or picked once picked (R5). */
export function openTransfers(transfers: readonly Transfer[], ownerId: string): Transfer[] {
  return transfers
    .filter((t) => t.ownerId === ownerId)
    .map((t) => (t.status === "picked" ? { ...t, lines: t.lines.map((l) => ({ ...l, qty: l.pickedQty ?? 0 })) } : t));
}

/**
 * What to send from the warehouse to each store that is below its minimum.
 * Need = max - (ready + on the way to that store + already asked for). Asked for = requested quantity, or picked quantity once picked, on transfers from the warehouse.
 * The warehouse gives from the ready stock of `ownerId`, the owner of what it sends, less what requested transfers already take; when it cannot cover every
 * store, the store with the most sales in 4 weeks is served first. A tie goes to the store that comes first in `levels`.
 */
export function suggestions(levels: readonly StockLevel[], ledger: readonly Placed[], sales4w: readonly Sales4w[], warehouseId: string, ownerId: string, transfers: readonly Transfer[] = []): Suggestion[] {
  const open = openTransfers(transfers, ownerId);
  const free = (skuId: string) => freeToSend(ledger, transfers, skuId, warehouseId, ownerId);
  const units = (skuId: string, locationId: string) => sales4w.filter((s) => s.skuId === skuId && s.locationId === locationId).reduce((n, s) => n + s.units, 0);
  const stores = [...new Set(levels.map((l) => l.locationId))].filter((id) => id !== warehouseId);
  const rows = levels
    .filter((l) => l.locationId !== warehouseId)
    .flatMap((l) => {
      const ready = onHand(ledger, { skuId: l.skuId, locationId: l.locationId, state: "ready" });
      if (!belowMin(l, ready)) return [];
      const onTheWay = onHand(ledger, { skuId: l.skuId, locationId: l.locationId, state: "on-the-way" });
      const asked = takenFrom(open, l.skuId, warehouseId, ["requested", "picked"], l.locationId);
      const need = Math.round((l.max - ready - Math.max(0, onTheWay) - asked) * 1000) / 1000;
      return need > 0 ? [{ l, ready, onTheWay, asked, need }] : [];
    });

  const out = new Map<string, Suggestion>();
  for (const skuId of new Set(rows.map((r) => r.l.skuId))) {
    const wh = free(skuId);
    let left = wh;
    const ranked = rows
      .filter((r) => r.l.skuId === skuId)
      .sort((a, b) => units(skuId, b.l.locationId) - units(skuId, a.l.locationId) || stores.indexOf(a.l.locationId) - stores.indexOf(b.l.locationId));
    for (const r of ranked) {
      const qty = Math.min(r.need, left);
      left -= qty;
      const have = [`${r.ready} ready`, ...(r.onTheWay > 0 ? [`${r.onTheWay} on the way`] : []), ...(r.asked > 0 ? [`${r.asked} already asked for`] : [])];
      const last = have.pop()!;
      const base = `${have.length > 0 ? `${have.join(", ")} and ` : ""}${last}, minimum ${r.l.min}, maximum ${r.l.max}.`;
      const reason =
        wh === 0 ? `Below minimum: ${base} The warehouse has none.` : qty === 0 ? `Below minimum: ${base} The warehouse stock went to stores that sell more.` : qty < r.need ? `Below minimum: ${base} The warehouse can send only ${qty} of the ${r.need} needed.` : `Below minimum: ${base}`;
      out.set(`${r.l.locationId}|${skuId}`, {
        id: `${r.l.locationId}|${skuId}`,
        locationId: r.l.locationId,
        skuId,
        ready: r.ready,
        onTheWay: r.onTheWay,
        asked: r.asked,
        min: r.l.min,
        max: r.l.max,
        need: r.need,
        qty,
        reason,
      });
    }
  }
  // The hint shows what is still sendable of the similar item after this list's own allocations.
  const taken = new Map<string, number>();
  for (const o of out.values()) taken.set(o.skuId, (taken.get(o.skuId) ?? 0) + o.qty);
  for (const o of out.values()) {
    const similar = free(o.skuId) === 0 ? similarTo(o.skuId, ledger, warehouseId, ownerId, free, taken) : undefined;
    if (similar) o.similar = similar;
  }
  return rows.map((r) => out.get(`${r.l.locationId}|${r.l.skuId}`)!);
}

/** One requested transfer per store from the chosen suggestions (those with a quantity above zero). */
export function transfersFromSuggestions(
  chosen: readonly Pick<Suggestion, "locationId" | "skuId" | "qty">[],
  warehouseId: string,
  ownerId: string,
  ctx: TransferCtx,
  existingNumbers: readonly string[],
): { ok: true; transfers: Omit<Transfer, "id" | "createdAt" | "updatedAt">[] } | { ok: false; error: string } {
  const byStore = new Map<string, { skuId: string; qty: number }[]>();
  for (const c of chosen) if (c.qty > 0) byStore.set(c.locationId, [...(byStore.get(c.locationId) ?? []), { skuId: c.skuId, qty: c.qty }]);
  if (byStore.size === 0) return { ok: false, error: "Choose at least one line with a quantity above zero." };
  const numbers = [...existingNumbers];
  const transfers: Omit<Transfer, "id" | "createdAt" | "updatedAt">[] = [];
  for (const [toLocationId, lines] of byStore) {
    const res = requestTransfer({ fromLocationId: warehouseId, toLocationId, ownerId, lines }, ctx, numbers);
    if (!res.ok) return res;
    numbers.push(res.transfer.number);
    transfers.push(res.transfer);
  }
  return { ok: true, transfers };
}
