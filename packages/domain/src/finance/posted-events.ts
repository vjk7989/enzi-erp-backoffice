import type { Movement } from "../stock/ledger";
import { sourceKey, type Journal, type NewJournal } from "./journal";
import { dayOf } from "./post-stock";

/**
 * The events that have no journal yet. The one rule for everything that can happen several times to one order.
 * `base` is the key from before E38.15, without an event: a journal with exactly that key is an old one, and `covers` says
 * which of the events still left it was made for. New journals always use `eventKey`, so they never need `covers`.
 */
export function openEvents<E extends { id: string }>(
  base: string,
  events: readonly E[],
  journals: readonly Journal[],
  covers: (old: Journal, left: readonly E[]) => readonly E[],
): E[] {
  // only this order's journals are kept: this runs once per order, over every journal
  const posted = new Map<string, Journal>();
  for (const j of journals) if (j.source !== "manual" && j.source.key.startsWith(base)) posted.set(j.source.key, j);
  const left = events.filter((e) => !posted.has(eventKey(base, e.id)));
  const old = posted.get(base);
  if (!old) return left;
  const covered = new Set(covers(old, left));
  return left.filter((e) => !covered.has(e));
}

export const eventKey = (base: string, eventId: string): string => `${base}:${eventId}`;

/** The same draft under its event's key. source.id stays the order, so links and labels keep working. */
export function forEvent<D extends NewJournal>(draft: D, eventId: string): D {
  if (draft.source === "manual") return draft;
  return { ...draft, source: { ...draft.source, key: eventKey(draft.source.key, eventId) } };
}

const sides = (j: Pick<Journal, "lines">) => JSON.stringify(j.lines.map((l) => [l.account, l.debit, l.credit]));

/** Old credit-issue and points journals: the first entry with the same date and lines, or none. */
export const coversOne = <E extends { draft: NewJournal }>(old: Journal, left: readonly E[]): readonly E[] => {
  const hit = left.find((e) => e.draft.date === old.date && sides(e.draft) === sides(old));
  return hit ? [hit] : [];
};

const SALE_REFS = ["pos-sale", "sales-order"];

/**
 * Sale rows not yet in cost of sales, one item per order, owner and shipping action (rows with the same `at`), as openEvents gives them.
 * Used by posting AND by the landed-cost split, so both always agree on what is in the books.
 * Only rows with refType pos-sale or sales-order; old journals cover the rows recorded and dated up to them.
 */
export function openSales(
  movements: readonly Movement[],
  journals: readonly Journal[],
): { id: string /* at */; refId: string; ownerId: string; rows: Movement[] }[] {
  const orders = new Map<string, { id: string; row: Movement }[]>();
  for (const m of movements) {
    if (m.kind !== "sale" || m.refId === undefined || m.refType === undefined || !SALE_REFS.includes(m.refType)) continue;
    const base = sourceKey("cogs", m.refId, m.ownerId);
    const rows = orders.get(base) ?? [];
    orders.set(base, rows);
    rows.push({ id: m.at, row: m });
  }
  return [...orders].flatMap(([base, events]) => {
    const open = openEvents(base, events, journals, (old, left) =>
      left.filter(({ row }) => row.createdAt <= old.at && dayOf(row.at) <= old.date),
    );
    const actions = new Map<string, Movement[]>();
    for (const { id, row } of open) actions.set(id, [...(actions.get(id) ?? []), row]);
    return [...actions].map(([id, rows]) => ({ id, refId: rows[0]!.refId!, ownerId: rows[0]!.ownerId, rows }));
  });
}
