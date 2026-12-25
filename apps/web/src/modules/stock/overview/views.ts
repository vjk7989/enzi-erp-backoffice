import type { Location } from "@enzi/domain";
import { isMaterialSku, onHand, sellable, stockFlag, type BalanceRow, type StockState } from "@enzi/domain/stock/ledger";
import { skusOf, type Sku, type Style } from "@enzi/domain/product/style";
import type { StockLevel } from "@enzi/domain/stock/levels";
import { policy } from "@enzi/domain/policy";

/** Pieces a style-colour-size may fall to before the grid turns amber, for SKUs that have no stock level. */
export const RUNNING_LOW = 15;

export const STATE_LABEL: Record<StockState, string> = {
  ready: "Ready",
  reserved: "Reserved",
  held: "Held",
  "awaiting-inspection": "Awaiting inspection",
  rejected: "Rejected",
  rework: "Rework",
  "on-the-way": "On the way",
};

/** The "not ready to sell yet" states of the lookbook panel. */
export const NOT_READY: readonly StockState[] = ["on-the-way", "awaiting-inspection", "held", "rejected", "rework"];

/** Only warehouses and stores sell; stock at a factory or mill is not counted as ready to sell. */
export const isSellingPlace = (l: Location) => l.kind === "warehouse" || l.kind === "store";

export const sellingIds = (locations: readonly Location[]) => locations.filter(isSellingPlace).map((l) => l.id);

/** Ready pieces of one SKU, at the given places. */
export function readyQty(rows: readonly BalanceRow[], skuId: string, places: readonly string[]): number {
  return places.reduce((sum, locationId) => sum + onHand(rows, { skuId, locationId, state: "ready" }), 0);
}

export interface StyleColourRow {
  key: string;
  style: Style;
  colour: Style["colours"][number];
  skus: Sku[];
}

/** One row per style and colour, in style order. */
export function styleColours(styles: readonly Style[]): StyleColourRow[] {
  return styles.flatMap((style) => {
    const skus = skusOf(style);
    return style.colours.map((colour) => ({
      key: `${style.id}/${colour.code}`,
      style,
      colour,
      skus: skus.filter((s) => s.colour.code === colour.code),
    }));
  });
}

/** The SKU minimum at the places shown (summed when several), or undefined when none of them has a level for it. */
export function levelMin(levels: readonly Pick<StockLevel, "skuId" | "locationId" | "min">[], skuId: string, places: readonly string[]): number | undefined {
  const own = levels.filter((l) => l.skuId === skuId && places.includes(l.locationId));
  return own.length > 0 ? own.reduce((n, l) => n + l.min, 0) : undefined;
}

/** The amber threshold: the level minimum, else RUNNING_LOW. */
export const runningLow = (levels: readonly Pick<StockLevel, "skuId" | "locationId" | "min">[], skuId: string, places: readonly string[]) => levelMin(levels, skuId, places) ?? RUNNING_LOW;

/** With a level: out at 0, low below the minimum (the same rule as the levels screen). Without one: stockFlag against RUNNING_LOW. */
export function lowFlag(qty: number, min: number | undefined): "out" | "low" | "ok" {
  if (min === undefined) return stockFlag(qty, RUNNING_LOW);
  return qty <= 0 ? "out" : qty < min ? "low" : "ok";
}

export function sizeGrid(rows: readonly BalanceRow[], row: StyleColourRow, places: readonly string[], levels: readonly StockLevel[] = []) {
  return row.skus.map((sku) => {
    const qty = readyQty(rows, sku.id, places);
    return { sku, qty, flag: lowFlag(qty, levelMin(levels, sku.id, places)) };
  });
}

/** Where the ready pieces of the given SKUs are, among the places. */
export function placeChips(rows: readonly BalanceRow[], skuIds: readonly string[], places: readonly Location[]) {
  return places.map((place) => ({
    place,
    qty: skuIds.reduce((sum, skuId) => sum + onHand(rows, { skuId, locationId: place.id, state: "ready" }), 0),
  }));
}

/** Pieces not ready to sell yet, per state, over every place. */
export const notReady = (rows: readonly BalanceRow[], skuId: string) =>
  NOT_READY.map((state) => ({ state, qty: onHand(rows, { skuId, state }) }));

export interface WhereFilter {
  locationId?: string;
  state?: StockState;
  styleId?: string;
}

/** SKU x place x state, summed over bins, lots and owners. */
export function whereItIs(allRows: readonly BalanceRow[], skus: readonly Sku[], f: WhereFilter) {
  const rows = allRows.filter((r) => !isMaterialSku(r.skuId));
  const styleOf = new Map(skus.map((s) => [s.id, s.styleId]));
  const sums = new Map<string, { skuId: string; locationId: string; state: StockState; qty: number }>();
  for (const r of rows) {
    if (f.locationId && r.locationId !== f.locationId) continue;
    if (f.state && r.state !== f.state) continue;
    if (f.styleId && styleOf.get(r.skuId) !== f.styleId) continue;
    const key = `${r.skuId}|${r.locationId}|${r.state}`;
    const hit = sums.get(key);
    if (hit) hit.qty += r.qty;
    else sums.set(key, { skuId: r.skuId, locationId: r.locationId, state: r.state, qty: r.qty });
  }
  return [...sums.values()].filter((r) => r.qty !== 0);
}

export const byState = (allRows: readonly BalanceRow[], locationId?: string) => {
  const rows = allRows.filter((r) => !isMaterialSku(r.skuId));
  return Object.fromEntries(
    (Object.keys(STATE_LABEL) as StockState[]).map((state) => [state, onHand(rows, { locationId, state })]),
  ) as Record<StockState, number>;
};

/** What can be sold per SKU per selling place; only places with something ready. */
export function sellableRows(rows: readonly BalanceRow[], skus: readonly Sku[], places: readonly string[]) {
  return skus.flatMap((sku) =>
    places.flatMap((locationId) => {
      const ready = onHand(rows, { skuId: sku.id, locationId, state: "ready" });
      if (ready <= 0) return [];
      return [
        {
          sku,
          locationId,
          ready,
          store: sellable(rows, sku.id, locationId, { channel: "store" }),
          online: sellable(rows, sku.id, locationId, { channel: "online" }),
        },
      ];
    }),
  );
}

/** Pieces x style cost, by place and by owning company, with the total. */
export function accounting(allRows: readonly BalanceRow[], skus: readonly Sku[], styles: readonly Style[]) {
  const rows = allRows.filter((r) => !isMaterialSku(r.skuId));
  const cost = new Map(skus.map((s) => [s.id, styles.find((st) => st.id === s.styleId)?.cost ?? 0]));
  const byLocation = new Map<string, { qty: number; value: number }>();
  const byOwner = new Map<string, { qty: number; value: number }>();
  let qty = 0;
  let value = 0;
  for (const r of rows) {
    const v = r.qty * (cost.get(r.skuId) ?? 0);
    for (const [map, key] of [[byLocation, r.locationId], [byOwner, r.ownerId]] as const) {
      const hit = map.get(key) ?? { qty: 0, value: 0 };
      hit.qty += r.qty;
      hit.value += v;
      map.set(key, hit);
    }
    qty += r.qty;
    value += v;
  }
  return { byLocation, byOwner, total: { qty, value } };
}

export const PLACE_STATES: readonly StockState[] = [
  "ready",
  "reserved",
  "held",
  "awaiting-inspection",
  "rejected",
  "rework",
  "on-the-way",
];

/** The "Why N and not M" card: per place, one count per state, the online buffer and what is sellable. */
export function availability(rows: readonly BalanceRow[], skuId: string, locations: readonly Location[]) {
  const places = locations
    .map((place) => {
      const counts = Object.fromEntries(
        PLACE_STATES.map((s) => [s, onHand(rows, { skuId, locationId: place.id, state: s })]),
      ) as Record<StockState, number>;
      const selling = isSellingPlace(place);
      const online = selling ? sellable(rows, skuId, place.id, { channel: "online" }) : 0;
      const buffer = selling ? Math.min(Math.max(0, counts.ready), policy("selling.onlineBuffer")) : 0;
      return { place, counts, selling, buffer, sellable: online };
    })
    .filter((p) => PLACE_STATES.some((s) => p.counts[s] !== 0));
  return {
    places,
    sellable: places.reduce((n, p) => n + p.sellable, 0),
    onHand: places.reduce((n, p) => n + PLACE_STATES.reduce((m, s) => m + p.counts[s], 0), 0),
  };
}
