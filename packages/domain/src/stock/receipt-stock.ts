import { can } from "../access";
import type { Material } from "../masters";
import { stockQtyOf, type Receipt, type QcState } from "../procurement/receipt";
import type { Actor } from "../procurement/purchase-order";
import { receiptRolls } from "./roll";
import { balances, ownerChange, round3, stateChange, type BalanceRow, type Movement, type NewMovement, type StockState } from "./ledger";

type GarmentMaterial = Pick<Material, "id" | "name" | "kind" | "styleCode" | "colourCode">;

/** The SKU a garment size becomes: the contract of `skusOf` (sku-<style>-<colour>-<size>). */
export const skuIdFor = (styleCode: string, colourCode: string, size: string) => `sku-${styleCode}-${colourCode}-${size}`.toLowerCase();

/** The SKUs of one receipt line: its sizes under the material's style and colour. Empty for a line without sizes. */
export function lineSkuIds(line: Receipt["lines"][number], material: GarmentMaterial | undefined): string[] {
  if (!line.sizes || material?.kind !== "garment" || !material.styleCode || !material.colourCode) return [];
  return line.sizes.map((s) => skuIdFor(material.styleCode!, material.colourCode!, s.size));
}

/**
 * The ledger movements a posted receipt writes: one `receipt` movement per SKU, awaiting inspection, at the receipt's place,
 * owned by the buying company. Fabric, trim and packaging lines post one `ready` movement per material (skuId = materialId);
 * a fabric line with rolls posts one awaiting-inspection movement per roll instead (lotId = roll code); damaged quantities never post.
 * Material quantities are in the material's own unit (`withStockQty`). Garment lines without sizes write nothing. Throws when a garment is not linked to a style.
 */
export function receiptMovements(
  receipt: Pick<Receipt, "id" | "lines" | "locationId"> & { number?: string },
  ownerId: string,
  materials: readonly GarmentMaterial[],
  by: string,
  at: string,
  /** When given, a SKU that is not in the style catalogue is refused (no phantom stock). */
  skuExists?: (skuId: string) => boolean,
): NewMovement[] {
  const perSku = new Map<string, number>();
  const post = (skuId: string, qty: number, state: StockState): NewMovement => ({
    at,
    skuId,
    locationId: receipt.locationId,
    state,
    ownerId,
    qty: round3(qty),
    kind: "receipt",
    refType: "receipt",
    refId: receipt.id,
    by,
  });
  const perMaterial = new Map<string, number>();
  const rolls = receiptRolls(receipt);
  const rollMoves: NewMovement[] = [];
  for (const [lineIndex, line] of receipt.lines.entries()) {
    if (line.qty <= 0) continue;
    const material = materials.find((m) => m.id === line.materialId);
    if (material?.kind === "fabric" && rolls.some((r) => r.lineIndex === lineIndex)) {
      for (const r of rolls.filter((x) => x.lineIndex === lineIndex)) rollMoves.push({ ...post(material.id, r.stockQty, "awaiting-inspection"), lotId: r.code });
      continue;
    }
    if (material && material.kind !== "garment") {
      perMaterial.set(material.id, (perMaterial.get(material.id) ?? 0) + stockQtyOf(line));
      continue;
    }
    if (!line.sizes || material?.kind !== "garment") continue;
    if (!material.styleCode || !material.colourCode) throw new Error(`${material.name} is not linked to a style and colour, so its pieces cannot go into stock.`);
    for (const s of line.sizes) {
      const id = skuIdFor(material.styleCode, material.colourCode, s.size);
      if (skuExists && !skuExists(id)) throw new Error(`${material.name} ${s.size} is not in the style catalogue (${id}), so its pieces cannot go into stock.`);
      perSku.set(id, (perSku.get(id) ?? 0) + s.qty);
    }
  }
  return [
    ...[...perSku].map(([skuId, qty]) => post(skuId, qty, "awaiting-inspection")),
    ...rollMoves,
    ...[...perMaterial].map(([materialId, qty]) => post(materialId, qty, "ready")),
  ];
}

/** Stock that came in on one receipt, by SKU, place, state and owner (release and owner-change movements carry the receipt too). */
export const receiptStock = (movements: readonly Movement[], receiptId: string): BalanceRow[] =>
  balances(movements.filter((m) => m.refType === "receipt" && m.refId === receiptId));

export const canRelease = (user: Pick<Actor, "role"> | null | undefined) => can(user, "stock.release");

export type ReleaseTo = Extract<StockState, "ready" | "held" | "rejected">;

/** What a piece may become when inspected: waiting pieces go to ready, held or rejected; held pieces go on to ready or rejected. */
export const RELEASE_TARGETS: Record<"awaiting-inspection" | "held", readonly ReleaseTo[]> = {
  "awaiting-inspection": ["ready", "held", "rejected"],
  held: ["ready", "rejected"],
};

/** What is wrong with goods that are held or rejected: the defect type, and a note if there is one. */
export interface DecisionReason {
  defectTypeId?: string;
  note?: string;
}

/** Why a hold or reject cannot be saved, or undefined. One rule for garments and rolls (R1). */
export function decisionProblem(to: ReleaseTo, defectTypeId: string | undefined): string | undefined {
  if (to !== "ready" && !defectTypeId) return "Choose what is wrong before you hold or reject.";
}

/** The reason as the movements keep it; passing keeps none. */
export const reasonFields = (to: ReleaseTo, why: DecisionReason) =>
  to === "ready" ? {} : { defectTypeId: why.defectTypeId, ...(why.note?.trim() ? { reason: why.note.trim() } : {}) };

/**
 * Every reason for the pieces still in this state, newest first, one entry per defect type.
 * Pieces that left the state are taken from the oldest reason first, as the defect report does (defect-report.ts).
 * `defectTypeId` is missing for rows from before E32: "No reason recorded".
 */
export function reasonsFor(
  movements: readonly Movement[],
  key: { source: ReleaseInput["source"]; skuId: string; lotId?: string; state: StockState },
): { defectTypeId?: string; note?: string; qty: number; at: string; by: string }[] {
  const mine = movements
    .filter((m) => m.kind === "state-change" && m.state === key.state && m.skuId === key.skuId && m.refType === key.source.type && m.refId === key.source.id && (m.lotId ?? undefined) === key.lotId)
    .sort((a, b) => a.at.localeCompare(b.at));
  const holds: { m: Movement; left: number }[] = [];
  for (const m of mine) {
    if (m.qty > 0) holds.push({ m, left: m.qty });
    let gone = -m.qty;
    for (const h of gone > 0 ? holds : []) {
      const take = Math.min(h.left, gone);
      h.left = round3(h.left - take);
      gone = round3(gone - take);
    }
  }
  // Newest first, so each type keeps the note, date and person of its latest decision.
  const perType = new Map<string | undefined, ReturnType<typeof reasonsFor>[number]>();
  for (const { m, left } of holds.reverse()) {
    if (left <= 0) continue;
    const seen = perType.get(m.defectTypeId);
    if (seen) seen.qty = round3(seen.qty + left);
    else perType.set(m.defectTypeId, { ...(m.defectTypeId ? { defectTypeId: m.defectTypeId } : {}), ...(m.reason ? { note: m.reason } : {}), qty: left, at: m.at, by: m.by });
  }
  return [...perType.values()];
}

export interface ReleaseInput extends DecisionReason {
  /** The document the pieces came in on; the decision is written against it. */
  source: { type: "receipt" | "transfer"; id: string };
  skuId: string;
  locationId: string;
  ownerId: string;
  from: "awaiting-inspection" | "held";
  to: ReleaseTo;
  qty: number;
  at: string;
  by: Actor;
}

/** The one function behind every QC decision (Buying receipt and Stock inspection queue, receipts and transfers). Partial quantities are fine. */
export function releaseStock(i: ReleaseInput): [NewMovement, NewMovement] {
  if (!canRelease(i.by)) throw new Error("Only quality control or the founder can release stock.");
  if (!Number.isInteger(i.qty)) throw new Error("Release whole pieces.");
  if (!RELEASE_TARGETS[i.from]?.includes(i.to)) throw new Error(`Stock that is ${i.from.replace("-", " ")} cannot go to ${i.to}.`);
  const problem = decisionProblem(i.to, i.defectTypeId);
  if (problem) throw new Error(problem);
  return stateChange({
    ...reasonFields(i.to, i),
    skuId: i.skuId,
    locationId: i.locationId,
    ownerId: i.ownerId,
    from: i.from,
    to: i.to,
    qty: i.qty,
    at: i.at,
    by: i.by.name,
    refType: i.source.type,
    refId: i.source.id,
  });
}

/**
 * What a receipt line shows when its pieces are in different states: awaiting inspection while any piece still waits,
 * else held while any is held, else passed when any piece is ready (or later reserved), else rejected. Null when the
 * receipt has no stock for these SKUs (the line is not tracked in the ledger).
 */
export function lineQcFromStock(rows: readonly BalanceRow[], skuIds: readonly string[]): QcState | null {
  const mine = rows.filter((r) => skuIds.includes(r.skuId) && r.qty > 0);
  if (mine.length === 0) return null;
  const has = (...states: StockState[]) => mine.some((r) => states.includes(r.state));
  if (has("awaiting-inspection")) return "awaiting-inspection";
  if (has("held")) return "held";
  if (has("ready", "reserved", "rework")) return "passed";
  return has("rejected") ? "rejected" : null;
}

export const CUSTOMS_FROM = "co-sg";
export const CUSTOMS_TO = "co-in";

/**
 * Stock owned by ENZI Singapore at an Indian place becomes ENZI India's when it clears customs. Head office only (stock.adjust).
 * Only ready stock: quality control comes first. With `stock`, the pieces are drawn from the owner's ready stock unbinned first,
 * then bins in code order, one owner-change pair per source (like a transfer dispatch); the ledger refuses a batch that is short.
 */
export function customsOwnerChange(i: {
  skuId: string;
  locationId: string;
  country: string;
  state: StockState;
  qty: number;
  receiptId?: string;
  at: string;
  by: Actor;
  stock?: readonly Movement[];
}): NewMovement[] {
  if (!can(i.by, "stock.adjust")) throw new Error("Only head office can change the owner at customs.");
  if (i.country !== "India") throw new Error("The owner changes at customs only for stock at a place in India.");
  if (i.state !== "ready") throw new Error("Only ready stock can change owner at customs: finish the quality check first.");
  if (!Number.isInteger(i.qty) || i.qty <= 0) throw new Error("Change the owner of whole pieces, at least one.");
  const common = {
    skuId: i.skuId,
    locationId: i.locationId,
    state: i.state,
    fromOwner: CUSTOMS_FROM,
    toOwner: CUSTOMS_TO,
    at: i.at,
    by: i.by.name,
    reason: "Cleared customs",
    refType: i.receiptId ? "receipt" : "customs",
    refId: i.receiptId ?? `customs-${i.skuId}`,
  };
  const sources = balances(i.stock ?? [], { skuId: i.skuId, locationId: i.locationId, state: "ready", ownerId: CUSTOMS_FROM })
    .filter((r) => r.qty > 0)
    .sort((x, y) => Number(!!x.binId) - Number(!!y.binId) || (x.binId ?? "").localeCompare(y.binId ?? ""));
  const out: NewMovement[] = [];
  let left = i.qty;
  for (const r of sources) {
    const take = Math.min(left, r.qty);
    if (take <= 0) break;
    out.push(...ownerChange({ ...common, qty: take, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) }));
    left -= take;
  }
  // Whatever is not covered goes unbinned, so the ledger's guard refuses a quantity above what ENZI Singapore has.
  if (left > 0) out.push(...ownerChange({ ...common, qty: left }));
  return out;
}
