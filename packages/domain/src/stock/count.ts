import { z } from "zod";
import { can } from "../access";
import { nextNumber, type UserRole } from "../masters";
import { STOCK_STATES, balances, type Movement, type NewMovement } from "./ledger";

export const COUNT_TYPES = ["section", "full"] as const;
export type CountType = (typeof COUNT_TYPES)[number];
export const COUNT_TYPE_LABELS: Record<CountType, string> = { section: "Section count", full: "Full count" };

export const COUNT_STATUSES = ["planned", "counting", "submitted", "review", "recount-requested", "approved", "cancelled"] as const;
export type CountStatus = (typeof COUNT_STATUSES)[number];
export const COUNT_STATUS_LABELS: Record<CountStatus, string> = {
  planned: "Planned",
  counting: "Counting",
  submitted: "Submitted",
  review: "In review",
  "recount-requested": "Recount requested",
  approved: "Approved",
  cancelled: "Cancelled",
};

/** Only ready stock is counted. */
export const COUNTED_STATE = "ready" as const;
export const COUNT_REASON = "Stock taking results";

export const CountLineSchema = z.object({
  skuId: z.string().min(1),
  binId: z.string().min(1).optional(),
  state: z.enum(STOCK_STATES),
  ownerId: z.string().min(1),
  /** Ready pieces the ledger showed when counting started. */
  expected: z.number().min(0),
  counted: z.number().min(0).optional(),
});
export type CountLine = z.infer<typeof CountLineSchema>;

export const CountSchema = z.object({
  id: z.string().min(1),
  /** CNT-000001 */
  number: z.string().min(1),
  type: z.enum(COUNT_TYPES),
  locationId: z.string().min(1),
  /** Zones and bins to count; both empty means the whole place. */
  zones: z.array(z.string()).default([]),
  bins: z.array(z.string()).default([]),
  /** YYYY-MM-DD */
  dueDate: z.string().min(1),
  counterId: z.string().min(1),
  status: z.enum(COUNT_STATUSES),
  /** Set when counting starts: the moment the expected quantities were read from the ledger. */
  frozenAt: z.iso.datetime().optional(),
  lines: z.array(CountLineSchema).default([]),
  submittedAt: z.iso.datetime().optional(),
  decidedAt: z.iso.datetime().optional(),
  decidedBy: z.string().optional(),
  /** The count plan this count was created from. */
  planId: z.string().optional(),
  /** Why a planned count differs from its plan, e.g. the counter was changed. */
  note: z.string().optional(),
  /** A recount counts only the lines the approver sent back. */
  parentId: z.string().optional(),
  recountId: z.string().optional(),
  createdBy: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Count = z.infer<typeof CountSchema>;

export const nextCountNumber = (existing: readonly string[]) => nextNumber("CNT", existing);

const round3 = (x: number) => Math.round(x * 1000) / 1000;
const lineKey = (l: Pick<CountLine, "skuId" | "binId" | "ownerId">) => [l.skuId, l.binId ?? "", l.ownerId].join("|");

/** Counted minus expected; undefined until the line has been counted. */
export const variance = (l: Pick<CountLine, "expected" | "counted">): number | undefined =>
  l.counted === undefined ? undefined : round3(l.counted - l.expected);

export const isMatched = (l: Pick<CountLine, "expected" | "counted">): boolean => variance(l) === 0;

/** Pieces that differ, shown without sign ("N pieces"). */
export const differencePieces = (lines: readonly Pick<CountLine, "expected" | "counted">[]): number =>
  round3(lines.reduce((s, l) => s + Math.abs(variance(l) ?? 0), 0));

export const unmatchedLines = <L extends Pick<CountLine, "expected" | "counted">>(lines: readonly L[]): L[] =>
  lines.filter((l) => variance(l) !== undefined && variance(l) !== 0);

const inScope = (c: Pick<Count, "zones" | "bins">, binId: string | undefined, bins: readonly { code: string; zone: string }[]): boolean => {
  if (c.zones.length === 0 && c.bins.length === 0) return true;
  if (binId === undefined) return false;
  return c.bins.includes(binId) || c.zones.includes(bins.find((b) => b.code === binId)?.zone ?? "");
};

/**
 * Freezes the expected quantities. A count with lines already (a recount) re-reads only those lines;
 * otherwise every ready balance at the place within the scope becomes a line.
 */
export function snapshot(
  count: Pick<Count, "locationId" | "zones" | "bins" | "lines">,
  ledger: readonly Movement[],
  at: string,
  placeBins: readonly { code: string; zone: string }[] = [],
): { frozenAt: string; lines: CountLine[] } {
  const upTo = ledger.filter((m) => m.at <= at);
  const rows = balances(upTo, { locationId: count.locationId, state: COUNTED_STATE });
  const expectedOf = (l: Pick<CountLine, "skuId" | "binId" | "ownerId">) =>
    rows.find((r) => lineKey(r) === lineKey(l))?.qty ?? 0;
  const lines: CountLine[] =
    count.lines.length > 0
      ? count.lines.map((l) => ({ skuId: l.skuId, ...(l.binId ? { binId: l.binId } : {}), state: l.state, ownerId: l.ownerId, expected: Math.max(0, expectedOf(l)) }))
      : rows
          .filter((r) => r.qty > 0 && inScope(count, r.binId, placeBins))
          .map((r) => ({ skuId: r.skuId, ...(r.binId ? { binId: r.binId } : {}), state: r.state, ownerId: r.ownerId, expected: r.qty }))
          .sort((a, b) => (a.binId ?? "").localeCompare(b.binId ?? "") || a.skuId.localeCompare(b.skuId));
  return { frozenAt: at, lines };
}

/** Lines grouped by bin ("No bin" for stock kept loose), in bin order. */
export function groupByBin<L extends Pick<CountLine, "binId">>(lines: readonly L[]): { bin: string; lines: L[] }[] {
  const groups = new Map<string, L[]>();
  for (const l of lines) groups.set(l.binId ?? "", [...(groups.get(l.binId ?? "") ?? []), l]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([bin, ls]) => ({ bin: bin || "No bin", lines: ls }));
}

/** Ledger movements for the line's SKU and place after the freeze, oldest first. A pure ledger query. */
export function movementsSince(
  ledger: readonly Movement[],
  count: Pick<Count, "locationId" | "frozenAt">,
  line: Pick<CountLine, "skuId">,
): Movement[] {
  if (!count.frozenAt) return [];
  return ledger
    .filter((m) => m.skuId === line.skuId && m.locationId === count.locationId && m.at > count.frozenAt!)
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** One `count-correction` per differing line, for the difference to the frozen quantity so later movements are kept. */
export function approvalMovements(count: Pick<Count, "id" | "locationId" | "lines">, by: string, at: string): NewMovement[] {
  return unmatchedLines(count.lines).map((l) => ({
    at,
    skuId: l.skuId,
    locationId: count.locationId,
    ...(l.binId ? { binId: l.binId } : {}),
    state: l.state,
    ownerId: l.ownerId,
    qty: variance(l)!,
    kind: "count-correction" as const,
    reason: COUNT_REASON,
    refType: "count",
    refId: count.id,
    by,
  }));
}

/** A planned count for only the lines that were sent back; expected quantities are read again when it starts. */
export function recountDraft(
  parent: Pick<Count, "id" | "type" | "locationId" | "zones" | "bins" | "counterId" | "lines">,
  keys: readonly string[],
  fields: { dueDate: string; number: string; createdBy: string },
): Omit<Count, "id" | "createdAt" | "updatedAt"> {
  const sent = parent.lines.filter((l) => keys.includes(lineKey(l)));
  return {
    number: fields.number,
    type: parent.type,
    locationId: parent.locationId,
    zones: parent.zones,
    bins: parent.bins,
    dueDate: fields.dueDate,
    counterId: parent.counterId,
    status: "planned",
    lines: sent.map(({ counted: _counted, ...l }) => l),
    parentId: parent.id,
    createdBy: fields.createdBy,
  };
}

export { lineKey as countLineKey };

const TRANSITIONS: Record<CountStatus, readonly CountStatus[]> = {
  planned: ["counting", "cancelled"],
  counting: ["submitted", "cancelled"],
  submitted: ["review", "approved", "recount-requested", "cancelled"],
  review: ["approved", "recount-requested", "cancelled"],
  "recount-requested": [],
  approved: [],
  cancelled: [],
};

export const canMoveCount = (from: CountStatus, to: CountStatus): boolean => TRANSITIONS[from].includes(to);

/** Every line has a counted quantity, so the sheet can be submitted. */
export const isComplete = (c: Pick<Count, "lines">): boolean => c.lines.length > 0 && c.lines.every((l) => l.counted !== undefined);

/** Sentences for what is wrong with a new plan. */
export function planProblems(p: Pick<Count, "locationId" | "dueDate" | "counterId" | "type" | "zones" | "bins">): string[] {
  const out: string[] = [];
  if (!p.locationId) out.push("Choose the place to count.");
  if (!p.counterId) out.push("Choose who counts.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.dueDate)) out.push("Choose a due date.");
  if (p.type === "full" && (p.zones.length > 0 || p.bins.length > 0)) out.push("A full count covers the whole place.");
  return out;
}

/** Counting needs `stock.count`; a store manager counts only at their own store. */
export function canCountAt(user: { role: UserRole; status?: "active" | "inactive"; locationId?: string }, locationId: string): boolean {
  return can(user, "stock.count") && (user.role !== "store" || user.locationId === locationId);
}

