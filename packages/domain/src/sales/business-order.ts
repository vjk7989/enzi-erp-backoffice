import { z } from "zod";
import { can } from "../access";
import { isMoney } from "../finance/money";
import { HistoryEntrySchema, historyEntry, recordFields, type Ctx } from "../procurement/requisition";
import type { Movement } from "../stock/ledger";
import { EwbSchema } from "../warehouse/transfer-doc";
import type { BusinessCustomer } from "./business";
import { cancelLines, OrderLineSchema, type OrderLine, type OrderStep } from "./order";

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
