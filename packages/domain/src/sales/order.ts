import { z } from "zod";
import { recordFields } from "../procurement/requisition";
import { balances, onHand, stateChange, type Movement, type NewMovement } from "../stock/ledger";
import { policy } from "../policy";

export const WEB_LOCATION_ID = "loc-bhiwandi";
export const WEB_OWNER_ID = "co-in";
export const ORDER_REF = "sales-order";

export const ORDER_STATUSES = ["paid", "reserved", "waiting", "picked", "packed", "partly-shipped", "shipped", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ["upi", "card", "netbanking", "wallet"] as const;

export const OrderLineSchema = z.object({
  skuId: z.string().min(1),
  qty: z.number().int().positive("Enter a quantity above zero"),
  /** What one piece costs after any promotion (GST-inclusive); GST and credit notes use this. */
  unitPrice: z.number().min(0),
  /** The price before the promotion, and which promotion lowered it; absent on orders from before promotions. */
  listPrice: z.number().min(0).optional(),
  promotionId: z.string().min(1).optional(),
  reservedQty: z.number().int().min(0),
  shippedQty: z.number().int().min(0),
  cancelledQty: z.number().int().min(0),
  returnedQty: z.number().int().min(0),
});
export type OrderLine = z.infer<typeof OrderLineSchema>;

export const ShipToSchema = z.object({
  name: z.string().min(1),
  phone: z.string().regex(/^\+91\d{10}$/, "Enter a 10-digit mobile number").optional(),
  line: z.string().min(1),
  city: z.string().min(1),
  stateCode: z.string().regex(/^[A-Z]{2}$/, "Use the 2-letter state code"),
  pin: z.string().regex(/^\d{6}$/, "Enter a 6-digit PIN code"),
});

export const PaymentSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  gatewayRef: z.string().regex(/^DEMO-PAY-/, "Gateway reference starts with DEMO-PAY-"),
  paidAt: z.string(),
  amount: z.number().min(0),
  storeCredit: z.number().min(0),
  points: z.number().int().min(0),
});

export const OrderSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^ENZ-\d{6}$/, "Order numbers look like ENZ-100245"),
  channel: z.literal("web"),
  customerId: z.string().min(1),
  shipTo: ShipToSchema,
  lines: z.array(OrderLineSchema).min(1, "Add at least one line"),
  payment: PaymentSchema,
  shipping: z.literal(0),
  /** The offer code the customer typed, when it was a valid one. */
  promoCode: z.string().min(1).optional(),
});
export type Order = z.infer<typeof OrderSchema>;

export type OrderCtx = { at: string; by: string };
export type OrderStep = { ok: true; patch: Pick<Order, "lines">; movements: NewMovement[] } | { ok: false; error: string };

const fail = (error: string): OrderStep => ({ ok: false, error });
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Pieces of a line still to be sent: not cancelled, not shipped. */
const open = (l: OrderLine) => l.qty - l.cancelledQty - l.shippedQty;
/** Pieces of a line with no stock set aside yet. */
export const waitingQty = (l: OrderLine) => Math.max(0, open(l) - l.reservedQty);

/**
 * Status from the line quantities, plus the order's shipments: picked / packed while nothing has been sent,
 * delivered once everything is sent and every shipment is delivered.
 */
export function orderStatus(o: Pick<Order, "lines">, shipments: readonly { status: string }[] = []): OrderStatus {
  if (o.lines.every((l) => l.cancelledQty >= l.qty)) return "cancelled";
  const live = o.lines.filter((l) => l.cancelledQty < l.qty);
  if (live.every((l) => open(l) === 0)) return shipments.length > 0 && shipments.every((s) => s.status === "delivered") ? "delivered" : "shipped";
  if (live.some((l) => l.shippedQty > 0)) return "partly-shipped";
  if (shipments.some((s) => s.status === "packed")) return "packed";
  if (shipments.some((s) => s.status === "picked")) return "picked";
  return live.some((l) => waitingQty(l) > 0) ? "waiting" : "reserved";
}

/** An open shipment (pick / picked / packed) holds reserved pieces of its order. */
export type HeldBy = { orderId: string; number: string; status: string; lines: readonly { skuId: string; qty: number }[] };

/** Per order line: pieces held by the order's open shipments (a SKU's held pieces fill its lines in order) and the shipment numbers. */
function held(order: Pick<Order, "id" | "lines">, shipments: readonly HeldBy[]): { qty: number; numbers: string }[] {
  const mine = shipments.filter((s) => s.orderId === order.id && ["pick", "picked", "packed"].includes(s.status));
  const left = new Map<string, number>();
  for (const s of mine) for (const l of s.lines) left.set(l.skuId, (left.get(l.skuId) ?? 0) + l.qty);
  return order.lines.map((l) => {
    const qty = Math.min(l.reservedQty, left.get(l.skuId) ?? 0);
    left.set(l.skuId, (left.get(l.skuId) ?? 0) - qty);
    return { qty, numbers: mine.filter((s) => s.lines.some((x) => x.skuId === l.skuId)).map((s) => s.number).join(", ") };
  });
}

type Stock = readonly Pick<Movement, "skuId" | "locationId" | "binId" | "lotId" | "state" | "ownerId" | "qty">[];

/** Unbinned first, then bins in code order. */
const bySource = (x: { binId?: string }, y: { binId?: string }) => Number(!!x.binId) - Number(!!y.binId) || (x.binId ?? "").localeCompare(y.binId ?? "");

/** Sets aside up to `want` pieces of one SKU, no more than the online sellable count. Returns the movements and how many were reserved. */
function take(view: Stock, skuId: string, want: number, c: { orderId: string; ctx: OrderCtx }): { movements: NewMovement[]; got: number } {
  const place = { skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID };
  const ready = Math.max(0, onHand(view, { ...place, state: "ready" }));
  let budget = Math.min(want, Math.max(0, ready - policy("selling.onlineBuffer")));
  const movements: NewMovement[] = [];
  let got = 0;
  for (const r of balances(view, { ...place, state: "ready" }).filter((b) => b.qty > 0).sort(bySource)) {
    const n = Math.min(budget, Math.floor(r.qty));
    if (n <= 0) continue;
    movements.push(
      ...stateChange({ ...place, at: c.ctx.at, by: c.ctx.by, refType: ORDER_REF, refId: c.orderId, from: "ready", to: "reserved", qty: n, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) }),
    );
    budget = r3(budget - n);
    got = r3(got + n);
  }
  return { movements, got };
}

/**
 * Puts back up to `qty` reserved pieces of this order: reserved -> ready. Capped by what this order has reserved;
 * drawn from where reserved stock sits now (unbinned first, then bins in code order).
 */
function release(ledger: Stock, order: Pick<Order, "id">, skuId: string, qty: number, ctx: OrderCtx): NewMovement[] {
  const place = { skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "reserved" as const };
  const mine = (ledger as readonly Movement[]).filter((m) => m.refType === ORDER_REF && m.refId === order.id);
  let left = Math.min(qty, Math.max(0, onHand(mine, place)));
  const out: NewMovement[] = [];
  for (const r of balances(ledger, place).filter((b) => b.qty > 0).sort(bySource)) {
    const n = Math.min(left, r.qty);
    if (n <= 0) continue;
    out.push(
      ...stateChange({ skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, at: ctx.at, by: ctx.by, refType: ORDER_REF, refId: order.id, from: "reserved", to: "ready", qty: n, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) }),
    );
    left = r3(left - n);
  }
  return out;
}

/** Reserves what it can for every line that has none yet; the rest of each line waits. */
export function reserve(order: Pick<Order, "id" | "lines">, ledger: Stock, ctx: OrderCtx): OrderStep {
  let view: Stock = ledger;
  const movements: NewMovement[] = [];
  const lines = order.lines.map((l) => {
    const want = waitingQty(l);
    if (want <= 0) return l;
    const { movements: ms, got } = take(view, l.skuId, want, { orderId: order.id, ctx });
    movements.push(...ms);
    view = [...view, ...ms];
    return { ...l, reservedQty: l.reservedQty + got };
  });
  return { ok: true, patch: { lines }, movements };
}

/** Tries again for the lines that were waiting. */
export const reserveWaiting = reserve;

/** Cancels pieces before anything is dispatched. Waiting pieces go first; reserved pieces go back to ready. */
export function cancelLines(order: Pick<Order, "id" | "lines">, cancels: readonly { line: number; qty: number }[], ledger: Stock, ctx: OrderCtx, shipments: readonly HeldBy[] = []): OrderStep {
  if (cancels.length === 0) return fail("Choose what to cancel.");
  const lines = order.lines.map((l) => ({ ...l }));
  const holds = held(order, shipments);
  const movements: NewMovement[] = [];
  let view: Stock = ledger;
  for (const c of cancels) {
    const l = lines[c.line];
    if (!l) return fail("That line is not on the order.");
    if (l.shippedQty > 0) return fail("A line that has been sent cannot be cancelled.");
    if (!Number.isInteger(c.qty) || c.qty <= 0) return fail("Cancel a whole number of pieces above zero.");
    if (c.qty > open(l)) return fail(`Only ${open(l)} pieces of ${l.skuId} are left to cancel.`);
    const h = holds[c.line];
    if (c.qty > open(l) - h.qty) return fail(`${h.qty} pieces of ${l.skuId} are being packed for shipment ${h.numbers}; only ${open(l) - h.qty} can be cancelled.`);
    const free = Math.max(0, c.qty - waitingQty(l));
    if (free > 0) {
      const ms = release(view, order, l.skuId, free, ctx);
      movements.push(...ms);
      view = [...view, ...ms];
    }
    l.cancelledQty += c.qty;
    l.reservedQty -= free;
  }
  return { ok: true, patch: { lines }, movements };
}

/** Swaps a line to another size: release and reserve in one batch, refused when the new size is not sellable online in full. */
export function changeSize(order: Pick<Order, "id" | "lines">, lineIndex: number, newSkuId: string, ledger: Stock, ctx: OrderCtx, shipments: readonly HeldBy[] = []): OrderStep {
  const l = order.lines[lineIndex];
  if (!l) return fail("That line is not on the order.");
  if (l.shippedQty > 0) return fail("A line that has been sent cannot be changed.");
  const h = held(order, shipments)[lineIndex];
  if (h.qty > 0) return fail(`${h.qty} pieces of ${l.skuId} are being packed for shipment ${h.numbers}; the size cannot change.`);
  if (newSkuId === l.skuId) return fail("Choose a different size.");
  const want = open(l);
  if (want <= 0) return fail("That line has nothing left to change.");
  const released = release(ledger, order, l.skuId, l.reservedQty, ctx);
  const { movements: taken, got } = take([...ledger, ...released], newSkuId, want, { orderId: order.id, ctx });
  if (got < want) return fail(`${newSkuId} does not have ${want} pieces to sell online.`);
  const lines = order.lines.map((x, i) => (i === lineIndex ? { ...x, skuId: newSkuId, reservedQty: want } : x));
  return { ok: true, patch: { lines }, movements: [...released, ...taken] };
}
