"use client";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { openInvoices, owedMinor } from "@enzi/domain/finance/receivables";
import { toMinor } from "@enzi/domain/finance/money";
import { historyEntry } from "@enzi/domain/procurement/requisition";
import { skusOf } from "@enzi/domain/product/style";
import { BusinessOrderSchema, cancelRest, newBusinessOrder, planDelivery, planReturn, type BusinessOrder } from "@enzi/domain/sales/business-order";
import type { StateAbbr } from "@enzi/domain/sales/gst";
import { reserve, reserveWaiting, type OrderStep } from "@enzi/domain/sales/order";
import { pickList } from "@enzi/domain/sales/shipment";
import type { Movement, NewMovement } from "@enzi/domain/stock/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { useSession } from "@/src/data/session";
import { creditAndFree, receiptRepo } from "@/src/modules/money/receivables/data";
import { ledgerRepo, MOVEMENTS_KEY } from "@/src/modules/stock/ledger/data";
import { skuLabel, styleRepo } from "@/src/modules/stock/styles/data";
import { businessRepo } from "../business-customers/data";
import { inLine, type Outcome } from "../orders/data";
import { addDays } from "../reports/aggregate";
import { CREDIT_NOTES_KEY, creditNoteProblem, creditNoteRepo, issueCreditNote, issueTaxInvoice, previewInvoice, TAX_INVOICES_KEY, taxInvoiceRepo, type InvoiceSource, type StoredInvoice } from "../tax-invoices/data";

export const businessOrderRepo = createLocalRepository<BusinessOrder>({
  name: "business-orders",
  schema: BusinessOrderSchema,
  seed: [],
  version: 1,
  idPrefix: "bo",
});
export const businessOrderHooks = createEntityHooks("business-orders", businessOrderRepo);

export const ALL = { pageSize: 10_000 } as const;
const EVERYTHING = { pageSize: Number.MAX_SAFE_INTEGER };

export type NewBusinessOrder = { customerId: string; poRef: string; lines: { skuId: string; qty: number; unitPrice: number }[] };
export type BusinessOrderOp = { kind: "cancel"; cancels: { line: number; qty: number }[] } | { kind: "reserve" };

const fail = (error: string): Outcome => ({ ok: false, error });
const stockNow = async () => (await ledgerRepo.list(EVERYTHING)).items as Movement[];
const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;
const total = (lines: BusinessOrder["lines"], key: "qty" | "reservedQty" | "cancelledQty") => lines.reduce((s, l) => s + l[key], 0);

/** Moves the stock; returns the ledger's reason when it refuses, and then nothing else may be written. */
async function move(movements: NewMovement[]): Promise<string | undefined> {
  if (movements.length === 0) return undefined;
  try {
    await ledgerRepo.append(movements);
    return undefined;
  } catch (e) {
    const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
    return (errors ? Object.values(errors).flat()[0] : undefined) ?? "The stock could not be moved.";
  }
}

function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(["business-orders", MOVEMENTS_KEY, TAX_INVOICES_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

/** Takes an order: check, set stock aside, move the ledger, save the order. In the web order queue, so both never take the same piece. */
export function useCreateBusinessOrder() {
  const { user } = useSession();
  const refresh = useRefresh();

  const run = async (input: NewBusinessOrder): Promise<Outcome> => {
    const [customer, styles, orders, stock] = await Promise.all([businessRepo.get(input.customerId), styleRepo.list(EVERYTHING), businessOrderRepo.list(EVERYTHING), stockNow()]);
    if (!customer) return fail("Choose a business customer.");
    const skus = new Set(styles.items.flatMap((s) => skusOf(s).map((k) => k.id)));
    if (input.lines.some((l) => !skus.has(l.skuId))) return fail("Choose a style, colour and size for every line.");
    const at = new Date().toISOString();
    const id = `bo-${globalThis.crypto.randomUUID()}`;
    const number = `BO-${String(Math.max(0, ...orders.items.map((o) => Number(o.number.slice(3)))) + 1).padStart(6, "0")}`;
    const made = newBusinessOrder({ customer, lines: input.lines, poRef: input.poRef }, { user, at, id, number });
    if (!made.ok) return made;
    const reserved = reserve(made.order, stock, { at, by: user.name });
    if (!reserved.ok) return reserved;
    const { lines } = reserved.patch;
    const history = [...made.order.history, historyEntry({ user, at }, `Set aside ${total(lines, "reservedQty")} of ${pieces(total(lines, "qty"))}.`)];
    const order = { ...made.order, lines, history };
    const valid = BusinessOrderSchema.safeParse(order);
    if (!valid.success) return fail(valid.error.issues[0]!.message);
    const refused = await move(reserved.movements);
    if (refused) return fail(refused);
    const { id: _id, createdAt: _c, updatedAt: _u, ...row } = order;
    await businessOrderRepo.createWithId(id, row);
    await refresh();
    return { ok: true, id };
  };
  return (input: NewBusinessOrder) => inLine(() => run(input));
}

/** The invoice already made for the delivery this order saves next: there is one only after a save that stopped half way. */
const unfinished = (order: BusinessOrder, invoices: readonly StoredInvoice[]) =>
  invoices.find((i) => i.refType === "business-delivery" && i.refId === `${order.number}-${order.deliveries.length + 1}`);

/** Cancel pieces, or set stock aside for the waiting lines, of the stored order; the ledger moves first. */
export function useBusinessOrderAction() {
  const { user } = useSession();
  const refresh = useRefresh();

  const run = async (id: string, op: BusinessOrderOp): Promise<Outcome> => {
    const order = await businessOrderRepo.get(id);
    if (!order) return fail("We could not find this order.");
    if (op.kind === "reserve" && !can(user, "order.fulfil")) return fail("Only the founder and the warehouse can set stock aside.");
    if (op.kind === "cancel") {
      const issued = unfinished(order, (await taxInvoiceRepo.list(EVERYTHING)).items);
      if (issued) return fail(`Invoice ${issued.number} is made but its delivery is not finished, so press Deliver to finish it before cancelling pieces.`);
    }
    const at = new Date().toISOString();
    const stock = await stockNow();
    const step: OrderStep = op.kind === "cancel" ? cancelRest(order, op.cancels, stock, { user, at }) : reserveWaiting(order, stock, { at, by: user.name });
    if (!step.ok) return step;
    if (op.kind === "reserve" && step.movements.length === 0) return fail("There is no stock to set aside yet.");
    const { lines } = step.patch;
    const key = op.kind === "cancel" ? "cancelledQty" : "reservedQty";
    const count = pieces(total(lines, key) - total(order.lines, key));
    const refused = await move(step.movements);
    if (refused) return fail(refused);
    const text = op.kind === "cancel" ? `Cancelled ${count}.` : `Set aside ${count}.`;
    await businessOrderRepo.update(id, { lines, history: [...order.history, historyEntry({ user, at }, text)] });
    await refresh();
    return { ok: true, id };
  };
  return (id: string, op: BusinessOrderOp) => inLine(() => run(id, op));
}

export type DeliveryInput = { lines: { skuId: string; qty: number }[]; ewb: { vehicleNo: string; distanceKm: string; ewbNo: string }; overLimitReason: string };
export type DeliveryResult = { ok: true; invoiceId: string } | { ok: false; error: string };

/** What delivering these pieces now would mean, all read fresh: the invoice, its total with GST, what the customer owes without it,
 *  and the bins. Writes nothing. An invoice left by a save that stopped half way is taken up again. */
export async function readDelivery(orderId: string, lines: DeliveryInput["lines"], at: string) {
  const order = await businessOrderRepo.get(orderId);
  if (!order) return "We could not find this order.";
  const [customer, styles, ledger, invoices, notes, receipts] = await Promise.all([
    businessRepo.get(order.customerId),
    styleRepo.list(EVERYTHING),
    stockNow(),
    taxInvoiceRepo.list(EVERYTHING),
    creditNoteRepo.list(EVERYTHING),
    receiptRepo.list(EVERYTHING),
  ]);
  if (!customer) return "We could not find the customer of this order.";
  const refId = `${order.number}-${order.deliveries.length + 1}`;
  const issued = unfinished(order, invoices.items);
  const date = issued?.date ?? localToday(new Date(at));
  const hsn = new Map(styles.items.flatMap((s) => skusOf(s).map((k) => [k.id, s.hsn] as const)));
  const addressOf = (p: typeof customer.billing) => `${p.line}, ${p.city} ${p.pin}`;
  const billedTo = addressOf(customer.billing);
  const deliveredTo = addressOf(customer.delivery);
  const source: InvoiceSource = {
    series: "B",
    locationId: "loc-bhiwandi",
    date,
    recipient: {
      name: customer.name,
      ...(customer.gstin ? { gstin: customer.gstin } : {}),
      address: billedTo,
    },
    ...(deliveredTo !== billedTo ? { deliveredTo } : {}),
    placeOfSupplyState: customer.delivery.stateCode as StateAbbr,
    lines: lines.map((l) => ({
      skuId: l.skuId,
      hsn: hsn.get(l.skuId) ?? "",
      description: skuLabel(l.skuId, styles.items),
      qty: l.qty,
      unitPrice: order.lines.find((x) => x.skuId === l.skuId)?.unitPrice ?? 0,
    })),
    netPrices: true,
    refType: "business-delivery",
    refId,
    customerId: customer.id,
    dueOn: addDays(date, customer.termsDays),
  };
  const preview = await previewInvoice(source);
  const totalMinor = "totals" in preview ? toMinor(preview.totals.total, "INR") : 0;
  let error = "error" in preview ? preview.error : undefined;
  const same = (rows: readonly { skuId: string; qty: number }[]) => JSON.stringify(rows.map((l) => `${l.skuId}:${l.qty}`).sort());
  if (issued && same(issued.lines) !== same(lines)) {
    error = `Invoice ${issued.number} is already made for ${issued.lines.map((l) => `${l.qty} × ${l.description}`).join(", ")}; deliver exactly that to finish it.`;
  }
  const open = openInvoices(invoices.items, notes.items, receipts.items, localToday(new Date(at)));
  const owed = owedMinor(customer.id, open, receipts.items) - (issued ? totalMinor : 0);
  return { order, customer, ledger, source, totalMinor, owedMinor: owed, picks: pickList(order, lines, ledger), error };
}

const delivering = new Map<string, Promise<DeliveryResult>>(); // a double click joins the first request

/** Delivers: plan, tax invoice (one per delivery id), stock ledger, order. In the order queue, so a stopped save is finished by saving again. */
export function useDeliver() {
  const { user } = useSession();
  const refresh = useRefresh();

  const run = async (orderId: string, input: DeliveryInput): Promise<DeliveryResult> => {
    const at = new Date().toISOString();
    const now = await readDelivery(orderId, input.lines, at);
    if (typeof now === "string") return { ok: false, error: now };
    const { order, customer, ledger, totalMinor, owedMinor: owed } = now;
    const plan = planDelivery(order, input.lines, { ledger, customer, owedMinor: owed, totalMinor, ewb: input.ewb, overLimitReason: input.overLimitReason, at, by: user });
    if (!plan.ok) return plan;
    if (now.error) return { ok: false, error: now.error };
    const invoice = await issueTaxInvoice(now.source);
    const refused = await move(plan.movements);
    if (refused) return { ok: false, error: refused };
    const delivery = { ...plan.delivery, on: invoice.date, invoiceId: invoice.id };
    await businessOrderRepo.update(orderId, { ...plan.patch, deliveries: [...order.deliveries, delivery] });
    await refresh();
    return { ok: true, invoiceId: invoice.id };
  };
  return (orderId: string, input: DeliveryInput): Promise<DeliveryResult> => {
    const key = JSON.stringify([orderId, input]);
    const running = delivering.get(key);
    if (running) return running;
    const result = inLine(() => run(orderId, input)).finally(() => delivering.delete(key));
    delivering.set(key, result);
    return result;
  };
}

export type ReturnInput = { lines: { skuId: string; qty: number; good: boolean }[]; note: string };
export type ReturnResult = { ok: true; number: string; total: number } | { ok: false; error: string };

const returning = new Map<string, Promise<ReturnResult>>(); // a double click joins the first request

/** Goods back: plan, credit note (receipts freed), stock ledger, order. In the order queue, so a stopped save is finished by saving again. */
export function useGoodsBack() {
  const { user } = useSession();
  const refresh = useRefresh();
  const qc = useQueryClient();

  const run = async (orderId: string, deliveryId: string, input: ReturnInput): Promise<ReturnResult> => {
    const at = new Date().toISOString();
    const order = await businessOrderRepo.get(orderId);
    if (!order) return { ok: false, error: "We could not find this order." };
    const plan = planReturn(order, deliveryId, input.lines, input.note, { ledger: await stockNow(), at, by: user });
    if (!plan.ok) return plan;
    const delivery = order.deliveries.find((d) => d.id === deliveryId)!;
    const invoice = await taxInvoiceRepo.get(delivery.invoiceId);
    if (!invoice) return { ok: false, error: "We could not find the tax invoice of this delivery." };

    // A note of this invoice that no return names is from a save that stopped half way; it is taken up again.
    const named = new Set(order.deliveries.flatMap((d) => d.returns.map((r) => r.creditNoteId)));
    const made = (await creditNoteRepo.list(EVERYTHING)).items.find((n) => n.originalInvoiceNumber === invoice.number && !named.has(n.id));
    const same = (rows: readonly { skuId: string; qty: number }[]) => JSON.stringify(rows.map((l) => `${l.skuId}:${l.qty}`).sort());
    if (made && same(made.lines) !== same(input.lines)) {
      return { ok: false, error: `Credit note ${made.number} is already made for ${made.lines.map((l) => `${l.qty} × ${l.description}`).join(", ")}; take back exactly that to finish it.` };
    }
    const today = localToday(new Date(at));
    const problem = made ? undefined : await creditNoteProblem(invoice.id, input.lines, today);
    if (problem) return { ok: false, error: problem };

    const credit = input.lines.map((l) => {
      const was = invoice.lines.find((x) => x.skuId === l.skuId)!;
      const unitPrice = order.lines.find((x) => x.skuId === l.skuId)!.unitPrice;
      return { skuId: l.skuId, hsn: was.hsn, description: was.description, qty: l.qty, unitPrice };
    });
    const credited = await creditAndFree(invoice.id, made, () => issueCreditNote(invoice, credit, today));
    if (!credited.ok) return credited;
    const { note } = credited;
    const refused = await move(plan.movements);
    if (refused) return { ok: false, error: refused };
    const ret = { ...plan.ret, on: note.date, creditNoteId: note.id };
    await businessOrderRepo.update(orderId, { ...plan.patch, deliveries: order.deliveries.map((d) => (d.id === deliveryId ? { ...d, returns: [...d.returns, ret] } : d)) });
    await Promise.all([refresh(), ...["money-customer-receipts", CREDIT_NOTES_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] }))]);
    return { ok: true, number: note.number, total: note.totals.total };
  };
  return (orderId: string, deliveryId: string, input: ReturnInput): Promise<ReturnResult> => {
    const key = JSON.stringify([orderId, deliveryId, input]);
    const running = returning.get(key);
    if (running) return running;
    const result = inLine(() => run(orderId, deliveryId, input)).finally(() => returning.delete(key));
    returning.set(key, result);
    return result;
  };
}
