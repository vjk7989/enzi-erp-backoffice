export type ScanKind = "sku" | "bin" | "carton" | "shipment" | "unknown";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The one SKU a scan names: by code or id (any case) or by GTIN (exact). None or several give undefined. */
export function findSkuByScan<T extends { id: string; code: string; gtin?: string }>(code: string, skus: readonly T[]): T | undefined {
  const c = code.trim();
  if (!c) return undefined;
  const hits = skus.filter((s) => same(s.code, c) || same(s.id, c) || s.gtin === c);
  return hits.length === 1 ? hits[0] : undefined;
}

/** What a scanned code is. A SKU matches by code, id or GTIN, a bin by code. */
export function classify(code: string, skus: readonly { id: string; code: string; gtin?: string }[], bins: readonly { code: string }[]): ScanKind {
  const c = code.trim();
  if (!c) return "unknown";
  if (/^TR-\d{6}-C\d+$/i.test(c)) return "carton";
  if (/^SHP-\d{6}$/i.test(c)) return "shipment";
  if (findSkuByScan(c, skus)) return "sku";
  if (bins.some((b) => same(b.code, c))) return "bin";
  return "unknown";
}

export interface ScanRow {
  skuId: string;
  skuCode: string;
  qty: number;
  scanned: number;
}

export type ScanResult = { ok: true; rows: ScanRow[] } | { ok: false; error: string; rows: ScanRow[] };

/** Counts one piece against the row the code names. The input rows are never changed. */
export function applyScan(rows: readonly ScanRow[], code: string): ScanResult {
  const c = code.trim();
  const hits = rows.map((r, j) => (same(r.skuCode, c) || same(r.skuId, c) ? j : -1)).filter((j) => j >= 0);
  if (hits.length === 0) return { ok: false, error: "Wrong item", rows: [...rows] };
  const i = hits.find((j) => rows[j]!.scanned < rows[j]!.qty);
  if (i === undefined) return { ok: false, error: "Already complete", rows: [...rows] };
  return { ok: true, rows: rows.map((r, j) => (j === i ? { ...r, scanned: r.scanned + 1 } : r)) };
}
