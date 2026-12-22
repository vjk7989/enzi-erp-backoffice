import { z } from "zod";
import { nextNumber } from "../masters";
import { catalogueProblems } from "./adjustment";
import { balances, onHand, type Movement, type NewMovement } from "./ledger";

const OWNER = "co-in";

const ConversionLineSchema = z.object({ skuId: z.string().min(1), qty: z.number().int().positive() });
export type ConversionLine = z.infer<typeof ConversionLineSchema>;

/** A posted conversion: one item out, one (convert) or several (split) in. Never edited: a mistake is converted back. */
export const ConversionSchema = z.object({
  id: z.string().min(1),
  /** CNV-000001 */
  number: z.string().min(1),
  locationId: z.string().min(1),
  from: ConversionLineSchema,
  outputs: z.array(ConversionLineSchema).min(1).max(5),
  /** Rupees. */
  extraCost: z.number().finite().nonnegative(),
  note: z.string().default(""),
  by: z.string().min(1),
  at: z.iso.datetime(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Conversion = z.infer<typeof ConversionSchema>;

export const nextConversionNumber = (existing: readonly string[]) => nextNumber("CNV", existing);

export const conversionKind = (c: Pick<Conversion, "outputs">): "Convert" | "Split" => (c.outputs.length > 1 ? "Split" : "Convert");

const isPieces = (n: number) => Number.isInteger(n) && n > 0;

/** Sentences for what is wrong with a draft; empty means it can be posted. `skus` maps each catalogue SKU id to its label. */
export function conversionProblems(
  d: Pick<Conversion, "locationId" | "from" | "outputs" | "extraCost">,
  known: { places: readonly { id: string; kind: string; name: string }[]; skus: ReadonlyMap<string, string>; ledger: readonly Movement[] },
): string[] {
  const label = (skuId: string) => known.skus.get(skuId) ?? skuId;
  const out = catalogueProblems(
    [d.from, ...d.outputs].map((l) => ({ skuId: l.skuId, locationId: d.locationId })),
    { places: known.places, skuIds: new Set(known.skus.keys()) },
  );
  if (!isPieces(d.from.qty)) out.push("Convert a whole number of pieces above zero.");
  if (d.outputs.length === 0) out.push("Add at least one item to make.");
  if (d.outputs.length > 5) out.push("Split into at most 5 items.");
  for (const o of d.outputs) if (!isPieces(o.qty)) out.push(`Make a whole number of pieces above zero of ${label(o.skuId)}.`);
  if (d.outputs.some((o) => o.skuId === d.from.skuId)) out.push(`${label(d.from.skuId)} cannot be made from itself.`);
  const made = d.outputs.map((o) => o.skuId);
  for (const id of new Set(made.filter((id, i) => made.indexOf(id) !== i))) out.push(`${label(id)} is listed twice. Raise its quantity instead.`);
  const paise = d.extraCost * 100;
  if (!(Number.isFinite(paise) && paise >= 0 && Math.abs(Math.round(paise) - paise) < 1e-6)) out.push("Enter the extra cost in rupees and paise, zero or more.");
  const place = known.places.find((p) => p.id === d.locationId);
  if (place && (place.kind === "warehouse" || place.kind === "store") && known.skus.has(d.from.skuId) && isPieces(d.from.qty)) {
    const ready = onHand(known.ledger, { skuId: d.from.skuId, locationId: d.locationId, state: "ready", ownerId: OWNER });
    if (d.from.qty > ready) out.push(`Only ${ready} ${label(d.from.skuId)} are ready at ${place.name}. Convert at most that.`);
  }
  return out;
}

/** The input out of ready stock (unbinned first, then bins in code order) and each output in, unbinned. Post them in one ledger batch. */
export function conversionMovements(
  c: Pick<Conversion, "id" | "number" | "locationId" | "from" | "outputs" | "by" | "at">,
  ledger: readonly Movement[],
): NewMovement[] {
  const base = {
    at: c.at,
    locationId: c.locationId,
    state: "ready" as const,
    ownerId: OWNER,
    kind: "conversion" as const,
    reason: `Conversion ${c.number}`,
    refType: "conversion",
    refId: c.id,
    by: c.by,
  };
  const rows = balances(ledger, { skuId: c.from.skuId, locationId: c.locationId, state: "ready", ownerId: OWNER })
    .filter((r) => r.qty > 0)
    .sort((x, y) => Number(!!x.binId) - Number(!!y.binId) || (x.binId ?? "").localeCompare(y.binId ?? ""));
  const movements: NewMovement[] = [];
  let left = c.from.qty;
  for (const r of rows) {
    const n = Math.min(left, r.qty);
    if (n <= 0) continue;
    movements.push({ ...base, skuId: c.from.skuId, qty: -n, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) });
    left -= n;
  }
  // A shortfall still goes out (unbinned), so the ledger's negative guard refuses the whole batch.
  if (left > 0) movements.push({ ...base, skuId: c.from.skuId, qty: -left });
  return [...movements, ...c.outputs.map((o) => ({ ...base, skuId: o.skuId, qty: o.qty }))];
}
