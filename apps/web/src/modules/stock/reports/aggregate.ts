import { localToday } from "@enzi/domain/dates";
import { skusOf, type Sku, type Style } from "@enzi/domain/product/style";
import { balances, onHand, type Movement, type MovementKind, type StockState } from "@enzi/domain/stock/ledger";
import type { StockLevel } from "@enzi/domain/stock/levels";
import { totalMissing, type Transfer } from "@enzi/domain/stock/transfer";

/** The local calendar day of a timestamp. */
export const dateOf = (iso: string) => localToday(new Date(iso));
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Movements dated on or before `asOf` (a YYYY-MM-DD date, the whole day counts). */
export const upTo = (movements: readonly Movement[], asOf: string) => movements.filter((m) => dateOf(m.at) <= asOf);

export const skusOfStyles = (styles: readonly Style[]): Sku[] => styles.flatMap(skusOf);

/**
 * Active SKUs at a store with nothing ready now, where the store has a stock level for it with a minimum above zero
 * or held it before (it has ledger history for the SKU there).
 */
export function stockOuts(
  movements: readonly Movement[],
  storeIds: readonly string[],
  activeSkuIds: readonly string[],
  levels: readonly Pick<StockLevel, "skuId" | "locationId" | "min">[] = [],
): { storeId: string; skuId: string }[] {
  const held = new Set(movements.map((m) => `${m.locationId}|${m.skuId}`));
  for (const l of levels) if (l.min > 0) held.add(`${l.locationId}|${l.skuId}`);
  return storeIds.flatMap((storeId) =>
    activeSkuIds
      .filter((skuId) => held.has(`${storeId}|${skuId}`) && onHand(movements, { skuId, locationId: storeId, state: "ready" }) <= 0)
      .map((skuId) => ({ storeId, skuId })),
  );
}

/** SKU x place x state as of a date; owners and bins are folded together. */
export function onHandRows(movements: readonly Movement[], asOf: string) {
  const sums = new Map<string, { skuId: string; locationId: string; state: StockState; qty: number }>();
  for (const r of balances(upTo(movements, asOf))) {
    const key = `${r.skuId}|${r.locationId}|${r.state}`;
    const hit = sums.get(key);
    if (hit) hit.qty = r3(hit.qty + r.qty);
    else sums.set(key, { skuId: r.skuId, locationId: r.locationId, state: r.state, qty: r.qty });
  }
  return [...sums.values()].filter((r) => r.qty !== 0);
}

export interface RegisterFilter {
  from: string;
  to: string;
  kind: MovementKind | "";
  locationId: string;
  skuId: string;
}

/** Movements in the range (both ends included), newest first. */
export function movementRegister(movements: readonly Movement[], f: RegisterFilter): Movement[] {
  return movements
    .filter(
      (m) =>
        (f.from === "" || dateOf(m.at) >= f.from) &&
        (f.to === "" || dateOf(m.at) <= f.to) &&
        (f.kind === "" || m.kind === f.kind) &&
        (f.locationId === "" || m.locationId === f.locationId) &&
        (f.skuId === "" || m.skuId === f.skuId),
    )
    .sort((a, b) => b.at.localeCompare(a.at) || b.createdAt.localeCompare(a.createdAt));
}

/** Pieces x style cost by place and owning company, as of a date. */
export function valuationRows(movements: readonly Movement[], styles: readonly Style[], asOf: string) {
  const skuCost = new Map(skusOfStyles(styles).map((k) => [k.id, styles.find((s) => s.id === k.styleId)?.cost ?? 0]));
  const sums = new Map<string, { locationId: string; ownerId: string; qty: number; value: number }>();
  for (const r of balances(upTo(movements, asOf))) {
    const key = `${r.locationId}|${r.ownerId}`;
    const hit = sums.get(key) ?? { locationId: r.locationId, ownerId: r.ownerId, qty: 0, value: 0 };
    hit.qty = r3(hit.qty + r.qty);
    hit.value = r3(hit.value + r.qty * (skuCost.get(r.skuId) ?? 0));
    sums.set(key, hit);
  }
  return [...sums.values()];
}

const SENT: readonly Transfer["status"][] = ["dispatched", "received", "received-short", "closed"];

/** Pieces sent, received, missing and accounted for (found, claimed, written off) per transfer, newest number first. */
export function transferRegister(transfers: readonly Transfer[]) {
  return [...transfers]
    .sort((a, b) => b.number.localeCompare(a.number))
    .map((t) => ({
      transfer: t,
      sent: SENT.includes(t.status) ? r3(t.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0)) : 0,
      received: r3(t.lines.reduce((s, l) => s + (l.receivedQty ?? 0), 0)),
      missing: t.status === "received-short" || t.status === "closed" ? totalMissing(t) : 0,
      resolved: r3((t.resolution?.lines ?? []).reduce((s, l) => s + l.found + l.claimed + l.writtenOff, 0)),
    }));
}

