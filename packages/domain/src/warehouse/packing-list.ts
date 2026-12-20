/** The supplier's packing list pasted on an arrival, and the carton scan that turns it into a receipt (E13.7, ADR-182). Materials only. */
import { lineRemaining, round2, type PurchaseOrder } from "../procurement/purchase-order";
import type { Arrival } from "./arrival";

export type PackedCarton = NonNullable<Arrival["packingList"]>[number];
type Fail = { ok: false; error: string };

type MaterialRef = { id: string; code?: string; kind: string };

/** "carton, item code, quantity" per line; blank lines are skipped. The first problem comes back as one sentence. */
export function parsePackingList(
  text: string,
  arrival: Pick<Arrival, "number" | "cartons">,
  po: Pick<PurchaseOrder, "number" | "lines">,
  materials: readonly MaterialRef[],
): { ok: true; list: PackedCarton[] } | Fail {
  const rows = text.split(/\r?\n/).map((raw, i) => ({ n: i + 1, raw: raw.trim() })).filter((r) => r.raw !== "");
  if (rows.length === 0) return { ok: false, error: "Paste at least one carton: carton, item code, quantity." };
  const list: PackedCarton[] = [];
  const codeOf = new Map<string, string>();
  for (const { n, raw } of rows) {
    const parts = raw.split(",").map((p) => p.trim());
    const qty = Number(parts[2]);
    if (parts.length !== 3 || parts.some((p) => p === "") || !Number.isFinite(qty)) return { ok: false, error: `Line ${n}: write it as carton, item code, quantity.` };
    const [carton, code] = parts as [string, string, string];
    const material = materials.find((m) => m.code?.toLowerCase() === code.toLowerCase());
    const line = material ? po.lines.find((l) => l.materialId === material.id) : undefined;
    if (!material || !line) return { ok: false, error: `Line ${n}: ${code} is not on ${po.number}.` };
    if (material.kind === "garment") return { ok: false, error: `Line ${n}: ${code} is a garment; count garments by size on the handheld.` };
    if (!(qty > 0)) return { ok: false, error: `Line ${n}: the quantity must be above zero.` };
    if (list.some((c) => c.carton.toLowerCase() === carton.toLowerCase())) return { ok: false, error: `Line ${n}: carton ${carton} is listed twice.` };
    list.push({ carton, poLineId: line.id, qty });
    codeOf.set(line.id, material.code ?? code);
  }
  if (list.length !== arrival.cartons) return { ok: false, error: `The packing list has ${list.length} cartons; ${arrival.number} says ${arrival.cartons}.` };
  for (const [lineId, code] of codeOf) {
    const line = po.lines.find((l) => l.id === lineId)!;
    const total = round2(list.filter((c) => c.poLineId === lineId).reduce((s, c) => s + c.qty, 0));
    const left = lineRemaining(line);
    if (total > left) return { ok: false, error: `${code}: the packing list has ${total} ${line.uom}, but only ${left} are still to come on ${po.number}.` };
  }
  return { ok: true, list };
}

/** A scanned code (trimmed, case-insensitive) is a carton of the list that is not scanned yet; the carton as listed comes back. */
export function scanCarton(list: readonly PackedCarton[], scanned: readonly string[], code: string, arrivalNumber: string): { ok: true; carton: string } | Fail {
  const wanted = code.trim().toLowerCase();
  const found = list.find((c) => c.carton.toLowerCase() === wanted);
  if (!found) return { ok: false, error: `Carton ${code.trim()} is not on the packing list of ${arrivalNumber}.` };
  if (scanned.some((s) => s.toLowerCase() === wanted)) return { ok: false, error: `Carton ${found.carton} is already scanned.` };
  return { ok: true, carton: found.carton };
}

/** What was counted per order line: the quantity of the scanned cartons, all good. */
export function countedFrom(list: readonly PackedCarton[], scanned: readonly string[]): { poLineId: string; good: number; damaged: number }[] {
  const have = new Set(scanned.map((s) => s.toLowerCase()));
  const out = new Map<string, number>();
  for (const c of list) if (have.has(c.carton.toLowerCase())) out.set(c.poLineId, round2((out.get(c.poLineId) ?? 0) + c.qty));
  return [...out].map(([poLineId, good]) => ({ poLineId, good, damaged: 0 }));
}
