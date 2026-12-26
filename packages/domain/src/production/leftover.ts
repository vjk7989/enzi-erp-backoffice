import { can } from "../access";
import type { Location, Supplier } from "../masters";
import type { PurchaseOrder } from "../procurement/purchase-order";
import type { Ctx, Result } from "../procurement/requisition";
import { balances, isMaterialSku, round3, transferIn, transferOut, type Movement, type NewMovement } from "../stock/ledger";
import type { ProductionOrder } from "./order";

export type LeftoverRow = {
  factoryId: string;
  locationId: string;
  materialId: string;
  lotId?: string;
  ownerId: string;
  onHand: number;
  held: number;
  free: number;
  /** For the sentences: the material's unit on a work order, and the numbers of the open orders that hold it. */
  uom?: string;
  heldFor: string[];
  /** The place of our own that still has stock of this roll; the leftover can only go back there, so a roll is never in two of our places. */
  restAt?: string;
};

const DONE_PO: readonly PurchaseOrder["status"][] = ["received", "closed", "cancelled"];
/** Stock of a roll in these states is still there; on the way is not. */
const STILL_THERE: readonly Movement["state"][] = ["awaiting-inspection", "ready", "held", "rejected"];
/** Our own places that can take material back. */
const PLACE_KINDS: readonly Location["kind"][] = ["warehouse", "store", "office"];
const keyOf = (...parts: (string | undefined)[]) => parts.map((p) => p ?? "").join("|");

/**
 * Ready material at each factory. `held` is what its open orders were issued, at most what is there; `free` is the rest (R11).
 * Open: its production order is not closed, or it has none and the work order is not received, closed or cancelled.
 */
export function leftovers(i: {
  movements: readonly Movement[];
  suppliers: readonly Pick<Supplier, "id" | "kind" | "locationId">[];
  pos: readonly Pick<PurchaseOrder, "id" | "number" | "supplierId" | "companyId" | "status" | "issues" | "components">[];
  productionOrders: readonly Pick<ProductionOrder, "poId" | "status">[];
}): LeftoverRow[] {
  const factoryAt = new Map(i.suppliers.flatMap((s) => (s.kind === "factory" && s.locationId ? [[s.locationId, s.id] as const] : [])));
  const rows = new Map<string, LeftoverRow>();
  const stock = balances(i.movements);
  const supplierPlaces = new Set(i.suppliers.map((s) => s.locationId));
  for (const b of stock.filter((x) => x.state === "ready")) {
    const factoryId = factoryAt.get(b.locationId);
    if (!factoryId || !isMaterialSku(b.skuId)) continue;
    const key = keyOf(b.locationId, b.skuId, b.ownerId, b.lotId);
    const uom = i.pos.flatMap((p) => p.components ?? []).find((c) => c.materialId === b.skuId)?.uom;
    const row = rows.get(key) ?? { factoryId, locationId: b.locationId, materialId: b.skuId, ...(b.lotId ? { lotId: b.lotId } : {}), ownerId: b.ownerId, onHand: 0, held: 0, free: 0, ...(uom ? { uom } : {}), heldFor: [] };
    row.onHand = round3(row.onHand + b.qty);
    rows.set(key, row);
  }
  const list = [...rows.values()].filter((r) => r.onHand > 0);

  // what the open orders were issued, by factory place, material, owner and roll
  const issued = new Map<string, { material: string; qty: number; numbers: Set<string> }>();
  for (const po of i.pos) {
    const locationId = i.suppliers.find((s) => s.id === po.supplierId)?.locationId;
    const orders = i.productionOrders.filter((o) => o.poId === po.id);
    const open = orders.length ? orders.some((o) => o.status !== "closed") : !DONE_PO.includes(po.status);
    if (!open) continue;
    for (const l of (po.issues ?? []).flatMap((iss) => iss.lines)) {
      const material = keyOf(locationId, l.materialId, po.companyId);
      const key = keyOf(material, l.lotId);
      const d = issued.get(key) ?? { material, qty: 0, numbers: new Set<string>() };
      d.qty = round3(d.qty + l.qty);
      d.numbers.add(po.number);
      issued.set(key, d);
    }
  }
  const hold = (row: LeftoverRow, d: { qty: number; numbers: Set<string> }) => {
    const take = round3(Math.min(d.qty, row.onHand - row.held));
    if (take <= 0) return;
    row.held = round3(row.held + take);
    d.qty = round3(d.qty - take);
    row.heldFor = [...new Set([...row.heldFor, ...d.numbers])].sort();
  };
  // the same roll first; what that roll no longer covers is held on the factory's other stock of the material
  for (const row of list) {
    const d = issued.get(keyOf(row.locationId, row.materialId, row.ownerId, row.lotId));
    if (d) hold(row, d);
  }
  for (const d of issued.values()) for (const row of list) if (keyOf(row.locationId, row.materialId, row.ownerId) === d.material) hold(row, d);
  for (const row of list) {
    row.free = round3(row.onHand - row.held);
    if (!row.lotId) continue;
    const rest = stock.find((b) => b.skuId === row.materialId && b.ownerId === row.ownerId && b.lotId === row.lotId && b.qty > 0 && STILL_THERE.includes(b.state) && !supplierPlaces.has(b.locationId));
    if (rest) row.restAt = rest.locationId;
  }
  return list.sort((a, b) => keyOf(a.factoryId, a.materialId, a.lotId).localeCompare(keyOf(b.factoryId, b.materialId, b.lotId)));
}

/** The places this row can go back to: our own, active, in the factory's country (R13), and only where the rest of its roll is. */
export function returnPlaces<L extends Pick<Location, "id" | "kind" | "country" | "status">>(row: Pick<LeftoverRow, "locationId" | "restAt">, places: readonly L[]): L[] {
  const country = places.find((p) => p.id === row.locationId)?.country;
  return places.filter((p) => (!row.restAt || p.id === row.restAt) && PLACE_KINDS.includes(p.kind) && (p.status ?? "active") === "active" && country !== undefined && p.country === country);
}

/** Transfer out at the factory and in, ready, at our place; refType "leftover-return" (R12, R13). */
export function bringBack(
  row: LeftoverRow,
  i: { qty: number; toLocationId: string; note?: string },
  ctx: Ctx,
  places: readonly Pick<Location, "id" | "kind" | "country" | "status">[],
): Result<NewMovement[]> {
  if (!can(ctx.user, "production.manage")) return { ok: false, error: "Only sourcing or the founder can bring material back." };
  const qty = Number.isFinite(i.qty) ? round3(i.qty) : 0;
  if (!(qty > 0)) return { ok: false, error: "Enter a quantity above zero." };
  if (qty > row.free) {
    const free = `${row.free.toLocaleString("en-IN")}${row.uom ? ` ${row.uom}` : ""}`;
    return { ok: false, error: row.held > 0 ? `Only ${free} is free; the rest is for ${row.heldFor.join(", ")}.` : `Only ${free} is there.` };
  }
  if (!returnPlaces(row, places).some((p) => p.id === i.toLocationId)) {
    const elsewhere = row.restAt && i.toLocationId && i.toLocationId !== row.restAt;
    return { ok: false, error: elsewhere ? "The rest of this roll is at another place; bring it back there." : "Choose our own warehouse, store or office in the factory's country." };
  }
  const note = i.note?.trim();
  const common = { skuId: row.materialId, ...(row.lotId ? { lotId: row.lotId } : {}), ownerId: row.ownerId, qty, at: ctx.at, by: ctx.user.name, refType: "leftover-return", refId: row.factoryId, ...(note ? { reason: note } : {}) };
  return {
    ok: true,
    patch: [transferOut({ ...common, locationId: row.locationId }), { ...transferIn({ ...common, locationId: i.toLocationId }), state: "ready" }],
  };
}
