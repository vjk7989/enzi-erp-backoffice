import type { UserRole, ZONE_KINDS } from "../masters";
import { balances, round3, type StockState } from "../stock/ledger";
import { planBinMove, type BinMoveLine } from "../stock/bin-move";
import type { NewMovement } from "../stock/ledger";

type Ledger = Parameters<typeof balances>[0];
/** The style-colour of a SKU, or undefined when it cannot be told. */
type StyleColourOf = (skuId: string) => string | undefined;

/** A bin with the kind of its zone and its optional rules. */
export interface PutawayBin {
  code: string;
  locationId: string;
  zoneKind: (typeof ZONE_KINDS)[number];
  maxPieces?: number;
  oneStyleColour?: boolean;
}

/** States that wait for a bin. Reserved, awaiting-inspection and on-the-way pieces are not put away. */
export const PUTAWAY_STATES: readonly StockState[] = ["ready", "held", "rejected", "rework"];

export interface PutawayRow {
  skuId: string;
  state: StockState;
  ownerId: string;
  lotId?: string;
  qty: number;
}

/** Pieces with no bin at the place, per SKU, state, owner and lot. */
export function putawayQueue(ledger: Ledger, locationId: string): PutawayRow[] {
  const rows = new Map<string, PutawayRow>();
  for (const r of balances(ledger, { locationId })) {
    if (r.binId !== undefined || !PUTAWAY_STATES.includes(r.state)) continue;
    const key = [r.skuId, r.state, r.ownerId, r.lotId ?? ""].join("|");
    const row = rows.get(key);
    if (row) row.qty += r.qty;
    else rows.set(key, { skuId: r.skuId, state: r.state, ownerId: r.ownerId, ...(r.lotId ? { lotId: r.lotId } : {}), qty: r.qty });
  }
  return [...rows.values()].map((r) => ({ ...r, qty: round3(r.qty) })).filter((r) => r.qty > 0);
}

const byCode = (a: PutawayBin, b: PutawayBin) => a.code.localeCompare(b.code, undefined, { numeric: true });
const zoneKindFor = (state: StockState) => (state === "ready" ? "storage" : "returns");

/** What a bin holds now: pieces and the style-colours in it. */
function contents(bin: PutawayBin, ledger: Ledger, styleColourOf: StyleColourOf) {
  const rows = balances(ledger, { locationId: bin.locationId, binId: bin.code }).filter((r) => r.qty > 0);
  return { pieces: rows.reduce((n, r) => n + r.qty, 0), skus: new Set(rows.map((r) => r.skuId)), styles: new Set(rows.map((r) => styleColourOf(r.skuId))) };
}

const WHOLE = "Quantity must be a whole number of pieces above zero.";
const room = (bin: PutawayBin, pieces: number) => (bin.maxPieces === undefined ? Infinity : bin.maxPieces - pieces);

export interface BinSuggestion {
  parts: { binId: string; qty: number }[];
  /** Pieces no bin could take; 0 when everything fits. */
  left: number;
  error?: string;
}

/** Splits the pieces over bins: bins with the same style-colour and room first, then empty bins by code. Ready goes to storage zones, the rest to the returns zone. */
export function suggestBins(locationId: string, skuId: string, state: StockState, qty: number, bins: readonly PutawayBin[], ledger: Ledger, styleColourOf: StyleColourOf): BinSuggestion {
  if (!(qty > 0) || !Number.isInteger(qty)) return { parts: [], left: qty, error: WHOLE };
  const colour = styleColourOf(skuId);
  const held = bins
    .filter((b) => b.locationId === locationId && b.zoneKind === zoneKindFor(state))
    .sort(byCode)
    .map((bin) => ({ bin, ...contents(bin, ledger, styleColourOf) }));
  const same = held.filter((h) => colour !== undefined && h.styles.has(colour) && (!h.bin.oneStyleColour || h.styles.size === 1));
  const empty = held.filter((h) => h.pieces === 0);
  const parts: BinSuggestion["parts"] = [];
  let left = qty;
  for (const h of [...same, ...empty]) {
    const take = Math.min(left, room(h.bin, h.pieces));
    if (take <= 0) continue;
    parts.push({ binId: h.bin.code, qty: take });
    left -= take;
    if (left <= 0) break;
  }
  return left > 0 ? { parts, left, error: `No bin has room for ${left} of ${qty} pieces.` } : { parts, left: 0 };
}

export interface PutawayInput {
  locationId: string;
  toBin: string;
  lines: BinMoveLine[];
  bins: readonly PutawayBin[];
  ledger: Ledger;
  styleColourOf: StyleColourOf;
}

/** The bin-move movements from no bin into the chosen bin, or one sentence saying why not. */
export function planPutaway(i: PutawayInput, user: { role: UserRole; locationId?: string; name: string }, at: string, refId: string): { ok: true; movements: NewMovement[] } | { ok: false; error: string } {
  const plan = planBinMove({ locationId: i.locationId, toBin: i.toBin, lines: i.lines, placeBins: i.bins.filter((b) => b.locationId === i.locationId).map((b) => b.code) }, user, at, refId);
  if (!plan.ok) return plan;
  const bin = i.bins.find((b) => b.locationId === i.locationId && b.code === i.toBin);
  if (!bin) return { ok: false, error: "Choose a bin that belongs to this place." };
  if (i.lines.some((l) => bin.zoneKind !== zoneKindFor(l.state))) {
    return { ok: false, error: `This bin is in the wrong zone: ${i.lines.some((l) => l.state === "ready") ? "ready stock goes to a storage zone" : "held, rejected and rework stock go to the returns zone"}.` };
  }
  const now = contents(bin, i.ledger, i.styleColourOf);
  const total = i.lines.reduce((n, l) => n + l.qty, 0);
  if (total > room(bin, now.pieces)) return { ok: false, error: `Bin ${bin.code} has room for ${Math.max(0, room(bin, now.pieces))} more pieces, not ${total}.` };
  if (bin.oneStyleColour) {
    const styles = new Set([...now.styles, ...i.lines.map((l) => i.styleColourOf(l.skuId))]);
    const items = new Set([...now.skus, ...i.lines.map((l) => l.skuId)]);
    if (styles.has(undefined) && items.size > 1) return { ok: false, error: "We can't tell this item's style and colour." };
    if (styles.size > 1) return { ok: false, error: `Bin ${bin.code} holds one style and colour only.` };
  }
  return plan;
}
