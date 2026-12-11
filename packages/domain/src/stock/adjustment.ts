import { z } from "zod";
import { nextNumber } from "../masters";
import { STOCK_STATES, balances, type Movement, type NewMovement } from "./ledger";

export const ADJUSTMENT_REASONS = ["damaged", "found", "theft-loss", "sample", "data-correction"] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  damaged: "Damaged",
  found: "Found",
  "theft-loss": "Theft or loss",
  sample: "Sample",
  "data-correction": "Data correction",
};

export const AdjustmentLineSchema = z.object({
  skuId: z.string().min(1),
  locationId: z.string().min(1),
  binId: z.string().min(1).optional(),
  state: z.enum(STOCK_STATES),
  ownerId: z.string().min(1),
  /** Positive adds pieces, negative takes them away. */
  qty: z.number().finite().refine((n) => n !== 0, "Quantity cannot be zero"),
});
export type AdjustmentLine = z.infer<typeof AdjustmentLineSchema>;

/** A posted adjustment. It is never edited: a correction is a new adjustment. */
export const AdjustmentSchema = z.object({
  id: z.string().min(1),
  /** ADJ-000001 */
  number: z.string().min(1),
  reason: z.enum(ADJUSTMENT_REASONS),
  note: z.string().default(""),
  lines: z.array(AdjustmentLineSchema),
  by: z.string().min(1),
  at: z.iso.datetime(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Adjustment = z.infer<typeof AdjustmentSchema>;

export const nextAdjustmentNumber = (existing: readonly string[]) => nextNumber("ADJ", existing);

/** Sentences for what is wrong with a draft; empty means it can be posted. */
export function adjustmentProblems(d: { reason: AdjustmentReason; note: string; lines: readonly Pick<AdjustmentLine, "qty">[] }): string[] {
  const out: string[] = [];
  if (d.lines.length === 0) out.push("Add at least one line.");
  if (d.lines.some((l) => !Number.isFinite(l.qty) || l.qty === 0)) out.push("Every line needs a quantity other than zero.");
  if (d.reason === "data-correction" && d.note.trim() === "") out.push("A data correction needs a note saying what was wrong.");
  return out;
}

/** One `adjustment` movement per line. Post them in one ledger batch so the negative guard sees them together. */
export function adjustmentMovements(a: Pick<Adjustment, "id" | "reason" | "note" | "lines" | "by" | "at">): NewMovement[] {
  const reason = a.note.trim() ? `${ADJUSTMENT_REASON_LABELS[a.reason]}: ${a.note.trim()}` : ADJUSTMENT_REASON_LABELS[a.reason];
  return a.lines.map((l) => ({
    at: a.at,
    skuId: l.skuId,
    locationId: l.locationId,
    ...(l.binId !== undefined ? { binId: l.binId } : {}),
    state: l.state,
    ownerId: l.ownerId,
    qty: l.qty,
    kind: "adjustment" as const,
    reason,
    refType: "adjustment",
    refId: a.id,
    by: a.by,
  }));
}

/** The company that owns the pieces already there; `fallback` when there are none. */
export function ownerAt(
  ledger: readonly Movement[],
  where: { skuId: string; locationId: string; binId?: string; state: Movement["state"] },
  fallback: string,
): string {
  return balances(ledger, where).find((r) => r.qty > 0 && r.binId === where.binId)?.ownerId ?? fallback;
}

/** Adjustments touch only warehouses and stores, and only SKUs that exist in the style catalogue. */
export function catalogueProblems(
  lines: readonly Pick<AdjustmentLine, "skuId" | "locationId">[],
  known: { places: readonly { id: string; kind: string }[]; skuIds: ReadonlySet<string> },
): string[] {
  const out = new Set<string>();
  for (const l of lines) {
    const place = known.places.find((p) => p.id === l.locationId);
    if (!place) out.add(`We do not know the place ${l.locationId}.`);
    else if (place.kind !== "warehouse" && place.kind !== "store") out.add("Stock can be adjusted only at a warehouse or a store.");
    if (!known.skuIds.has(l.skuId)) out.add(`${l.skuId} is not a SKU in the style catalogue.`);
  }
  return [...out];
}
