import { z } from "zod";
import { localToday } from "../dates";
import type { Material, Supplier } from "../masters";
import { parseSkuId, STYLE_SIZES } from "../product/style";
import type { MaterialNeed } from "../production/material-need";
import { orderStatus, waitingQty, WEB_LOCATION_ID, type Order } from "../sales/order";
import { isMaterialSku, onHand, type Movement, type StockState } from "../stock/ledger";
import { agreedRate, buyingMoq, type PriceListEntry } from "./price-list";
import { convertExact, lineRemaining, type PoLine, type PurchaseOrder } from "./purchase-order";
import { recordFields } from "./requisition";

export const BUY_SOURCES = ["reorder-level", "order-shortage", "bom-shortage"] as const;
export type BuySource = (typeof BUY_SOURCES)[number];

/** The least and most of one material a place should hold. */
export const ReorderLevelSchema = z
  .object({
    ...recordFields,
    materialId: z.string().min(1),
    locationId: z.string().min(1),
    min: z.number().min(0, "The minimum cannot be below zero"),
    max: z.number(),
  })
  .refine((l) => l.max >= l.min, { path: ["max"], message: "The maximum cannot be below the minimum" });
export type ReorderLevel = z.infer<typeof ReorderLevelSchema>;

/** Sentences for what is wrong with a level; empty when fine. `others` are the levels it must not repeat. */
export function reorderLevelProblems(
  l: Pick<ReorderLevel, "id" | "materialId" | "locationId" | "min" | "max">,
  others: readonly Pick<ReorderLevel, "id" | "materialId" | "locationId">[],
): string[] {
  const out: string[] = [];
  if (!Number.isFinite(l.min) || !Number.isFinite(l.max)) out.push("Enter numbers for the minimum and maximum.");
  else if (l.min < 0) out.push("The minimum cannot be below zero.");
  else if (l.max < l.min) out.push("The maximum cannot be below the minimum.");
  if (others.some((o) => o.id !== l.id && o.materialId === l.materialId && o.locationId === l.locationId)) out.push("This place already has a reorder level for this material.");
  return out;
}

export interface SuggestedBuy {
  /** "<locationId>|<materialId>" */
  id: string;
  source: BuySource;
  materialId: string;
  locationId: string;
  uom: Material["uom"];
  inputs: { ready: number; inspection: number; onTheWay: number; onOrder: number; waiting: number; production?: number; position: number; min?: number; max?: number; used28d: number };
  qty: number;
  /** The chosen supplier's smallest order today, when the price list has one. */
  moq?: number;
  supplierId?: string;
  supplierFrom: "preferred" | "last-po" | "none";
  rate: number;
  rateFrom: "price-list" | "last-po" | "none";
  why: string;
}

type Placed = Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty" | "kind" | "at"> & Partial<Pick<Movement, "id" | "refId">>;
type SuggestOrder = Pick<Order, "number" | "lines">;
type SuggestPo = Pick<PurchaseOrder, "status" | "supplierId" | "deliverToId" | "orderDate" | "createdAt" | "lines">;

export interface SuggestBuysInput {
  levels: readonly Pick<ReorderLevel, "materialId" | "locationId" | "min" | "max">[];
  materials: readonly Material[];
  suppliers: readonly Pick<Supplier, "id">[];
  ledger: readonly Placed[];
  pos: readonly SuggestPo[];
  orders: readonly SuggestOrder[];
  priceLists: readonly PriceListEntry[];
  /** Material still to be handed to factories for open production orders. */
  needs?: readonly MaterialNeed[];
  /** YYYY-MM-DD */
  today: string;
  /** The company that owns the stock at a place. */
  ownerOf: (locationId: string) => string;
}

const NOT_ON_ORDER = ["cancelled", "received", "closed"];
const DAY = 86_400_000;
const dayNo = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
/** Never -0. */
const clean = (n: number) => (n === 0 ? 0 : Math.round(n * 1000) / 1000 || 0);
const fmt = (n: number) => n.toLocaleString("en-IN");
const sameGarment = (m: Material, skuId: string) => {
  const p = isMaterialSku(skuId) ? null : parseSkuId(skuId);
  return !!p && p.styleCode === m.styleCode && p.colourCode === m.colourCode;
};

/** An order line's rate as a rate per material unit (2 decimals); the same unit, or no way across, leaves it as it is. */
export function ratePerMaterialUnit(m: Pick<Material, "uom" | "mPerKg" | "mPerRoll">, line: Pick<PoLine, "rate" | "uom">): number {
  const per = line.uom === m.uom ? undefined : convertExact(m, 1, m.uom, line.uom);
  return per === undefined ? line.rate : Math.round(line.rate * per * 100) / 100;
}

/**
 * One line per material and place to buy: below the reorder level (up to the maximum), or short for waiting web orders.
 * Position = ready + awaiting inspection + on the way + on order - waiting. Quantities round up to a whole unit,
 * then rise to the chosen supplier's smallest order; the rate is read for the raised quantity.
 */
export function suggestBuys(i: SuggestBuysInput): SuggestedBuy[] {
  const byId = new Map(i.materials.map((m) => [m.id, m]));
  const garment = (m: Material) => m.kind === "garment" && !!m.styleCode && !!m.colourCode;
  const keys = new Map<string, { m: Material; locationId: string; level?: SuggestBuysInput["levels"][number] }>();
  const add = (m: Material, locationId: string, level?: SuggestBuysInput["levels"][number]) => {
    if (m.kind === "service") return; // a service is never bought as stock
    const key = `${locationId}|${m.id}`;
    if (!keys.has(key)) keys.set(key, { m, locationId, level });
  };
  for (const l of i.levels) {
    const m = byId.get(l.materialId);
    if (m && (m.kind !== "garment" || garment(m))) add(m, l.locationId, l);
  }
  for (const m of i.materials) if (garment(m)) add(m, WEB_LOCATION_ID);
  const needAt = new Map((i.needs ?? []).filter((x) => x.qty > 0).map((x) => [`${x.locationId}|${x.materialId}`, x]));
  for (const x of needAt.values()) {
    const m = byId.get(x.materialId);
    if (m && m.kind !== "garment") add(m, x.locationId);
  }

  const today = dayNo(i.today);
  const inWindow = (x: Placed) => {
    const d = dayNo(localToday(new Date(x.at)));
    return d > today - 28 && d <= today;
  };
  const consumed = new Set(i.ledger.filter((x) => x.kind === "consumption" && x.id !== undefined && inWindow(x)).map((x) => x.id));
  const out: SuggestedBuy[] = [];
  for (const { m, locationId, level } of keys.values()) {
    const isGarment = m.kind === "garment";
    const owner = i.ownerOf(locationId);
    const stock = (state: StockState) =>
      isGarment
        ? clean(i.ledger.filter((x) => x.locationId === locationId && x.state === state && x.ownerId === owner && sameGarment(m, x.skuId)).reduce((n, x) => n + x.qty, 0))
        : onHand(i.ledger, { skuId: m.id, locationId, state, ownerId: owner });
    const ready = clean(stock("ready"));
    const inspection = clean(stock("awaiting-inspection"));
    const onTheWay = clean(stock("on-the-way"));
    const onOrder = clean(
      i.pos
        .filter((p) => !NOT_ON_ORDER.includes(p.status) && p.deliverToId === locationId)
        .flatMap((p) => p.lines)
        .filter((l) => l.materialId === m.id)
        .reduce((n, l) => n + (convertExact(m, lineRemaining(l), l.uom, m.uom) ?? lineRemaining(l)), 0),
    );

    let waiting = 0;
    const waitOrders: string[] = [];
    const waitSizes = new Map<string, number>();
    if (isGarment && locationId === WEB_LOCATION_ID) {
      for (const o of i.orders) {
        if (orderStatus(o) === "cancelled") continue;
        let here = 0;
        for (const l of o.lines) {
          const w = waitingQty(l);
          if (w <= 0 || !sameGarment(m, l.skuId)) continue;
          here += w;
          const size = parseSkuId(l.skuId)!.size;
          waitSizes.set(size, (waitSizes.get(size) ?? 0) + w);
        }
        if (here > 0) waitOrders.push(o.number);
        waiting += here;
      }
    }

    const prod = needAt.get(`${locationId}|${m.id}`);
    const production = clean(prod?.qty ?? 0);
    if (!level && waiting === 0 && production === 0) continue;
    const position = clean(ready + inspection + onTheWay + onOrder - waiting - production);
    const supply = ready + inspection + onTheWay + onOrder;
    const shortForOrders = waiting > 0 && waiting > supply;
    const shortForProduction = production > 0 && waiting + production > supply;
    let source: BuySource;
    let need: number;
    if (level) {
      if (!(position < level.min)) continue;
      source = shortForOrders ? "order-shortage" : shortForProduction ? "bom-shortage" : "reorder-level";
      need = level.max - position;
    } else {
      if (!(position < 0)) continue;
      source = shortForOrders ? "order-shortage" : "bom-shortage";
      need = -position;
    }
    const needed = Math.ceil(clean(need));
    if (needed <= 0) continue;

    const used28d = clean(
      -i.ledger
        .filter((x) => {
          if (x.locationId !== locationId) return false;
          if (!inWindow(x)) return false;
          return isGarment ? (x.kind === "sale" || x.kind === "sale-return") && sameGarment(m, x.skuId) : x.skuId === m.id && (x.kind === "consumption" || (x.kind === "reversal" && x.refId !== undefined && consumed.has(x.refId)));
        })
        .reduce((n, x) => n + x.qty, 0),
    );

    const unit = m.uom;
    const live = i.pos.filter((p) => p.status !== "cancelled" && p.lines.some((l) => l.materialId === m.id));
    const latest = (ps: readonly SuggestPo[]) => [...ps].sort((a, b) => b.orderDate.localeCompare(a.orderDate) || b.createdAt.localeCompare(a.createdAt))[0];
    const known = (id: string | undefined) => (id !== undefined && i.suppliers.some((s) => s.id === id) ? id : undefined);
    const preferred = known(m.preferredSupplierId);
    const lastSupplier = known(latest(live)?.supplierId);
    const supplierId = preferred ?? lastSupplier;
    const supplierFrom: SuggestedBuy["supplierFrom"] = preferred ? "preferred" : lastSupplier ? "last-po" : "none";
    const moq = supplierId ? buyingMoq(i.priceLists, supplierId, m.id, m.uom, i.today) : undefined;
    const qty = Math.max(needed, moq ?? 0);
    let rate = 0;
    let rateFrom: SuggestedBuy["rateFrom"] = "none";
    if (supplierId) {
      const agreed = agreedRate(i.priceLists, supplierId, m.id, i.today, qty);
      const lastPo = latest(live.filter((p) => p.supplierId === supplierId));
      const lastLine = lastPo?.lines.find((l) => l.materialId === m.id);
      if (agreed) [rate, rateFrom] = [agreed.rate, "price-list"];
      else if (lastLine) [rate, rateFrom] = [ratePerMaterialUnit(m, lastLine), "last-po"];
    }

    const onOrderText = `${fmt(onOrder)} on order`;
    let why: string;
    if (source === "bom-shortage") {
      const nums = prod!.orders;
      why = `Production ${nums.join(", ")} ${nums.length === 1 ? "needs" : "need"} ${fmt(production)} ${unit} not yet issued; ${fmt(ready)} ready; ${onOrderText}.`;
    } else if (source === "order-shortage") {
      const sizes = STYLE_SIZES.filter((s) => waitSizes.has(s)).map((s) => `${s} ${fmt(waitSizes.get(s)!)}`);
      why = `Orders ${[...waitOrders].sort().join(", ")} wait for ${fmt(waiting)} ${waiting === 1 ? "piece" : "pieces"} (${sizes.join(", ")}); ${fmt(ready)} ready; ${onOrderText}.`;
    } else {
      const parts = [`${fmt(ready)} ready`];
      if (inspection > 0) parts.push(`${fmt(inspection)} awaiting inspection`);
      if (onTheWay > 0) parts.push(`${fmt(onTheWay)} on the way`);
      parts.push(onOrderText);
      if (waiting > 0) parts.push(`${fmt(waiting)} waiting in orders`);
      if (production > 0) parts.push(`${fmt(production)} for production`);
      why = `Below reorder level: ${parts.join(", ")}, position ${fmt(position)} ${unit}; minimum ${fmt(level!.min)}, maximum ${fmt(level!.max)}. Used ${fmt(used28d)} ${unit} in 28 days.`;
    }

    if (qty > needed) why += ` Raised from ${fmt(needed)} to the supplier's smallest order of ${fmt(qty)} ${unit}.`;

    out.push({
      id: `${locationId}|${m.id}`,
      source,
      materialId: m.id,
      locationId,
      uom: unit,
      inputs: { ready, inspection, onTheWay, onOrder, waiting, ...(production > 0 ? { production } : {}), position, ...(level ? { min: level.min, max: level.max } : {}), used28d },
      qty,
      ...(moq !== undefined ? { moq } : {}),
      ...(supplierId ? { supplierId } : {}),
      supplierFrom,
      rate,
      rateFrom,
      why,
    });
  }
  return out;
}
