import { LOYALTY_RULES, type Member } from "./customer";
import { policy } from "../policy";

export const POINT_KINDS = ["earn", "redeem", "reverse", "restore"] as const;
export type PointKind = (typeof POINT_KINDS)[number];

/** Append-only; `points` is always a positive whole number, the kind gives the direction. `at` is YYYY-MM-DD. */
export type PointEntry = { at: string; customerId: string; kind: PointKind; points: number; ref: string };

export type PointResult<T> = ({ ok: true } & T) | { ok: false; error: string };

const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** Same day and month, 12 months on (29 Feb becomes 28 Feb). */
export const expiresOn = (earnedAt: string): string => {
  const [y, m, d] = earnedAt.split("-").map(Number);
  const year = y + LOYALTY_RULES.expiryMonths / 12;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${year}-${String(m).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
};

type Lot = { expires: string; left: number };

/** Walks the entries in order. Earned and restored points make a lot; redeemed and reversed points use the oldest live lots first. */
function lots(all: readonly PointEntry[], customerId: string, today: string): Lot[] {
  const out: Lot[] = [];
  for (const e of all.filter((x) => x.customerId === customerId)) {
    if (e.kind === "earn" || e.kind === "restore") {
      out.push({ expires: expiresOn(e.at), left: e.points });
      continue;
    }
    let need = e.points;
    for (const l of out) {
      if (need === 0) break;
      if (l.expires <= e.at || l.left === 0) continue;
      const take = Math.min(l.left, need);
      l.left -= take;
      need -= take;
    }
  }
  return out.filter((l) => l.expires > today && l.left > 0);
}

export const balance = (entries: readonly PointEntry[], customerId: string, today: string): number =>
  lots(entries, customerId, today).reduce((s, l) => s + l.left, 0);

/** Points that lapse after today and on or before today + days. */
export const expiringWithin = (entries: readonly PointEntry[], customerId: string, days: number, today: string): number => {
  const limit = addDays(today, days);
  return lots(entries, customerId, today)
    .filter((l) => l.expires <= limit)
    .reduce((s, l) => s + l.left, 0);
};

/** Points for a paid amount (cash, card or UPI); null when it rounds to nothing. */
export function earn(customerId: string, paid: number, tier: Member["tier"], ref: string, at: string): PointEntry | null {
  const base = Math.floor(paid / policy("selling.rupeesPerPoint"));
  const points = tier === "founding" ? base * policy("selling.foundingPointsTimes") : base;
  return points > 0 ? { at, customerId, kind: "earn", points, ref } : null;
}

/** The day the return window starts for these points; null while the order is not fully delivered. */
export type PointStart = (e: PointEntry) => string | null;

/** Points earned and not reversed, per order reference, whose window is still open today or has not started (R8). `from` is the first day they can be used. */
export function waitingPoints(entries: readonly PointEntry[], customerId: string, today: string, startOf: PointStart): { ref: string; points: number; from: string | null }[] {
  // Lapsed earns are out: `balance` no longer holds them, so waiting must not take them off again.
  const own = entries.filter((e) => e.customerId === customerId && (e.kind !== "earn" || expiresOn(e.at) > today));
  const window = policy("selling.returnWindowDays");
  return [...new Set(own.filter((e) => e.kind === "earn").map((e) => e.ref))].flatMap((ref) => {
    const of = own.filter((e) => e.ref === ref);
    const earned = of.filter((e) => e.kind === "earn");
    const points = earned.reduce((s, e) => s + e.points, 0) - of.filter((e) => e.kind === "reverse").reduce((s, e) => s + e.points, 0);
    const start = startOf(earned[0]!);
    const from = start === null ? null : addDays(start, window + 1);
    return points > 0 && (from === null || today < from) ? [{ ref, points, from }] : [];
  });
}

/** balance() less waitingPoints(), never below zero. balance() itself does not change (R9). */
export function usablePoints(entries: readonly PointEntry[], customerId: string, today: string, startOf: PointStart): number {
  const waiting = waitingPoints(entries, customerId, today, startOf).reduce((s, w) => s + w.points, 0);
  return Math.max(0, balance(entries, customerId, today) - waiting);
}

/** With `startOf`, only usable points can be spent; without it, the whole balance. */
export function redeem(
  entries: readonly PointEntry[],
  customerId: string,
  points: number,
  ref: string,
  at: string,
  startOf?: PointStart,
): PointResult<{ entry: PointEntry }> {
  if (!Number.isInteger(points) || points <= 0) return { ok: false, error: "Enter a whole number of points above zero" };
  const all = balance(entries, customerId, at);
  const have = startOf ? usablePoints(entries, customerId, at, startOf) : all;
  if (points > have) {
    return { ok: false, error: have < all ? `Only ${have} points can be used now; ${all - have} more after the return window.` : `Only ${have} points available` };
  }
  return { ok: true, entry: { at, customerId, kind: "redeem", points, ref } };
}

/**
 * Entries for a return against an order: the points earned on the returned share are reversed and the points spent on that share
 * are restored. The share is cumulative (`previouslyReturnedValue` plus this return) and rounded once, so a full set of partial
 * returns reverses and restores exactly all of it; never more than what is still open on the order.
 */
export function forReturn(
  entries: readonly PointEntry[],
  o: { customerId: string; orderRef: string; orderValue: number; returnedValue: number; previouslyReturnedValue?: number; at: string },
): PointEntry[] {
  const sum = (k: PointKind) =>
    entries.filter((e) => e.ref === o.orderRef && e.customerId === o.customerId && e.kind === k).reduce((s, e) => s + e.points, 0);
  const share = Math.min(1, Math.max(0, ((o.previouslyReturnedValue ?? 0) + o.returnedValue) / o.orderValue));
  const plan = (total: number, done: number) => Math.max(0, Math.min(total - done, Math.round(total * share) - done));
  const make = (kind: PointKind, points: number): PointEntry[] =>
    points > 0 ? [{ at: o.at, customerId: o.customerId, kind, points, ref: o.orderRef }] : [];
  return [...make("reverse", plan(sum("earn"), sum("reverse"))), ...make("restore", plan(sum("redeem"), sum("restore")))];
}

/** The earliest day any live points lapse (after today), or null when there are none. */
export const nextExpiry = (entries: readonly PointEntry[], customerId: string, today: string): string | null =>
  lots(entries, customerId, today)
    .map((l) => l.expires)
    .sort()[0] ?? null;
