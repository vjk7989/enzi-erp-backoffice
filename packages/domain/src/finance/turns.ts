import { localToday } from "../dates";
import type { Result } from "../procurement/requisition";
import { isMaterialSku, type Movement } from "../stock/ledger";
import { stockValue, type SkuCost } from "./valuation";

export type TurnsInput = { key: string; label: string; cogsMinor: number; openingMinor: number; closingMinor: number };
export type TurnsRow = TurnsInput & { averageMinor: number; turns: number | null; daysOnHand: number | null };

const round = (n: number, places: number) => Math.round((n + Number.EPSILON) * 10 ** places) / 10 ** places;

function withRatios(line: TurnsInput, days: number): TurnsRow {
  const average = (line.openingMinor + line.closingMinor) / 2;
  const ok = average > 0 && line.cogsMinor > 0;
  return {
    ...line,
    averageMinor: Math.round(average),
    turns: ok ? round(line.cogsMinor / average, 2) : null,
    daysOnHand: ok ? round((average / line.cogsMinor) * days, 1) : null,
  };
}

/** Turns and days on hand per line over `days` days; the total is worked from the summed inputs. */
export function inventoryTurns(lines: readonly TurnsInput[], days: number): { rows: TurnsRow[]; total: TurnsRow } {
  const sum = (f: (l: TurnsInput) => number) => lines.reduce((s, l) => s + f(l), 0);
  const total = { key: "", label: "Total", cogsMinor: sum((l) => l.cogsMinor), openingMinor: sum((l) => l.openingMinor), closingMinor: sum((l) => l.closingMinor) };
  return { rows: lines.map((l) => withRatios(l, days)), total: withRatios(total, days) };
}

/**
 * Turns inputs for one company's garment movements from `from` to `to` (both included): COGS is net pieces sold at the average cost
 * on `to`; opening and closing are pieces on hand at the day before `from` and at `to`, each at that day's average.
 */
export function turnsLines(
  movements: readonly Movement[],
  costsAt: (date: string) => Readonly<Record<string, SkuCost>>,
  from: string,
  to: string,
  keyOf: (m: Movement) => { key: string; label: string },
): Result<{ lines: TurnsInput[]; unvalued: string[] }> {
  const [y, mo, d] = from.split("-").map(Number);
  const before = localToday(new Date(y!, mo! - 1, d! - 1));
  const openingCosts = costsAt(before);
  const closingCosts = costsAt(to);

  type Piece = Pick<Movement, "skuId" | "state" | "ownerId" | "qty">;
  const groups = new Map<string, { label: string; sold: Piece[]; opening: Piece[]; closing: Piece[] }>();
  for (const m of movements) {
    const day = localToday(new Date(m.at));
    if (isMaterialSku(m.skuId) || day > to) continue;
    const { key, label } = keyOf(m);
    const g = groups.get(key) ?? { label, sold: [], opening: [], closing: [] };
    groups.set(key, g);
    // The movements are one company's already, so stockValue is given one blank owner.
    const piece = { skuId: m.skuId, state: m.state, ownerId: "", qty: m.qty };
    g.closing.push(piece);
    if (day <= before) g.opening.push(piece);
    else if (m.kind === "sale" || m.kind === "sale-return") g.sold.push({ ...piece, state: "ready", qty: -m.qty });
  }

  const lines: TurnsInput[] = [];
  const unvalued = new Set<string>();
  for (const [key, g] of groups) {
    const values: number[] = [];
    for (const [pieces, costs] of [[g.sold, closingCosts], [g.opening, openingCosts], [g.closing, closingCosts]] as const) {
      const v = stockValue(pieces, costs, "");
      if (!v.ok) return v;
      v.patch.unvalued.forEach((id) => unvalued.add(id));
      values.push(v.patch.totalMinor);
    }
    const [cogsMinor, openingMinor, closingMinor] = values as [number, number, number];
    if (cogsMinor !== 0 || openingMinor !== 0 || closingMinor !== 0) lines.push({ key, label: g.label, cogsMinor, openingMinor, closingMinor });
  }
  lines.sort((a, b) => a.label.localeCompare(b.label));
  return { ok: true, patch: { lines, unvalued: [...unvalued].sort() } };
}
