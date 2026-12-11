"use client";

import { orderStatus, WEB_LOCATION_ID, type Order } from "@enzi/domain/sales/order";
import { confirmPicked, createShipment, nextShipmentNumber, pickList, type Shipment, type ShipmentLine } from "@enzi/domain/sales/shipment";
import type { Movement } from "@enzi/domain/stock/ledger";
import { pickPath, type PickRow } from "@enzi/domain/warehouse/pick";
import { useSession } from "@/src/data/session";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { inLine, orderRepo, type Outcome } from "@/src/modules/selling/orders/data";
import { shipmentRepo, useShipmentAction } from "@/src/modules/selling/shipments/data";
import { pickShortRepo } from "../pick-shorts/data";

const EVERYTHING = { pageSize: Number.MAX_SAFE_INTEGER };
const PENDING = ["pick", "picked", "packed"];
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Reserved pieces of the order not yet promised to an open shipment, per SKU. */
export function freeLines(order: Pick<Order, "id" | "lines">, shipments: readonly Shipment[]): ShipmentLine[] {
  const mine = shipments.filter((s) => s.orderId === order.id && PENDING.includes(s.status));
  return [...new Set(order.lines.map((l) => l.skuId))].flatMap((skuId) => {
    const qty =
      sum(order.lines.filter((l) => l.skuId === skuId).map((l) => l.reservedQty)) - sum(mine.flatMap((s) => s.lines.filter((l) => l.skuId === skuId).map((l) => l.qty)));
    return qty > 0 ? [{ skuId, qty }] : [];
  });
}

/** Orders with reserved pieces that no open shipment holds yet, oldest number first. */
export function ordersToPick(orders: readonly Order[], shipments: readonly Shipment[]) {
  return orders
    .filter((o) => orderStatus(o, shipments.filter((s) => s.orderId === o.id)) !== "cancelled")
    .flatMap((order) => {
      const lines = freeLines(order, shipments);
      return lines.length > 0 ? [{ order, lines }] : [];
    })
    .sort((a, b) => a.order.number.localeCompare(b.order.number));
}

export interface PickItem extends PickRow {
  key: string;
  shipmentId: string;
  shipmentNumber: string;
  orderNumber: string;
  zone?: string;
}

/** One list for every shipment in `pick`: each shipment's pick rows, in walking order across all of them. */
export function combinedPickList(shipments: readonly Shipment[], orders: readonly Order[], movements: readonly Movement[], zoneOf: (binId: string) => string | undefined): PickItem[] {
  const items = shipments
    .filter((s) => s.status === "pick")
    .sort((a, b) => a.number.localeCompare(b.number))
    .flatMap((s) => {
      const order = orders.find((o) => o.id === s.orderId);
      if (!order) return [];
      return (pickList(order, s.lines, movements) ?? []).map((r) => ({
        ...r,
        key: `${s.id}|${r.skuId}|${r.binId ?? ""}|${r.lotId ?? ""}`,
        shipmentId: s.id,
        shipmentNumber: s.number,
        orderNumber: order.number,
        ...(r.binId && zoneOf(r.binId) ? { zone: zoneOf(r.binId) } : {}),
      }));
    })
    .sort((a, b) => a.skuId.localeCompare(b.skuId));
  return pickPath(items);
}

/**
 * "Start picking": one shipment per order, all or nothing. Runs whole inside the order queue: everything is read again and
 * every order checked first; if any is refused nothing is created and the error names it.
 */
export function useStartPicking() {
  const act = useShipmentAction();
  return (orderIds: readonly string[]): Promise<Outcome> =>
    inLine(async () => {
      if (orderIds.length === 0) return { ok: false, error: "Choose the orders to pick." };
      const orders = (await orderRepo.list(EVERYTHING)).items;
      const movements = (await ledgerRepo.list(EVERYTHING)).items as Movement[];
      const shipments = [...(await shipmentRepo.list(EVERYTHING)).items];
      const at = new Date().toISOString();
      const plan: { orderId: string; lines: ShipmentLine[] }[] = [];
      for (const id of orderIds) {
        const order = orders.find((o) => o.id === id);
        if (!order) return { ok: false, error: "We could not find one of the orders." };
        const lines = freeLines(order, shipments);
        if (lines.length === 0) return { ok: false, error: `${order.number}: Nothing is left to pick on this order.` };
        const made = createShipment(order, lines, shipments, movements, { at, by: "", id: `plan-${id}`, number: nextShipmentNumber(shipments.map((s) => s.number)) });
        if (!made.ok) return { ok: false, error: `${order.number}: ${made.error}` };
        shipments.push(made.shipment);
        plan.push({ orderId: id, lines });
      }
      for (const p of plan) {
        const res = await act({ kind: "create", orderId: p.orderId, lines: p.lines }, { inLine: true });
        if (!res.ok) return res;
      }
      return { ok: true, id: String(plan.length) };
    });
}

export interface ShortInput {
  shipmentId: string;
  skuId: string;
  binId?: string;
  qty: number;
  reason: string;
}

/**
 * "Confirm picked": runs whole inside the order queue. Every confirmed and every shorted shipment is checked to be still in
 * `pick` first; if any is not, nothing is written. Then each short is recorded (a shipment with a short stays in `pick`) and
 * every fully picked shipment is marked picked. A short already on record for the same shipment, SKU, bin, quantity and
 * reason is not written twice.
 */
export function useConfirmPicked() {
  const { user } = useSession();
  const act = useShipmentAction();
  return (input: { confirm: readonly string[]; shorts: readonly ShortInput[] }): Promise<Outcome> =>
    inLine(async () => {
      if (input.shorts.some((s) => !s.reason.trim())) return { ok: false, error: "Give a reason for every short row." };
      if (input.confirm.length === 0 && input.shorts.length === 0) return { ok: false, error: "Mark the rows you picked first." };
      const shipments = (await shipmentRepo.list(EVERYTHING)).items;
      const now = new Date().toISOString();
      for (const id of input.confirm) {
        const s = shipments.find((x) => x.id === id);
        if (!s) return { ok: false, error: "We could not find this shipment." };
        const step = confirmPicked(s, { at: now, by: user.name });
        if (!step.ok) return { ok: false, error: step.error };
      }
      for (const sh of input.shorts) {
        const s = shipments.find((x) => x.id === sh.shipmentId);
        if (!s) return { ok: false, error: "We could not find this shipment." };
        if (s.status !== "pick") return { ok: false, error: `${s.number} is ${s.status}, so a short cannot be recorded on it.` };
      }
      const known = (await pickShortRepo.list(EVERYTHING)).items;
      const fresh: ShortInput[] = [];
      for (const s of input.shorts) {
        const same = (k: { refType: string; refId: string; skuId: string; binId?: string; qty: number; reason: string }) =>
          k.refType === "shipment" && k.refId === s.shipmentId && k.skuId === s.skuId && k.binId === s.binId && k.qty === s.qty && k.reason === s.reason.trim();
        if (!known.some(same) && !fresh.some((f) => same({ refType: "shipment", refId: f.shipmentId, skuId: f.skuId, binId: f.binId, qty: f.qty, reason: f.reason.trim() }))) fresh.push(s);
      }
      for (const s of fresh) {
        await pickShortRepo.create({
          at: now,
          by: user.name,
          locationId: WEB_LOCATION_ID,
          ...(s.binId ? { binId: s.binId } : {}),
          skuId: s.skuId,
          qty: s.qty,
          reason: s.reason.trim(),
          refType: "shipment",
          refId: s.shipmentId,
        } as never);
      }
      for (const id of input.confirm) {
        const res = await act({ kind: "pick", id }, { inLine: true });
        if (!res.ok) return res;
      }
      return { ok: true, id: String(input.confirm.length) };
    });
}
