import { z } from "zod";
import { HistoryEntrySchema, isoDate, recordFields } from "../procurement/requisition";
import { balances, onHand, saleOut, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import type { MessageCtx, MessageEvent } from "./message";
import { ORDER_REF, WEB_LOCATION_ID, WEB_OWNER_ID, type Order, type OrderCtx } from "./order";
import { policy } from "../policy";

export const SHIPMENT_STATUSES = ["pick", "picked", "packed", "shipped", "out-for-delivery", "delivered", "undelivered", "rto-in-transit", "rto-received", "lost"] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const ShipmentSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^SHP-\d{6}$/, "Shipment numbers look like SHP-000001"),
  orderId: z.string().min(1),
  lines: z.array(z.object({ skuId: z.string().min(1), qty: z.number().int().positive("Enter a quantity above zero") })).min(1, "Add at least one line"),
  status: z.enum(SHIPMENT_STATUSES),
  carrier: z.string().min(1).optional(),
  trackingNo: z.string().min(1).optional(),
  shippedAt: isoDate.optional(),
  attempts: z.array(z.object({ at: z.string(), reason: z.string().min(1) })),
  invoiceId: z.string().min(1).optional(),
  history: z.array(HistoryEntrySchema),
});
export type Shipment = z.infer<typeof ShipmentSchema>;
export type ShipmentLine = Shipment["lines"][number];

type OrderRef = Pick<Order, "id" | "number" | "lines" | "shipTo">;
export type PickRow = { skuId: string; binId?: string; lotId?: string; qty: number };
export type InvoiceSource = {
  shipmentId: string;
  shipmentNumber: string;
  orderId: string;
  orderNumber: string;
  stateCode: string;
  lines: { skuId: string; qty: number; unitPrice: number }[];
};
export type ShipmentMessage = { event: MessageEvent; ctx: MessageCtx };
export type ShipmentStep =
  | {
      ok: true;
      patch: Partial<Omit<Shipment, "id" | "createdAt">>;
      movements: NewMovement[];
      messages: ShipmentMessage[];
      /** Only on `shipShipment`: the order's lines with shipped pieces added. */
      orderPatch?: Pick<Order, "lines">;
      /** Only on `packShipment`: what the caller issues the tax invoice from. */
      invoiceSource?: InvoiceSource;
    }
  | { ok: false; error: string };

const fail = (error: string): ShipmentStep => ({ ok: false, error });
const step = (s: Shipment, ctx: OrderCtx, status: ShipmentStatus, text: string, patch: Partial<Shipment> = {}, messages: ShipmentMessage[] = []): ShipmentStep => ({
  ok: true,
  patch: { ...patch, status, updatedAt: ctx.at, history: [...s.history, { at: ctx.at, by: ctx.by, text }] },
  movements: [],
  messages,
});
const msg = (event: MessageEvent, s: Shipment, o: OrderRef, ctx: OrderCtx, extra: Partial<MessageCtx> = {}): ShipmentMessage => ({
  event,
  ctx: { at: ctx.at, refType: "shipment", refId: s.id, orderNumber: o.number, ...extra },
});

/** The next shipment number after the highest one issued. */
export function nextShipmentNumber(existing: readonly string[]): string {
  const max = existing.reduce((m, n) => (/^SHP-\d{6}$/.test(n) ? Math.max(m, Number(n.slice(4))) : m), 0);
  return `SHP-${String(max + 1).padStart(6, "0")}`;
}

/** A real calendar date written YYYY-MM-DD. */
function realDate(v: string): boolean {
  if (!isoDate.safeParse(v).success) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}
const localDay = (at: string) => {
  const t = new Date(at);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

const PENDING: readonly ShipmentStatus[] = ["pick", "picked", "packed"];
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Unbinned first, then bins in code order. */
const bySource = (x: { binId?: string }, y: { binId?: string }) => Number(!!x.binId) - Number(!!y.binId) || (x.binId ?? "").localeCompare(y.binId ?? "");

/**
 * Where the order's reserved pieces sit now: the bins to take `lines` from. The order's own reservation bins come first
 * (net per bin, capped by what is reserved there now); only a shortfall (stock moved since) is taken from other reserved bins.
 * Null when the reservation holds fewer pieces.
 */
export function pickList(order: Pick<Order, "id">, lines: readonly ShipmentLine[], ledger: readonly Movement[]): PickRow[] | null {
  const mine = ledger.filter((m) => m.refType === ORDER_REF && m.refId === order.id);
  const key = (b: { binId?: string; lotId?: string }) => `${b.binId ?? ""}|${b.lotId ?? ""}`;
  const rows: PickRow[] = [];
  for (const l of lines) {
    const from = rows.length;
    const place = { skuId: l.skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "reserved" as const };
    let left = l.qty;
    if (onHand(mine, place) < left) return null;
    const now = new Map(balances(ledger, place).filter((x) => x.qty > 0).map((x) => [key(x), x]));
    const take = (b: { binId?: string; lotId?: string }, cap: number) => {
      const have = now.get(key(b));
      const n = Math.min(left, cap, have?.qty ?? 0);
      if (n <= 0 || !have) return;
      rows.push({ skuId: l.skuId, qty: n, ...(have.binId ? { binId: have.binId } : {}), ...(have.lotId ? { lotId: have.lotId } : {}) });
      have.qty -= n;
      left -= n;
    };
    for (const b of balances(mine, place).filter((x) => x.qty > 0).sort(bySource)) take(b, b.qty);
    for (const b of [...now.values()].sort(bySource)) take(b, b.qty);
    if (left > 0) return null;
    rows.splice(from, rows.length - from, ...rows.slice(from).sort(bySource));
  }
  return rows;
}

/** Starts a shipment from part of what the order has reserved and not yet promised to another open shipment. */
export function createShipment(
  order: OrderRef,
  lines: readonly ShipmentLine[],
  shipments: readonly Shipment[],
  ledger: readonly Movement[],
  ctx: OrderCtx & { id: string; number: string },
): { ok: true; shipment: Shipment; pickList: PickRow[] } | { ok: false; error: string } {
  if (lines.length === 0) return { ok: false, error: "Choose what to ship." };
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.skuId)) return { ok: false, error: `${l.skuId} is listed twice.` };
    seen.add(l.skuId);
    if (!order.lines.some((x) => x.skuId === l.skuId)) return { ok: false, error: `${l.skuId} is not on the order.` };
    if (!Number.isInteger(l.qty) || l.qty <= 0) return { ok: false, error: "Ship a whole number of pieces above zero." };
    const reserved = sum(order.lines.filter((x) => x.skuId === l.skuId).map((x) => x.reservedQty));
    const promised = sum(shipments.filter((s) => s.orderId === order.id && PENDING.includes(s.status)).flatMap((s) => s.lines.filter((x) => x.skuId === l.skuId).map((x) => x.qty)));
    if (l.qty > reserved - promised) return { ok: false, error: `Only ${Math.max(0, reserved - promised)} reserved pieces of ${l.skuId} are free to ship.` };
  }
  const picks = pickList(order, lines, ledger);
  if (!picks) return { ok: false, error: "The reserved stock is not there to pick." };
  const shipment: Shipment = {
    id: ctx.id,
    createdAt: ctx.at,
    updatedAt: ctx.at,
    number: ctx.number,
    orderId: order.id,
    lines: lines.map((l) => ({ skuId: l.skuId, qty: l.qty })),
    status: "pick",
    attempts: [],
    history: [{ at: ctx.at, by: ctx.by, text: "Shipment created" }],
  };
  return { ok: true, shipment, pickList: picks };
}

const need = (s: Shipment, from: readonly ShipmentStatus[], what: string): ShipmentStep | null =>
  from.includes(s.status) ? null : fail(`A shipment that is ${s.status} cannot be ${what}.`);

/** The one confirm step: everything is picked. */
export function confirmPicked(s: Shipment, ctx: OrderCtx): ShipmentStep {
  return need(s, ["pick"], "marked picked") ?? step(s, ctx, "picked", "Picked");
}

/** Packed: hands back what the tax invoice for this shipment is issued from. */
export function packShipment(s: Shipment, order: OrderRef, ctx: OrderCtx): ShipmentStep {
  const bad = need(s, ["picked"], "packed");
  if (bad) return bad;
  const lines = s.lines.map((l) => ({ ...l, unitPrice: order.lines.find((x) => x.skuId === l.skuId)?.unitPrice ?? 0 }));
  const r = step(s, ctx, "packed", "Packed");
  return r.ok ? { ...r, invoiceSource: { shipmentId: s.id, shipmentNumber: s.number, orderId: order.id, orderNumber: order.number, stateCode: order.shipTo.stateCode, lines } } : r;
}

/** Shipped: needs carrier, tracking number and date; the pieces leave reserved stock as `sale` and the order lines move on. */
export function shipShipment(s: Shipment, order: OrderRef, ledger: readonly Movement[], input: { carrier: string; trackingNo: string; shippedAt: string }, ctx: OrderCtx): ShipmentStep {
  const bad = need(s, ["packed"], "shipped");
  if (bad) return bad;
  const carrier = input.carrier.trim();
  const trackingNo = input.trackingNo.trim();
  if (!carrier) return fail("Enter the carrier.");
  if (!trackingNo) return fail("Enter the tracking number.");
  if (!realDate(input.shippedAt)) return fail("Pick the shipping date.");
  if (input.shippedAt > localDay(ctx.at)) return fail("The shipping date cannot be after today.");
  const lines = order.lines.map((l) => ({ ...l }));
  for (const sl of s.lines) {
    let left = sl.qty;
    for (const l of lines.filter((x) => x.skuId === sl.skuId)) {
      const n = Math.min(left, l.reservedQty);
      l.reservedQty -= n;
      l.shippedQty += n;
      left -= n;
    }
    if (left > 0) return fail(`The order no longer has ${sl.qty} reserved pieces of ${sl.skuId}.`);
  }
  const picks = pickList(order, s.lines, ledger);
  if (!picks) return fail("The reserved stock is not there to ship.");
  const movements = picks.map((p) =>
    saleOut({ skuId: p.skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "reserved", qty: p.qty, at: ctx.at, by: ctx.by, refType: ORDER_REF, refId: order.id, ...(p.binId ? { binId: p.binId } : {}), ...(p.lotId ? { lotId: p.lotId } : {}) }),
  );
  const problems = validateMovementBatch(ledger, movements);
  if (problems.length > 0) return fail(problems.join(" "));
  const r = step(s, ctx, "shipped", `Shipped with ${carrier}, tracking ${trackingNo}`, { carrier, trackingNo, shippedAt: input.shippedAt }, [msg("shipped", s, order, ctx, { carrier, trackingNo })]);
  return r.ok ? { ...r, movements, orderPatch: { lines } } : r;
}

export function outForDelivery(s: Shipment, order: OrderRef, ctx: OrderCtx): ShipmentStep {
  return need(s, ["shipped", "undelivered"], "sent out for delivery") ?? step(s, ctx, "out-for-delivery", "Out for delivery", {}, [msg("out-for-delivery", s, order, ctx)]);
}

export function markDelivered(s: Shipment, order: OrderRef, ctx: OrderCtx): ShipmentStep {
  return need(s, ["out-for-delivery"], "marked delivered") ?? step(s, ctx, "delivered", "Delivered", {}, [msg("delivered", s, order, ctx)]);
}

/** A failed attempt with a reason; the last one allowed sends the parcel back. */
export function markUndelivered(s: Shipment, reason: string, ctx: OrderCtx): ShipmentStep {
  const bad = need(s, ["out-for-delivery"], "marked undelivered");
  if (bad) return bad;
  const why = reason.trim();
  if (!why) return fail("Say why it was not delivered.");
  const attempts = [...s.attempts, { at: ctx.at, reason: why }];
  const last = attempts.length >= policy("selling.deliveryAttempts");
  const r = step(s, ctx, last ? "rto-in-transit" : "undelivered", `Attempt ${attempts.length} failed: ${why}`, { attempts });
  return r;
}

/** A parcel under way: shipped, and neither delivered nor back with us. */
const UNDER_WAY: readonly ShipmentStatus[] = ["shipped", "out-for-delivery", "undelivered", "rto-in-transit"];

/** From shipped, out for delivery, undelivered or coming back. The reason is required (R17). No movement, no message. */
export function markLost(s: Shipment, reason: string, ctx: OrderCtx): ShipmentStep {
  const bad = need(s, UNDER_WAY, "marked lost");
  if (bad) return bad;
  const why = reason.trim();
  if (!why) return fail("Say why the parcel is lost.");
  return step(s, ctx, "lost", `Lost by the courier: ${why}`);
}

/** Days since the last history entry of a parcel still under way; undefined for the other states. */
export function daysWithoutNews(s: Shipment, today: string): number | undefined {
  const last = s.history?.at(-1);
  if (!last || !UNDER_WAY.includes(s.status)) return undefined;
  return Math.round((Date.parse(today) - Date.parse(localDay(last.at))) / 86_400_000);
}

/** The returned parcel is back; the caller then creates the RTO return. */
export function receiveRto(s: Shipment, ctx: OrderCtx): ShipmentStep {
  return need(s, ["rto-in-transit"], "received back") ?? step(s, ctx, "rto-received", "Returned parcel received");
}
