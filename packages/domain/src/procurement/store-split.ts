import type { Material } from "../masters";
import { STYLE_SIZES, parseSkuId } from "../product/style";
import { onHand, type Movement } from "../stock/ledger";
import type { StockLevel } from "../stock/levels";
import { skuIdFor } from "../stock/receipt-stock";
import { availableToSend, type Transfer } from "../stock/transfer";
import type { Receipt } from "./receipt";

type GarmentMaterial = Pick<Material, "id" | "kind" | "styleCode" | "colourCode">;
type Placed = Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">;

/** What a store sold of one SKU: pieces and the days it had stock (a `Velocity` fits). */
export type SplitSold = { locationId: string; skuId: string; units: number; inStockDays: number };

/** Pieces a week, for display: 0 when nothing sold. */
export const perWeek = (s: Pick<SplitSold, "units" | "inStockDays">): number => (s.units > 0 && s.inStockDays > 0 ? Math.round((s.units * 70) / s.inStockDays) / 10 : 0);

const rateOf = (s: Pick<SplitSold, "units" | "inStockDays"> | undefined) => (s && s.units > 0 && s.inStockDays > 0 ? s.units / s.inStockDays : 0);

export type SplitSize = { skuId: string; size: string; received: number; ready: number; inspection: number; held: number; toStores: number };
export type SplitLine = {
  /** `<locationId>|<skuId>` */
  id: string;
  skuId: string;
  size: string;
  locationId: string;
  ready: number;
  onTheWay: number;
  asked: number;
  max: number;
  need: number;
  units: number;
  inStockDays: number;
  perWeek: number;
  qty: number;
  reason: string;
};

const num = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 1 });
const sizeOf = (skuId: string) => parseSkuId(skuId)?.size ?? "";
const sizeNo = (skuId: string) => STYLE_SIZES.indexOf(sizeOf(skuId) as (typeof STYLE_SIZES)[number]);

/** The SKUs of one receipt line (empty for a non-garment line or a line without sizes). */
function skusOfLine(line: Receipt["lines"][number], materials: readonly GarmentMaterial[]): string[] {
  const m = materials.find((x) => x.id === line.materialId);
  if (!line.sizes || m?.kind !== "garment" || !m.styleCode || !m.colourCode) return [];
  return line.sizes.map((x) => skuIdFor(m.styleCode!, m.colourCode!, x.size));
}

/** Receipts that can be split: posted, at the warehouse, with a garment line that has sizes. */
export function splittable(receipt: Pick<Receipt, "status" | "locationId" | "lines">, materials: readonly GarmentMaterial[], warehouseId: string): boolean {
  return (
    receipt.status === "posted" &&
    receipt.locationId === warehouseId &&
    receipt.lines.some((l) => skusOfLine(l, materials).length > 0)
  );
}

/**
 * Where the pieces of a warehouse receipt should go. Per SKU: pieces to split = min(received, free at the warehouse), where free is
 * the ready stock of `ownerId` minus what requested transfers already take. Each store with a level is filled up to its maximum,
 * fastest seller first (rate = units per in-stock day), then the larger need, then the lower place code.
 */
export function storeSplit(i: {
  receipt: Pick<Receipt, "number" | "lines" | "locationId">;
  materials: readonly GarmentMaterial[];
  levels: readonly Pick<StockLevel, "skuId" | "locationId" | "max">[];
  ledger: readonly Placed[];
  transfers: readonly Pick<Transfer, "status" | "fromLocationId" | "toLocationId" | "lines">[];
  sold: readonly SplitSold[];
  ownerId: string;
}): { received: number; toStores: number; stores: number; sizes: SplitSize[]; lines: SplitLine[] } {
  const wh = i.receipt.locationId;
  const received = new Map<string, number>();
  for (const l of i.receipt.lines) {
    const ids = skusOfLine(l, i.materials);
    if (ids.length === 0) continue;
    (l.sizes ?? []).forEach((s, k) => {
      if (ids[k] !== undefined) received.set(ids[k], (received.get(ids[k]) ?? 0) + s.qty);
    });
  }
  const takenFrom = (skuId: string, statuses: readonly string[], to?: string) =>
    i.transfers
      .filter((t) => statuses.includes(t.status) && t.fromLocationId === wh && (to === undefined || t.toLocationId === to))
      .reduce((n, t) => n + t.lines.filter((l) => l.skuId === skuId).reduce((m, l) => m + l.qty, 0), 0);

  const sizes: SplitSize[] = [];
  const lines: SplitLine[] = [];
  for (const [skuId, got] of [...received].sort((a, b) => sizeNo(a[0]) - sizeNo(b[0]))) {
    const free = Math.max(0, availableToSend(i.ledger, skuId, wh, i.ownerId) - takenFrom(skuId, ["requested"]));
    const toSplit = Math.min(got, free);
    const rows = i.levels
      .filter((l) => l.skuId === skuId && l.locationId !== wh)
      .map((l) => {
        const ready = onHand(i.ledger, { skuId, locationId: l.locationId, state: "ready" });
        const onTheWay = onHand(i.ledger, { skuId, locationId: l.locationId, state: "on-the-way" });
        const asked = takenFrom(skuId, ["requested", "picked"], l.locationId);
        const sold = i.sold.find((s) => s.skuId === skuId && s.locationId === l.locationId);
        return { l, ready, onTheWay, asked, need: l.max - ready - Math.max(0, onTheWay) - asked, sold };
      })
      .filter((r) => r.need > 0)
      .sort((a, b) => rateOf(b.sold) - rateOf(a.sold) || b.need - a.need || a.l.locationId.localeCompare(b.l.locationId));
    let left = toSplit;
    let sum = 0;
    for (const r of rows) {
      const qty = Math.min(r.need, left);
      left -= qty;
      sum += qty;
      const sale = r.sold ?? { units: 0, inStockDays: 0 };
      const rate = rateOf(r.sold);
      let reason = `Needs ${r.need} to reach ${r.l.max}: ${r.ready} ready${r.onTheWay > 0 ? `, ${r.onTheWay} on the way` : ""}${r.asked > 0 ? `, ${r.asked} already asked for` : ""}.`;
      reason += rate > 0 ? ` Sells ${num(perWeek(sale))} a week (${sale.units} in ${sale.inStockDays} days in stock).` : " No sales in 28 days.";
      if (toSplit === 0) reason += " Gets none: nothing of this size is ready to send.";
      else if (qty === 0) reason += ` Gets none: faster stores took the ${toSplit} pieces.`;
      else if (qty < r.need) reason += ` Gets ${qty}: faster stores came first.`;
      lines.push({
        id: `${r.l.locationId}|${skuId}`,
        skuId,
        size: sizeOf(skuId),
        locationId: r.l.locationId,
        ready: r.ready,
        onTheWay: r.onTheWay,
        asked: r.asked,
        max: r.l.max,
        need: r.need,
        units: sale.units,
        inStockDays: sale.inStockDays,
        perWeek: perWeek(sale),
        qty,
        reason,
      });
    }
    const at = (state: Movement["state"]) => onHand(i.ledger, { skuId, locationId: wh, state, ownerId: i.ownerId });
    sizes.push({ skuId, size: sizeOf(skuId), received: got, ready: free, inspection: at("awaiting-inspection"), held: at("held"), toStores: sum });
  }
  const toStores = lines.reduce((n, l) => n + l.qty, 0);
  return {
    received: sizes.reduce((n, s) => n + s.received, 0),
    toStores,
    stores: new Set(lines.filter((l) => l.qty > 0).map((l) => l.locationId)).size,
    sizes,
    lines,
  };
}
