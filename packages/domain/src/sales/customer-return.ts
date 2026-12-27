import { z } from "zod";
import { recordFields } from "../procurement/requisition";
import { stateChange, saleReturnIn, type NewMovement } from "../stock/ledger";
import type { Customer } from "./customer";
import { WEB_LOCATION_ID, WEB_OWNER_ID, PAYMENT_METHODS, type Order, type OrderLine } from "./order";
import { buildMessage, type Message } from "./message";
import { forReturn, type PointEntry } from "./loyalty";
import { creditBalance, issue, type CreditEntry } from "./store-credit";
import { policy } from "../policy";
import { dayCount } from "../procurement/contract";

export const RETURN_REF = "customer-return";

export const RETURN_TYPES = ["web", "rto", "store", "lost"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];
export const RETURN_STATUSES = ["requested", "approved", "declined", "in-transit", "received", "inspected", "refunded"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
export const RETURN_REASONS = ["too-small", "too-large", "colour-not-as-shown", "defect", "changed-mind", "other"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
/** Labels for the UI. */
export const RETURN_REASON_LABELS: Record<ReturnReason, string> = {
  "too-small": "Too small",
  "too-large": "Too large",
  "colour-not-as-shown": "Colour not as shown",
  defect: "Defect",
  "changed-mind": "Changed my mind",
  other: "Other",
};

export const ReturnLineSchema = z.object({ skuId: z.string().min(1), qty: z.number().int().positive(), reason: z.enum(RETURN_REASONS) });
export type ReturnLine = z.infer<typeof ReturnLineSchema>;
/** Pieces of one SKU by inspection result. */
export const InspectionSchema = z.object({ skuId: z.string().min(1), ready: z.number().int().min(0), rework: z.number().int().min(0), rejected: z.number().int().min(0) });
export type Inspection = z.infer<typeof InspectionSchema>;

export const CustomerReturnSchema = z.object({
  ...recordFields,
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  customerId: z.string().min(1),
  type: z.enum(RETURN_TYPES),
  status: z.enum(RETURN_STATUSES),
  lines: z.array(ReturnLineSchema).min(1),
  /** Where the pieces come back to: Bhiwandi for web and RTO, the store for a store return. */
  locationId: z.string().min(1),
  /** Returns-zone bin, when the place has one. */
  binId: z.string().min(1).optional(),
  declineReason: z.string().min(1).optional(),
  inspection: z.array(InspectionSchema).optional(),
  /** Rupees: value of the returned pieces at order prices, and the store credit paid for them. */
  refund: z.object({ value: z.number().min(0), amount: z.number().min(0) }).optional(),
});
/** The functions build the record without the repository fields (createdAt, updatedAt). */
export type CustomerReturn = Omit<z.infer<typeof CustomerReturnSchema>, "createdAt" | "updatedAt">;

export type ReturnOrder = Pick<Order, "id" | "number" | "customerId" | "lines" | "payment">;
export type ReturnCtx = { at: string; today: string; by: string };
type Step<T> = ({ ok: true } & T) | { ok: false; error: string };
type Moves = { movements: NewMovement[]; messages: Message[] };
type OrderPatch = { orderPatch: { lines: OrderLine[] } };

const fail = (error: string) => ({ ok: false as const, error });
const r2 = (n: number) => Math.round(n * 100) / 100;
const realDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const days =(from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Pieces of a line that can still be sent back: shipped minus already returned (or asked for). */
export const returnableQty = (l: Pick<OrderLine, "shippedQty" | "returnedQty">): number => Math.max(0, l.shippedQty - l.returnedQty);

const qtyBySku = (lines: readonly { skuId: string; qty: number }[]) => {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.skuId, (m.get(l.skuId) ?? 0) + l.qty);
  return m;
};

/** Checks the lines against the order and claims the pieces on the order lines. */
function claim(order: Pick<ReturnOrder, "lines">, lines: readonly ReturnLine[]): Step<{ lines: ReturnLine[] } & OrderPatch> {
  if (lines.length === 0) return fail("Choose what to return.");
  for (const l of lines) {
    if (!Number.isInteger(l.qty) || l.qty <= 0) return fail("Return a whole number of pieces above zero.");
    if (!RETURN_REASONS.includes(l.reason)) return fail("Choose a reason for each item.");
  }
  const out = order.lines.map((l) => ({ ...l }));
  for (const [skuId, qty] of qtyBySku(lines)) {
    const l = out.find((x) => x.skuId === skuId);
    if (!l) return fail(`${skuId} is not on the order.`);
    if (qty > returnableQty(l)) return fail(`Only ${returnableQty(l)} pieces of ${skuId} can be returned.`);
    l.returnedQty += qty;
  }
  return { ok: true, lines: lines.map((l) => ({ ...l })), orderPatch: { lines: out } };
}

const record = (order: ReturnOrder, i: { id: string; type: ReturnType; status: ReturnStatus; lines: ReturnLine[]; locationId: string }): CustomerReturn => ({
  id: i.id,
  orderId: order.id,
  orderNumber: order.number,
  customerId: order.customerId,
  type: i.type,
  status: i.status,
  lines: i.lines,
  locationId: i.locationId,
});

/** The customer asks to send pieces back. Refused outside the window, counted from delivery. */
export function requestReturn(
  order: ReturnOrder,
  i: { id: string; lines: readonly ReturnLine[]; deliveredOn: string },
  ctx: ReturnCtx,
): Step<{ ret: CustomerReturn } & OrderPatch> {
  const since = days(i.deliveredOn, ctx.today);
  if (!realDay(i.deliveredOn) || !realDay(ctx.today) || !Number.isFinite(since)) return fail("Enter a real delivery date.");
  const window = policy("selling.returnWindowDays");
  if (since > window) return fail(`Returns are accepted for ${dayCount(window)} after delivery.`);
  const c = claim(order, i.lines);
  if (!c.ok) return c;
  return { ok: true, ret: record(order, { id: i.id, type: "web", status: "requested", lines: c.lines, locationId: WEB_LOCATION_ID }), orderPatch: c.orderPatch };
}

/** The courier brings back a parcel that could not be delivered. Starts in transit; no window. */
export function startRto(order: ReturnOrder, i: { id: string; lines: readonly ReturnLine[] }): Step<{ ret: CustomerReturn } & OrderPatch> {
  const c = claim(order, i.lines);
  if (!c.ok) return c;
  return { ok: true, ret: record(order, { id: i.id, type: "rto", status: "in-transit", lines: c.lines, locationId: WEB_LOCATION_ID }), orderPatch: c.orderPatch };
}

/** The return behind a lost parcel's refund: type "lost", status "inspected" at once, no stock movement. `refund` then works unchanged, like an RTO. */
export function startLost(order: ReturnOrder, i: { id: string; lines: readonly ReturnLine[] }): Step<{ ret: CustomerReturn } & OrderPatch> {
  const c = claim(order, i.lines);
  if (!c.ok) return c;
  return { ok: true, ret: record(order, { id: i.id, type: "lost", status: "inspected", lines: c.lines, locationId: WEB_LOCATION_ID }), orderPatch: c.orderPatch };
}

const move = (ret: CustomerReturn, from: ReturnStatus, verb: string): { ok: false; error: string } | null =>
  ret.status === from ? null : fail(`Only a return that is ${from} can be ${verb}; this one is ${ret.status}.`);

export function approve(ret: CustomerReturn): Step<{ patch: Pick<CustomerReturn, "status"> }> {
  return ret.type !== "web" ? fail("Only a web return needs approval.") : (move(ret, "requested", "approved") ?? { ok: true, patch: { status: "approved" } });
}

/** Declines a request; the reason is required and the pieces become returnable again. */
export function decline(order: Pick<ReturnOrder, "lines">, ret: CustomerReturn, reason: string): Step<{ patch: Pick<CustomerReturn, "status" | "declineReason"> } & OrderPatch> {
  const why = reason.trim();
  if (!why) return fail("Say why the return is declined.");
  const bad = ret.type !== "web" ? fail("Only a web return can be declined.") : move(ret, "requested", "declined");
  if (bad) return bad;
  const claimed = qtyBySku(ret.lines);
  if (order.lines.some((l) => l.returnedQty < (claimed.get(l.skuId) ?? 0))) return fail("This return's pieces are no longer claimed on the order.");
  const lines = order.lines.map((l) => ({ ...l, returnedQty: l.returnedQty - (claimed.get(l.skuId) ?? 0) }));
  return { ok: true, patch: { status: "declined", declineReason: why }, orderPatch: { lines } };
}

/** The customer has sent the pieces back. */
export function markInTransit(ret: CustomerReturn): Step<{ patch: Pick<CustomerReturn, "status"> }> {
  return move(ret, "approved", "marked in transit") ?? { ok: true, patch: { status: "in-transit" } };
}

/** Pieces arrive: sale-return movements into awaiting-inspection, owner co-in, in the returns bin when the place has one. */
function arrive(ret: CustomerReturn, customer: Customer, ctx: ReturnCtx, binId: string | undefined): Moves {
  const movements = ret.lines.map((l) =>
    saleReturnIn({ skuId: l.skuId, locationId: ret.locationId, ownerId: WEB_OWNER_ID, qty: l.qty, at: ctx.at, by: ctx.by, refType: RETURN_REF, refId: ret.id, ...(binId ? { binId } : {}) }),
  );
  const m = buildMessage("return-received", customer, { at: ctx.at, refType: RETURN_REF, refId: ret.id, orderNumber: ret.orderNumber });
  return { movements, messages: m ? [m] : [] };
}

export function receive(
  ret: CustomerReturn,
  customer: Customer,
  ctx: ReturnCtx,
  returnsBinId?: string,
): Step<Moves & { patch: Pick<CustomerReturn, "status"> & Partial<Pick<CustomerReturn, "binId">> }> {
  const bad = ret.type === "store" ? fail("A store return is received when it is taken.") : move(ret, "in-transit", "received");
  if (bad) return bad;
  return { ok: true, ...arrive(ret, customer, ctx, returnsBinId), patch: { status: "received", ...(returnsBinId ? { binId: returnsBinId } : {}) } };
}

/** A return at the counter: received at once, at the store, for a sale of that store. */
export function startStoreReturn(
  order: ReturnOrder,
  i: { id: string; lines: readonly ReturnLine[]; storeId: string; returnsBinId?: string },
  customer: Customer,
  ctx: ReturnCtx,
): Step<{ ret: CustomerReturn } & OrderPatch & Moves> {
  const c = claim(order, i.lines);
  if (!c.ok) return c;
  const ret = { ...record(order, { id: i.id, type: "store", status: "received", lines: c.lines, locationId: i.storeId }), ...(i.returnsBinId ? { binId: i.returnsBinId } : {}) };
  return { ok: true, ret, orderPatch: c.orderPatch, ...arrive(ret, customer, ctx, i.returnsBinId) };
}

/** Every piece gets a result: ready, rework or rejected. Totals per SKU must equal what was received. */
export function inspect(ret: CustomerReturn, results: readonly Inspection[], ctx: ReturnCtx): Step<{ patch: Pick<CustomerReturn, "status" | "inspection">; movements: NewMovement[] }> {
  const bad = move(ret, "received", "inspected");
  if (bad) return bad;
  const received = qtyBySku(ret.lines);
  const seen = new Set<string>();
  const movements: NewMovement[] = [];
  for (const r of results) {
    if (!received.has(r.skuId)) return fail(`${r.skuId} is not part of this return.`);
    if (seen.has(r.skuId)) return fail(`${r.skuId} is listed twice.`);
    seen.add(r.skuId);
    const parts = { ready: r.ready, rework: r.rework, rejected: r.rejected };
    if (Object.values(parts).some((n) => !Number.isInteger(n) || n < 0)) return fail("Use whole pieces, zero or more.");
    if (r.ready + r.rework + r.rejected !== received.get(r.skuId)) return fail(`Inspect all ${received.get(r.skuId)} pieces of ${r.skuId}.`);
    // Pieces that are not ready keep what the customer said about this SKU.
    const why = `Customer return: ${[...new Set(ret.lines.filter((l) => l.skuId === r.skuId).map((l) => RETURN_REASON_LABELS[l.reason]))].join(", ")}`;
    for (const [to, qty] of Object.entries(parts) as ["ready" | "rework" | "rejected", number][]) {
      if (qty > 0)
        movements.push(
          ...stateChange({ skuId: r.skuId, locationId: ret.locationId, ownerId: WEB_OWNER_ID, at: ctx.at, by: ctx.by, refType: RETURN_REF, refId: ret.id, from: "awaiting-inspection", to, qty, ...(to === "ready" ? {} : { reason: why }), ...(ret.binId ? { binId: ret.binId } : {}) }),
        );
    }
  }
  for (const sku of received.keys()) if (!seen.has(sku)) return fail(`Inspect ${sku} too.`);
  return { ok: true, patch: { status: "inspected", inspection: results.map((r) => ({ ...r })) }, movements };
}

export type CreditNoteLine = { skuId: string; hsn: string; description: string; qty: number; unitPrice: number };

/**
 * Refund after inspection: store credit for the paid value of the returned pieces (cash and credit paid, pro rata when points were
 * used; no fee), credit-note lines for the original invoice, points reversed and restored, and the refund message.
 * Order value is the sum of its lines at unit price. `earlier` are the order's other returns; the share is cumulative and rounded once.
 * An RTO goes the same way: its lines come back whole, so their whole paid value is refunded.
 */
export function refund(
  order: ReturnOrder,
  ret: CustomerReturn,
  i: { earlier: readonly CustomerReturn[]; points: readonly PointEntry[]; customer: Customer; sku: (skuId: string) => { hsn: string; description: string } | undefined },
  ctx: ReturnCtx,
): Step<{
  patch: Pick<CustomerReturn, "status" | "refund">;
  amount: number;
  creditNoteLines: CreditNoteLine[];
  creditEntry: CreditEntry | null;
  pointEntries: PointEntry[];
  messages: Message[];
}> {
  const bad = move(ret, "inspected", "refunded");
  if (bad) return bad;
  const price = (skuId: string) => order.lines.find((l) => l.skuId === skuId)?.unitPrice;
  const creditNoteLines: CreditNoteLine[] = [];
  for (const [skuId, qty] of qtyBySku(ret.lines)) {
    const unitPrice = price(skuId);
    const info = i.sku(skuId);
    if (unitPrice === undefined) return fail(`${skuId} is not on the order.`);
    if (!info) return fail(`${skuId} is not a known item.`);
    creditNoteLines.push({ skuId, ...info, qty, unitPrice });
  }
  const value = r2(creditNoteLines.reduce((s, l) => s + l.qty * l.unitPrice, 0));
  const orderValue = order.lines.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const before = r2(i.earlier.filter((e) => e.orderId === order.id && e.id !== ret.id && e.status === "refunded").reduce((s, e) => s + (e.refund?.value ?? 0), 0));
  const paid = order.payment.amount + order.payment.storeCredit;
  const upTo = (v: number) => r2(paid * (orderValue > 0 ? Math.min(1, v / orderValue) : 0));
  const amount = r2(upTo(before + value) - upTo(before));
  const credit = amount > 0 ? issue(order.customerId, amount, ret.id, ctx.today) : null;
  if (credit && !credit.ok) return credit;
  // Points count what was cancelled too, or a return after a cancel gives back too few; the money share above does not (E38.16 R4).
  const cancelled = order.lines.reduce((s, l) => s + l.cancelledQty * l.unitPrice, 0);
  const pointEntries = forReturn(i.points, { customerId: order.customerId, orderRef: order.number, orderValue, returnedValue: value, previouslyReturnedValue: r2(before + cancelled), at: ctx.today });
  const m = amount > 0 ? buildMessage("refund-issued", i.customer, { at: ctx.at, refType: RETURN_REF, refId: ret.id, orderNumber: order.number, amount }) : null;
  return { ok: true, patch: { status: "refunded", refund: { value, amount } }, amount, creditNoteLines, creditEntry: credit?.ok ? credit.entry : null, pointEntries, messages: m ? [m] : [] };
}

export type ExchangeDraft = {
  customerId: string;
  exchangeOfReturnId: string;
  lines: { skuId: string; qty: number; unitPrice: number }[];
  total: number;
  /** Paid from store credit first. */
  storeCredit: number;
  /** The rest, by a demo payment; null when the credit covers it. */
  payNow: { method: (typeof PAYMENT_METHODS)[number]; amount: number } | null;
};

/** After the refund: a draft for a new order of chosen SKUs. Data shape and checks only; no order is created here. */
export function planExchange(
  ret: CustomerReturn,
  credit: readonly CreditEntry[],
  i: { items: readonly { skuId: string; qty: number; unitPrice: number }[]; method?: (typeof PAYMENT_METHODS)[number] },
): Step<{ draft: ExchangeDraft }> {
  if (ret.status !== "refunded") return fail("An exchange can start once the refund is issued.");
  if (i.items.length === 0) return fail("Choose what to exchange for.");
  for (const l of i.items) if (!Number.isInteger(l.qty) || l.qty <= 0 || !(l.unitPrice >= 0)) return fail("Use a whole number of pieces above zero and a price.");
  const total = r2(i.items.reduce((s, l) => s + l.qty * l.unitPrice, 0));
  const storeCredit = r2(Math.min(total, creditBalance(credit, ret.customerId)));
  const rest = r2(total - storeCredit);
  if (rest > 0 && !i.method) return fail("Choose how to pay the rest.");
  return {
    ok: true,
    draft: {
      customerId: ret.customerId,
      exchangeOfReturnId: ret.id,
      lines: i.items.map((l) => ({ ...l })),
      total,
      storeCredit,
      payNow: rest > 0 ? { method: i.method!, amount: rest } : null,
    },
  };
}
