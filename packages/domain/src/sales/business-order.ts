import { z } from "zod";
import { can } from "../access";
import { localToday } from "../dates";
import { fromMinor, isMoney, toMinor } from "../finance/money";
import { advanceMoney } from "../finance/supplier-advance";
import { HistoryEntrySchema, historyEntry, recordFields, type Actor, type Ctx } from "../procurement/requisition";
import { saleOut, stateChange, validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";
import { ewbMissing, ewbProblem, EwbSchema, TRANSFER_DOC_THRESHOLD } from "../warehouse/transfer-doc";
import type { BusinessCustomer } from "./business";
import { cancelLines, ORDER_REF, OrderLineSchema, WEB_LOCATION_ID, WEB_OWNER_ID, type OrderLine, type OrderStep } from "./order";
import { pickList } from "./shipment";

const PieceSchema = z.object({ skuId: z.string().min(1), qty: z.number().int().positive() });

/** One delivery is one stock movement set and one tax invoice (R6); its returns are credit notes (R15). */
export const DeliverySchema = z.object({
  id: z.string().min(1),
  on: z.string(),
  lines: z.array(PieceSchema).min(1),
  invoiceId: z.string().min(1),
  ewb: EwbSchema.optional(),
  overLimitReason: z.string().optional(),
  returns: z.array(z.object({ id: z.string().min(1), on: z.string(), lines: z.array(PieceSchema.extend({ good: z.boolean() })).min(1), creditNoteId: z.string().min(1) })),
});
export type Delivery = z.infer<typeof DeliverySchema>;

/** An order on credit. `unitPrice` is without GST; `shippedQty` is what was delivered. Its stock rows use the reference "sales-order" + its id while set aside. */
export const BusinessOrderSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^BO-\d{6}$/),
  customerId: z.string().min(1),
  poRef: z.string().min(1).optional(),
  lines: z.array(OrderLineSchema).min(1),
  deliveries: z.array(DeliverySchema),
  history: z.array(HistoryEntrySchema),
});
export type BusinessOrder = z.infer<typeof BusinessOrderSchema>;

/** open, part delivered, delivered, cancelled; from the line quantities only. */
export function businessOrderStatus(o: Pick<BusinessOrder, "lines">): "open" | "part-delivered" | "delivered" | "cancelled" {
  if (o.lines.every((l) => l.cancelledQty >= l.qty)) return "cancelled";
  if (o.lines.every((l) => l.qty - l.cancelledQty - l.shippedQty <= 0)) return "delivered";
  return o.lines.some((l) => l.shippedQty > 0) ? "part-delivered" : "open";
}

/** A checked order, or a sentence: no right, customer switched off, no lines, same SKU twice, pieces not whole or below 1, price not above zero in paise (R4). */
export function newBusinessOrder(
  i: { customer: Pick<BusinessCustomer, "id" | "name" | "active">; lines: readonly { skuId: string; qty: number; unitPrice: number }[]; poRef?: string },
  ctx: Ctx & { id: string; number: string },
): { ok: true; order: BusinessOrder } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!can(ctx.user, "order.create")) return fail("Only the founder and customer service can take an order.");
  if (!i.customer.active) return fail(`${i.customer.name} is switched off, so it cannot take new orders.`);
  if (i.lines.length === 0) return fail("Add at least one line.");
  const seen = new Set<string>();
  const lines: OrderLine[] = [];
  for (const l of i.lines) {
    if (seen.has(l.skuId)) return fail("The same style, colour and size is on two lines; put the pieces on one line.");
    seen.add(l.skuId);
    if (!Number.isInteger(l.qty) || l.qty < 1) return fail("Enter a whole number of pieces, 1 or more, on every line.");
    const price = l.unitPrice;
    if (!isMoney(price)) return fail("Enter a price without GST above zero, in rupees and paise, on every line.");
    lines.push({ skuId: l.skuId, qty: l.qty, unitPrice: price, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 });
  }
  const poRef = i.poRef?.trim();
  const order: BusinessOrder = {
    id: ctx.id,
    createdAt: ctx.at,
    updatedAt: ctx.at,
    number: ctx.number,
    customerId: i.customer.id,
    ...(poRef ? { poRef } : {}),
    lines,
    deliveries: [],
    history: [historyEntry(ctx, "Took the order.")],
  };
  return { ok: true, order };
}

/** Cancels pieces not yet delivered, also on a line that was delivered in part: cancelLines refuses those, so it gets the lines without their
 *  delivered pieces, and the result is put back on the real lines. */
export function cancelRest(order: Pick<BusinessOrder, "id" | "lines">, cancels: readonly { line: number; qty: number }[], ledger: readonly Movement[], ctx: Ctx): OrderStep {
  if (!can(ctx.user, "order.change")) return { ok: false, error: "Only the founder and customer service can cancel pieces." };
  const undelivered = order.lines.map((l) => ({ ...l, qty: l.qty - l.shippedQty, shippedQty: 0 }));
  const step = cancelLines({ id: order.id, lines: undelivered }, cancels, ledger, { at: ctx.at, by: ctx.user.name });
  if (!step.ok) return step;
  const lines = step.patch.lines.map((l, i) => ({ ...l, qty: order.lines[i]!.qty, shippedQty: order.lines[i]!.shippedQty }));
  return { ...step, patch: { lines } };
}

/** The stock rows of the pieces that left; `refId` is the delivery id, so each delivery has its own cost posting. */
const DELIVERY_REF = "business-delivery";

/** Undefined within the limit, else by how much it is over (R9). `limit` is in rupees as stored on the customer; the rest is in paise. */
export function overLimitMinor(limit: number, owedMinor: number, totalMinor: number): number | undefined {
  const over = owedMinor + totalMinor - toMinor(limit, "INR");
  return over > 0 ? over : undefined;
}

/** Everything one delivery writes, or a sentence. Pure. The invoice id is added once the invoice is made. A ledger that already
 *  has this delivery's pieces (a save that stopped half way) gets no second movement. */
export function planDelivery(
  order: Pick<BusinessOrder, "id" | "number" | "lines" | "deliveries" | "history">,
  lines: readonly { skuId: string; qty: number }[],
  c: {
    ledger: readonly Movement[];
    customer: Pick<BusinessCustomer, "name" | "creditLimit">;
    owedMinor: number;
    /** This invoice with GST. */
    totalMinor: number;
    ewb: Parameters<typeof ewbProblem>[0];
    overLimitReason?: string;
    at: string;
    by: Actor;
  },
): { ok: true; delivery: Omit<Delivery, "invoiceId">; patch: Pick<BusinessOrder, "lines" | "history">; movements: NewMovement[] } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!can(c.by, "order.fulfil")) return fail("Only the founder and the warehouse can deliver.");

  if (lines.length === 0) return fail("Enter the pieces to deliver.");
  const next = order.lines.map((l) => ({ ...l }));
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.skuId)) return fail("The same style, colour and size is listed twice.");
    seen.add(l.skuId);
    const line = next.find((x) => x.skuId === l.skuId);
    if (!line) return fail("Deliver only what is on the order.");
    if (!Number.isInteger(l.qty) || l.qty < 1) return fail("Deliver a whole number of pieces, 1 or more.");
    if (l.qty > line.reservedQty) return fail(`Only ${line.reservedQty} pieces are set aside on one of the lines, so ${l.qty} cannot be delivered.`);
    if (!isMoney(line.unitPrice)) return fail("Every line needs a price without GST above zero.");
    line.reservedQty -= l.qty;
    line.shippedQty += l.qty;
  }

  const checked = ewbProblem(c.ewb);
  if (!checked.ok) return fail(checked.error);
  const large = c.totalMinor > toMinor(TRANSFER_DOC_THRESHOLD, "INR");
  if (large && ewbMissing(checked.ewb).length > 0) return fail("This delivery is over ₹50,000 with GST, so enter the vehicle number, distance and e-way bill number.");

  const over = overLimitMinor(c.customer.creditLimit, c.owedMinor, c.totalMinor);
  const reason = c.overLimitReason?.trim();
  const overText = over === undefined ? "" : advanceMoney(fromMinor(over, "INR"), "INR");
  if (over !== undefined) {
    const founder = can(c.by, "policy.manage");
    if (!founder) return fail(`This delivery is ${overText} over the credit limit of ${c.customer.name}. Record a payment, deliver less, or ask the founder.`);
    if (!reason) return fail(`This delivery is ${overText} over the credit limit of ${c.customer.name}; give a reason to go on.`);
  }

  const id = `${order.number}-${order.deliveries.length + 1}`;
  let movements: NewMovement[] = [];
  if (!c.ledger.some((m) => m.refType === DELIVERY_REF && m.refId === id)) {
    const picks = pickList(order, lines, c.ledger);
    if (!picks) return fail("The pieces set aside are not there to take.");
    movements = picks.flatMap((p) => {
      const place = { skuId: p.skuId, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, at: c.at, by: c.by.name, qty: p.qty, ...(p.binId ? { binId: p.binId } : {}), ...(p.lotId ? { lotId: p.lotId } : {}) };
      return [...stateChange({ ...place, refType: ORDER_REF, refId: order.id, from: "reserved", to: "ready" }), saleOut({ ...place, state: "ready", refType: DELIVERY_REF, refId: id })];
    });
    const problems = validateMovementBatch(c.ledger, movements);
    if (problems.length > 0) return fail(problems.join(" "));
  }

  const count = lines.reduce((s, l) => s + l.qty, 0);
  const text = `Delivered ${count} ${count === 1 ? "piece" : "pieces"} (${id}).${over === undefined ? "" : ` Went ${overText} over the credit limit: ${reason}`}`;
  return {
    ok: true,
    delivery: {
      id,
      on: localToday(new Date(c.at)),
      lines: lines.map((l) => ({ skuId: l.skuId, qty: l.qty })),
      ...(Object.keys(checked.ewb).length > 0 ? { ewb: checked.ewb } : {}),
      ...(over === undefined ? {} : { overLimitReason: reason }),
      returns: [],
    },
    patch: { lines: next, history: [...order.history, historyEntry({ user: c.by, at: c.at }, text)] },
    movements,
  };
}
