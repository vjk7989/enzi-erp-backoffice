import { localToday } from "../dates";
import { STYLE_SIZES } from "../product/style";
import { isMaterialSku, type Movement } from "../stock/ledger";
import { skuIdFor } from "../stock/receipt-stock";

/** Sales of one SKU at one place over the window, with the days it was in stock. */
export type Velocity = { locationId: string; skuId: string; units: number; inStockDays: number; rate: number };
export type SizeRate = { size: (typeof STYLE_SIZES)[number]; rate: number };
export type SizePieces = { size: (typeof STYLE_SIZES)[number]; qty: number };

type Sold = Pick<Movement, "skuId" | "locationId" | "state" | "kind" | "qty" | "at">;

const DAY = 86_400_000;
const dayNo = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;

/**
 * Sales rate per place and SKU without sold-out days (ENZI-ERP-V1 RULE-C3-03). Window: the 28 local days ending `today`
 * (YYYY-MM-DD), both ends included; with no sale in it, the 28 days ending on the latest sale day.
 * A day is in stock when the place's ready balance at the start of the day is above 0, or when it sold the SKU that day.
 * rate = units (sales minus returns) / in-stock days, or 0 when units are not above 0.
 */
export function salesVelocity(movements: readonly Sold[], today: string): Velocity[] {
  const groups = new Map<string, { locationId: string; skuId: string; rows: { day: number; m: Sold }[] }>();
  let latestSale = -Infinity;
  for (const m of movements) {
    if (isMaterialSku(m.skuId)) continue;
    const isSale = m.kind === "sale";
    if (!isSale && m.kind !== "sale-return" && m.state !== "ready") continue;
    const day = dayNo(localToday(new Date(m.at)));
    if (isSale && day > latestSale) latestSale = day;
    const key = `${m.locationId}|${m.skuId}`;
    const g = groups.get(key) ?? { locationId: m.locationId, skuId: m.skuId, rows: [] };
    g.rows.push({ day, m });
    groups.set(key, g);
  }
  let end = dayNo(today);
  const hasSaleIn = (e: number) => [...groups.values()].some((g) => g.rows.some((r) => r.m.kind === "sale" && r.day > e - 28 && r.day <= e));
  if (latestSale > -Infinity && !hasSaleIn(end)) end = latestSale;
  const start = end - 27;

  const out: Velocity[] = [];
  for (const g of groups.values()) {
    g.rows.sort((a, b) => a.day - b.day);
    let units = 0;
    let counted = false;
    const soldOn = new Set<number>();
    for (const r of g.rows) {
      if (r.day < start || r.day > end) continue;
      if (r.m.kind === "sale" || r.m.kind === "sale-return") {
        units -= r.m.qty;
        counted = true;
        if (r.m.kind === "sale") soldOn.add(r.day);
      }
    }
    if (!counted) continue;
    let balance = 0;
    let i = 0;
    let inStockDays = 0;
    for (let d = start; d <= end; d++) {
      while (i < g.rows.length && g.rows[i].day < d) {
        if (g.rows[i].m.state === "ready") balance += g.rows[i].m.qty;
        i++;
      }
      if (balance > 0 || soldOn.has(d)) inStockDays++;
    }
    out.push({ locationId: g.locationId, skuId: g.skuId, units, inStockDays, rate: units > 0 && inStockDays > 0 ? units / inStockDays : 0 });
  }
  return out;
}

/** The sum over places of each size's rate for one style and colour, in size order; sizes with rate 0 are left out. */
export function sizeCurve(styleCode: string, colourCode: string, velocities: readonly Pick<Velocity, "skuId" | "rate">[]): SizeRate[] {
  return STYLE_SIZES.map((size) => {
    const sku = skuIdFor(styleCode, colourCode, size);
    return { size, rate: velocities.filter((v) => v.skuId === sku).reduce((s, v) => s + v.rate, 0) };
  }).filter((s) => s.rate > 0);
}

/** Largest-remainder split of `qty` by rate; the pieces add up to `qty`. A tie goes to the earlier size. `[]` for a bad qty or an empty curve. */
export function splitBySizes(qty: number, curve: readonly SizeRate[]): SizePieces[] {
  const total = curve.reduce((s, c) => s + c.rate, 0);
  if (!Number.isInteger(qty) || qty <= 0 || curve.length === 0 || total <= 0) return [];
  const shares = curve.map((c) => (qty * c.rate) / total);
  const pieces = shares.map((x) => Math.floor(x + 1e-9));
  let left = qty - pieces.reduce((s, p) => s + p, 0);
  const order = shares.map((x, i) => ({ i, frac: x - pieces[i] })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const o of order) {
    if (left <= 0) break;
    pieces[o.i]++;
    left--;
  }
  return curve.map((c, i) => ({ size: c.size, qty: pieces[i] })).filter((p) => p.qty > 0);
}

export function sizeSplitText(split: readonly SizePieces[]): string {
  if (split.length === 0) return "No sales of this colour in 28 days, so there is no size split.";
  return `Sizes by sales, sold-out days left out: ${split.map((p) => `${p.size} ${p.qty}`).join(", ")}.`;
}
