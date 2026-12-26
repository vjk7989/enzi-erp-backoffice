import { z } from "zod";
import { policy } from "../policy";

/** Quantities are kept to 3 decimals so floating-point residue never shows up as stock. */
export const round3 = (x: number) => Math.round(x * 1000) / 1000;

export const STOCK_STATES = [
  "on-the-way",
  "awaiting-inspection",
  "ready",
  "reserved",
  "held",
  "rejected",
  "rework",
] as const;
export type StockState = (typeof STOCK_STATES)[number];

export const MOVEMENT_KINDS = [
  "opening",
  "receipt",
  "transfer-out",
  "transfer-in",
  "state-change",
  "owner-change",
  "adjustment",
  "count-correction",
  "reversal",
  "sale-reservation",
  "bin-move",
  "sale",
  "sale-return",
  "consumption",
  "conversion",
  "supplier-return",
] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const MovementSchema = z.object({
  id: z.string().min(1),
  at: z.iso.datetime(),
  skuId: z.string().min(1),
  locationId: z.string().min(1),
  binId: z.string().min(1).optional(),
  lotId: z.string().min(1).nullish(),
  state: z.enum(STOCK_STATES),
  ownerId: z.string().min(1),
  qty: z
    .number()
    .finite()
    .refine((n) => n !== 0, "Quantity cannot be zero")
    .refine((n) => Math.abs(round3(n) - n) < 1e-9, "Use at most 3 decimals"),
  kind: z.enum(MOVEMENT_KINDS),
  reason: z.string().optional(),
  /** The defect type a hold or reject was made for; `reason` then holds the note. */
  defectTypeId: z.string().min(1).optional(),
  refType: z.string().optional(),
  refId: z.string().optional(),
  by: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Movement = z.infer<typeof MovementSchema>;
/** A movement before the repository stamps its id and timestamps. */
export type NewMovement = Omit<Movement, "id" | "createdAt" | "updatedAt">;

export interface BalanceFilter {
  skuId?: string;
  locationId?: string;
  binId?: string;
  lotId?: string;
  state?: StockState;
  ownerId?: string;
}

export interface BalanceRow {
  skuId: string;
  locationId: string;
  binId?: string;
  lotId?: string;
  state: StockState;
  ownerId: string;
  qty: number;
  /** True when the sum is below zero: the data is bad and needs a look. */
  negative: boolean;
}

type Placed = Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">;

const keyOf = (m: Placed) => [m.skuId, m.locationId, m.binId ?? "", m.lotId ?? "", m.state, m.ownerId].join("|");

function matches(m: Placed, f: BalanceFilter): boolean {
  return (
    (f.skuId === undefined || m.skuId === f.skuId) &&
    (f.locationId === undefined || m.locationId === f.locationId) &&
    (f.binId === undefined || m.binId === f.binId) &&
    (f.lotId === undefined || (m.lotId ?? undefined) === f.lotId) &&
    (f.state === undefined || m.state === f.state) &&
    (f.ownerId === undefined || m.ownerId === f.ownerId)
  );
}

/** Sums movements by SKU x location x bin x state x owner. Zero rows are dropped; negative rows are kept and flagged. */
export function balances(movements: readonly Placed[], filter: BalanceFilter = {}): BalanceRow[] {
  const sums = new Map<string, BalanceRow>();
  for (const m of movements) {
    if (!matches(m, filter)) continue;
    const key = keyOf(m);
    const row = sums.get(key);
    if (row) row.qty += m.qty;
    else {
      sums.set(key, {
        skuId: m.skuId,
        locationId: m.locationId,
        ...(m.binId !== undefined ? { binId: m.binId } : {}),
        ...(m.lotId ? { lotId: m.lotId } : {}),
        state: m.state,
        ownerId: m.ownerId,
        qty: m.qty,
        negative: false,
      });
    }
  }
  const rows = [...sums.values()];
  for (const r of rows) r.qty = round3(r.qty);
  const kept = rows.filter((r) => r.qty !== 0);
  for (const r of kept) r.negative = r.qty < 0;
  return kept;
}

export function onHand(movements: readonly Placed[], filter: BalanceFilter = {}): number {
  return round3(movements.reduce((sum, m) => (matches(m, filter) ? sum + m.qty : sum), 0));
}

/**
 * What can be sold now. A reservation is a state change ready -> reserved (kind sale-reservation),
 * so a piece is counted once and ready is already net of reserved. Online keeps the last pieces back (a policy).
 */
export function sellable(
  movements: readonly Placed[],
  skuId: string,
  locationId: string,
  { channel, ownerId }: { channel: "store" | "online"; ownerId?: string },
): number {
  const ready = Math.max(0, onHand(movements, { skuId, locationId, state: "ready", ownerId }));
  return channel === "online" ? Math.max(0, ready - policy("selling.onlineBuffer")) : ready;
}

export function stockFlag(qty: number, min: number): "out" | "low" | "ok" {
  if (qty <= 0) return "out";
  return qty <= min ? "low" : "ok";
}

/** Fabric, trim and packaging sit in the ledger under their material id (`mat-...`); garment views ignore them. */
export const isMaterialSku = (skuId: string): boolean => skuId.startsWith("mat-");

function wholePieces(qty: number): number {
  if (!Number.isInteger(qty) || qty <= 0) throw new Error("Quantity must be a whole number of pieces above zero.");
  return qty;
}

function pieces(qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) throw new Error("Quantity must be a number above zero.");
  return qty;
}

interface Common {
  skuId: string;
  locationId: string;
  binId?: string;
  lotId?: string | null;
  ownerId: string;
  at: string;
  by: string;
  reason?: string;
  defectTypeId?: string;
  refType?: string;
  refId: string;
}

const base = (c: Common, kind: MovementKind) => ({
  at: c.at,
  skuId: c.skuId,
  locationId: c.locationId,
  ...(c.binId !== undefined ? { binId: c.binId } : {}),
  ...(c.lotId ? { lotId: c.lotId } : {}),
  ownerId: c.ownerId,
  kind,
  ...(c.reason !== undefined ? { reason: c.reason } : {}),
  ...(c.defectTypeId !== undefined ? { defectTypeId: c.defectTypeId } : {}),
  ...(c.refType !== undefined ? { refType: c.refType } : {}),
  refId: c.refId,
  by: c.by,
});

/** `qty` is the positive number of pieces. */
export function stateChange(i: Common & { from: StockState; to: StockState; qty: number }): [NewMovement, NewMovement] {
  const qty = pieces(i.qty);
  if (i.from === i.to) throw new Error("Nothing to change.");
  return [
    { ...base(i, "state-change"), state: i.from, qty: -qty },
    { ...base(i, "state-change"), state: i.to, qty },
  ];
}

/** The pieces stay where they are and in the same state; only the owning company changes. */
export function ownerChange(
  i: Omit<Common, "ownerId"> & { state: StockState; fromOwner: string; toOwner: string; qty: number },
): [NewMovement, NewMovement] {
  const qty = pieces(i.qty);
  if (i.fromOwner === i.toOwner) throw new Error("Nothing to change.");
  const place = { ...i, ownerId: i.fromOwner };
  return [
    { ...base(place, "owner-change"), state: i.state, qty: -qty },
    { ...base({ ...place, ownerId: i.toOwner }, "owner-change"), state: i.state, qty },
  ];
}

/** Moves pieces between bins of one location, or from no bin into a bin; state and owner stay. */
export function binMove(
  i: Omit<Common, "binId"> & { fromBin?: string; toBin: string; state: StockState; qty: number },
): [NewMovement, NewMovement] {
  const qty = pieces(i.qty);
  if (i.fromBin === i.toBin) throw new Error("Nothing to change.");
  return [
    { ...base({ ...i, binId: i.fromBin }, "bin-move"), state: i.state, qty: -qty },
    { ...base({ ...i, binId: i.toBin }, "bin-move"), state: i.state, qty },
  ];
}

/** Leaves the source. `locationId` is the place it leaves. */
export function transferOut(i: Common & { qty: number; state?: StockState }): NewMovement {
  return { ...base(i, "transfer-out"), state: i.state ?? "ready", qty: -pieces(i.qty) };
}

/** Arrives at the destination as on-the-way; receiving it is a state change to ready. */
export function transferIn(i: Common & { qty: number }): NewMovement {
  return { ...base(i, "transfer-in"), state: "on-the-way", qty: pieces(i.qty) };
}

/** Pieces sold leave the place: out of ready (till) or out of reserved (shipped order). */
export function saleOut(i: Common & { qty: number; state?: "ready" | "reserved" }): NewMovement {
  return { ...base(i, "sale"), state: i.state ?? "ready", qty: -wholePieces(i.qty) };
}

/** Material used up by a production order leaves ready stock; `qty` is the positive amount (metres, kilos, pieces). */
export function consumptionOut(i: Common & { qty: number }): NewMovement {
  return { ...base({ ...i, refType: "production-order" }, "consumption"), state: "ready", qty: -pieces(round3(i.qty)) };
}

/** Pieces come back from a customer and wait for inspection. */
export function saleReturnIn(i: Common & { qty: number }): NewMovement {
  return { ...base(i, "sale-return"), state: "awaiting-inspection", qty: wholePieces(i.qty) };
}

/** Stock leaving for the supplier. `qty` is positive; the row is written negative, from the exact state, bin and roll given. */
export function supplierReturnOut(i: Common & { qty: number; state: "ready" | "held" | "rejected" }): NewMovement {
  return { ...base(i, "supplier-return"), state: i.state, qty: -pieces(round3(i.qty)) };
}

/** The opposite movement, so a mistake is corrected without editing history. */
export function reverse(m: Movement, by: string, reason: string, at: string = new Date().toISOString()): NewMovement {
  return {
    at,
    skuId: m.skuId,
    locationId: m.locationId,
    ...(m.binId !== undefined ? { binId: m.binId } : {}),
    ...(m.lotId ? { lotId: m.lotId } : {}),
    state: m.state,
    ownerId: m.ownerId,
    qty: -m.qty,
    kind: "reversal",
    reason,
    ...(m.refType !== undefined ? { refType: m.refType } : {}),
    refId: m.id,
    by,
  };
}

const EXEMPT: readonly MovementKind[] = ["opening", "count-correction"];

/** Sentences for every balance the batch would push below zero. Empty means the batch is fine. */
export function validateMovementBatch(existing: readonly Movement[], batch: readonly NewMovement[]): string[] {
  const problems: string[] = [];
  const reversed = new Set(existing.filter((m) => m.kind === "reversal").map((m) => m.refId));
  for (const m of batch) {
    if (m.kind !== "reversal" || m.refId === undefined) continue;
    if (reversed.has(m.refId)) problems.push(`This movement was already reversed: ${m.refId}.`);
    reversed.add(m.refId);
  }
  const touched = new Map<string, NewMovement>();
  for (const m of batch) if (!EXEMPT.includes(m.kind)) touched.set(keyOf(m), m);
  if (touched.size === 0) return problems;
  const result = new Map<string, number>();
  for (const m of [...existing, ...batch]) {
    const k = keyOf(m);
    if (touched.has(k)) result.set(k, (result.get(k) ?? 0) + m.qty);
  }
  for (const [k, m] of touched) {
    const qty = round3(result.get(k) ?? 0);
    if (qty < 0) {
      problems.push(
        `Not enough stock: ${m.skuId} at ${m.locationId}${m.binId ? ` (bin ${m.binId})` : ""} is ${m.state}, owner ${m.ownerId}; this would leave ${qty}.`,
      );
    }
  }
  return problems;
}
