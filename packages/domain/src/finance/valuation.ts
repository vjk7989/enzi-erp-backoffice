import { isMaterialSku, round3, type Movement } from "../stock/ledger";
import { parseSkuId, type Style } from "../product/style";
import type { Result } from "../procurement/requisition";
import { allocateUnits, convertUnits, toMinor } from "./money";

type Base = { companyId: string; skuId: string; /** YYYY-MM-DD */ date: string; /** Order within the same date. */ seq: number };

/** Cost events for one company and SKU. Values are book-currency minor units. */
export type CostEvent =
  | (Base & { kind: "receipt"; qty: number; valueMinor: number })
  | (Base & { kind: "transferIn"; qty: number; valueMinor: number })
  | (Base & { kind: "landed"; valueMinor: number })
  | (Base & { kind: "capitalisation"; valueMinor: number })
  | (Base & { kind: "issue"; qty: number })
  | (Base & { kind: "stock-in"; qty: number });

/** Quantity-only events: they change how much is held, not what a purchase cost. */
export const isQuantityEvent = (e: CostEvent): boolean => e.kind === "issue" || e.kind === "stock-in";

export type SkuCost = { qty: number; valueMinor: number; avgMinor: number; standard: boolean };
export type AverageCosts = { costs: Record<string, SkuCost>; missing: string[] };
export type ValuationOptions = { companyId: string; asOf: string; styles?: readonly Style[]; skuIds?: readonly string[] };

const milli = (q: number): number => Math.round(q * 1000);
const qtyRefusal = (q: number): string | undefined =>
  !Number.isFinite(q) || q <= 0 || Math.abs(round3(q) - q) >= 1e-9 ? `Quantity must be above zero with at most 3 decimals: ${q}` : undefined;

/** a / b rounded half up, for non-negative whole numbers. */
const divRound = (a: bigint, b: bigint): bigint => (a * 2n + b) / (b * 2n);

const avgOf = (valueMinor: number, qty: number): number => Number(divRound(BigInt(valueMinor) * 1000n, BigInt(milli(qty))));

/** `qty` of a stock worth `value` for `have`: exact share of the value. */
const share = (value: number, have: number, qty: number): number =>
  milli(qty) === milli(have) ? value : allocateUnits([milli(qty), milli(have) - milli(qty)], value)[0]!;

/** Pending value (landed cost before any receipt) has no average yet. */
const hasAverage = (c: SkuCost): boolean => c.standard || c.qty > 0 || c.avgMinor > 0;

const standardOf = (skuId: string, styles: readonly Style[] | undefined): number | undefined => {
  const p = isMaterialSku(skuId) ? null : parseSkuId(skuId);
  const style = p && styles?.find((s) => s.code.toLowerCase() === p.styleCode);
  return style ? toMinor(style.cost, "INR") : undefined;
};

/**
 * Moving-average cost per SKU for one company from events on or before `asOf` (date, then seq).
 * `issue` takes value away at the average, `stock-in` joins at it. Pieces that came in before the SKU had any cost are uncosted:
 * they leave first and never change the average. A late landed cost adds only the share of the pieces still held.
 */
export function averageCosts(events: readonly CostEvent[], opts: ValuationOptions): Result<AverageCosts> {
  try {
    const state = new Map<string, { qty: number; value: number; avg: number | undefined; received: number }>();
    const uncosted = new Map<string, number>();
    const used = events
      .filter((e) => e.companyId === opts.companyId && e.date <= opts.asOf)
      .sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
    for (const e of used) {
      if (e.kind === "stock-in") {
        const bad = qtyRefusal(e.qty);
        if (bad) return { ok: false, error: `${e.skuId}: ${bad}` };
        const s = state.get(e.skuId);
        if (!s || s.avg === undefined) {
          uncosted.set(e.skuId, round3((uncosted.get(e.skuId) ?? 0) + e.qty));
          continue;
        }
        s.qty = round3(s.qty + e.qty);
        s.value += convertUnits(s.avg, e.qty);
        if (!Number.isSafeInteger(s.value)) return { ok: false, error: `${e.skuId}: value is too large to hold exactly` };
        continue;
      }
      if (e.kind === "issue") {
        const bad = qtyRefusal(e.qty);
        if (bad) return { ok: false, error: `${e.skuId}: ${bad}` };
        const unpriced = Math.min(uncosted.get(e.skuId) ?? 0, e.qty);
        if (unpriced > 0) uncosted.set(e.skuId, round3(uncosted.get(e.skuId)! - unpriced));
        const left = round3(e.qty - unpriced);
        const s = state.get(e.skuId);
        if (left <= 0 || !s || s.avg === undefined) continue; // never costed in: issues are at standard, nothing to track
        // seeded stock may be sold beyond what was costed in: go down to zero, never negative, keep the last average
        const over = milli(left) >= milli(s.qty);
        s.value -= over ? s.value : share(s.value, s.qty, left);
        s.qty = over ? 0 : round3(s.qty - left);
        if (s.qty > 0) s.avg = avgOf(s.value, s.qty);
        continue;
      }
      if (!Number.isSafeInteger(e.valueMinor) || e.valueMinor < 0) return { ok: false, error: `${e.skuId}: value must be a whole number of minor units, zero or more: ${e.valueMinor}` };
      const s = state.get(e.skuId) ?? { qty: 0, value: 0, avg: undefined, received: 0 };
      state.set(e.skuId, s);
      if (e.kind === "receipt" || e.kind === "transferIn") {
        const bad = qtyRefusal(e.qty);
        if (bad) return { ok: false, error: `${e.skuId}: ${bad}` };
        s.qty = round3(s.qty + e.qty);
        s.received = round3(s.received + e.qty);
      }
      // the share of a late landed cost on pieces already gone went to cost of sales or customs, not to stock
      const late = e.kind === "landed" && s.received > 0;
      s.value += late ? share(e.valueMinor, s.received, Math.min(s.qty, s.received)) : e.valueMinor;
      if (!Number.isSafeInteger(s.value)) return { ok: false, error: `${e.skuId}: value is too large to hold exactly` };
      if (s.qty > 0) s.avg = avgOf(s.value, s.qty);
    }
    const costs: Record<string, SkuCost> = {};
    for (const [id, s] of state) costs[id] = { qty: s.qty, valueMinor: s.value, avgMinor: s.avg ?? 0, standard: false };
    const wanted = new Set<string>([...(opts.skuIds ?? []), ...events.filter((e) => e.companyId === opts.companyId).map((e) => e.skuId)]);
    const missing: string[] = [];
    for (const id of [...wanted].sort()) {
      if (costs[id] && hasAverage(costs[id]!)) continue;
      const std = standardOf(id, opts.styles);
      if (std === undefined) missing.push(id);
      else if (costs[id]) costs[id] = { ...costs[id]!, avgMinor: std, standard: true };
      else costs[id] = { qty: 0, valueMinor: 0, avgMinor: std, standard: true };
    }
    return { ok: true, patch: { costs, missing } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Cost of goods sold or used: `qty` at the average on `date`, from the exact value when the stock covers it. */
export function cogs(
  events: readonly CostEvent[],
  skuId: string,
  qty: number,
  companyId: string,
  date: string,
  styles?: readonly Style[],
): Result<{ valueMinor: number; avgMinor: number; standard: boolean }> {
  const bad = qtyRefusal(qty);
  if (bad) return { ok: false, error: bad };
  // what leaves or comes back on the day itself must not change what it is costed at
  const before = events.filter((e) => e.skuId === skuId && !(e.date === date && isQuantityEvent(e)));
  const r = averageCosts(before, { companyId, asOf: date, styles, skuIds: [skuId] });
  if (!r.ok) return r;
  const c = r.patch.costs[skuId];
  if (!c || !hasAverage(c)) return { ok: false, error: `No cost for ${skuId} on ${date}` };
  try {
    const exact = !c.standard && c.qty > 0 && milli(qty) <= milli(c.qty);
    const valueMinor = exact ? share(c.valueMinor, c.qty, qty) : convertUnits(c.avgMinor, qty);
    return { ok: true, patch: { valueMinor, avgMinor: c.avgMinor, standard: c.standard } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const COUNTED_STATES: readonly Movement["state"][] = ["ready", "reserved", "awaiting-inspection", "rework"];

export type StockValue = { perSku: Record<string, { qty: number; valueMinor: number }>; totalMinor: number; unvalued: string[] };

/** Σ quantity on hand × average for the company's stock in ready, reserved, awaiting-inspection and rework. */
export function stockValue(
  movements: readonly Pick<Movement, "skuId" | "state" | "ownerId" | "qty">[],
  averages: Readonly<Record<string, SkuCost>>,
  companyId: string,
): Result<StockValue> {
  try {
    const qtys = new Map<string, number>();
    for (const m of movements) {
      if (m.ownerId !== companyId || !COUNTED_STATES.includes(m.state)) continue;
      qtys.set(m.skuId, round3((qtys.get(m.skuId) ?? 0) + m.qty));
    }
    const perSku: StockValue["perSku"] = {};
    const unvalued: string[] = [];
    let totalMinor = 0;
    for (const [skuId, qty] of [...qtys].sort(([a], [b]) => a.localeCompare(b))) {
      if (qty === 0) continue;
      const a = averages[skuId];
      if (!a || !hasAverage(a)) {
        unvalued.push(skuId);
        continue;
      }
      const v = convertUnits(a.avgMinor, Math.abs(qty)) * (qty < 0 ? -1 : 1);
      perSku[skuId] = { qty, valueMinor: v };
      totalMinor += v;
    }
    if (!Number.isSafeInteger(totalMinor)) return { ok: false, error: "Stock value is too large to hold exactly" };
    return { ok: true, patch: { perSku, totalMinor, unvalued } };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export type StandardVsActualRow = { styleCode: string; name: string; standardMinor: number; actualMinor: number | null; variancePct: number | null };

/** Per style: standard cost against the quantity-weighted actual average of its costed-in SKUs; no actual gives nulls. */
export function standardVsActual(styles: readonly Style[], averages: Readonly<Record<string, SkuCost>>): StandardVsActualRow[] {
  return styles.map((s) => {
    const standardMinor = toMinor(s.cost, "INR");
    let qtyMilli = 0;
    let value = 0n;
    for (const [id, c] of Object.entries(averages)) {
      const p = c.standard || c.qty <= 0 ? null : parseSkuId(id);
      if (p && p.styleCode === s.code.toLowerCase()) {
        qtyMilli += milli(c.qty);
        value += BigInt(c.valueMinor);
      }
    }
    if (qtyMilli === 0) return { styleCode: s.code, name: s.name, standardMinor, actualMinor: null, variancePct: null };
    const actualMinor = Number(divRound(value * 1000n, BigInt(qtyMilli)));
    if (standardMinor === 0) return { styleCode: s.code, name: s.name, standardMinor, actualMinor, variancePct: null };
    const diff = actualMinor - standardMinor;
    const tenths = Number(divRound(BigInt(Math.abs(diff)) * 1000n, BigInt(standardMinor)));
    return { styleCode: s.code, name: s.name, standardMinor, actualMinor, variancePct: (diff < 0 ? -tenths : tenths) / 10 || 0 };
  });
}
