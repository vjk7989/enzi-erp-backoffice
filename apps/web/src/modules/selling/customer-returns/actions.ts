"use client";

import { ValidationError } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { skusOf } from "@enzi/domain/product/style";
import { approve, decline, inspect, markInTransit, planExchange, receive, refund, requestReturn, startLost, startRto, type Inspection, type ReturnLine, type ReturnOrder } from "@enzi/domain/sales/customer-return";
import type { Order, PAYMENT_METHODS } from "@enzi/domain/sales/order";
import { priceFor } from "@enzi/domain/sales/pricing";
import { markLost, receiveRto, type Shipment } from "@enzi/domain/sales/shipment";
import { useQueryClient } from "@tanstack/react-query";
import { useSession, type SessionUser } from "@/src/data/session";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { skuLabel, styleRepo } from "@/src/modules/stock/styles/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { messageRepo } from "../messages/data";
import { inLine, orderRepo, useCreateOrder } from "../orders/data";
import { shipmentRepo } from "../shipments/repo";
import { creditNoteProblem, issueCreditNote, taxInvoiceRepo } from "../tax-invoices/data";
import { ALL, serialised } from "../till/data";
import { customerReturnRepo, nextReturnNumber, type ReturnRow } from "./data";

export type ReturnOp =
  | { kind: "request"; orderId: string; lines: ReturnLine[] }
  | { kind: "approve"; id: string }
  | { kind: "decline"; id: string; reason: string }
  | { kind: "in-transit"; id: string }
  | { kind: "receive"; id: string }
  | { kind: "inspect"; id: string; results: Inspection[] }
  | { kind: "refund"; id: string }
  | { kind: "rto"; shipmentId: string }
  | { kind: "lost"; shipmentId: string; reason: string };
export type ReturnOutcome = { ok: true; id: string; note?: string } | { ok: false; error: string };

const fail = (error: string) => ({ ok: false as const, error });
const NOT_ALLOWED = "You are not allowed to do that.";
const MANAGE = new Set<ReturnOp["kind"]>(["request", "approve", "decline", "in-transit", "refund"]);

/** Where web and RTO pieces arrive is Bhiwandi; a store user works only at their own place. */
export const mayWorkAt = (user: SessionUser, locationId: string) => user.role !== "store" || user.locationId === locationId;

/** The ledger's first reason when it refuses, nothing when it accepts. */
async function append(movements: Parameters<typeof ledgerRepo.append>[0]): Promise<string | undefined> {
  if (movements.length === 0) return undefined;
  try {
    await ledgerRepo.append(movements);
  } catch (e) {
    if (e instanceof ValidationError) return Object.values(e.fieldErrors).flat()[0] ?? "The stock ledger refused this.";
    throw e;
  }
}

const returnOrderOf = (o: Order): ReturnOrder => ({ id: o.id, number: o.number, customerId: o.customerId, lines: o.lines, payment: o.payment });

/** Pieces of each SKU delivered, and the day the first of them was. */
export function deliveredOf(shipments: readonly Shipment[]) {
  const qty = new Map<string, number>();
  const day = new Map<string, string>();
  for (const s of shipments.filter((x) => x.status === "delivered")) {
    const at = [...s.history].reverse().find((h) => h.text === "Delivered")?.at ?? s.updatedAt;
    const on = localToday(new Date(at));
    for (const l of s.lines) {
      qty.set(l.skuId, (qty.get(l.skuId) ?? 0) + l.qty);
      if (!day.has(l.skuId) || on < day.get(l.skuId)!) day.set(l.skuId, on);
    }
  }
  return { qty, day };
}

async function request(op: Extract<ReturnOp, { kind: "request" }>, ctx: { at: string; today: string; by: string }): Promise<ReturnOutcome> {
  const order = await orderRepo.get(op.orderId);
  if (!order) return fail("We can't find that order.");
  const delivered = deliveredOf((await shipmentRepo.list({ ...ALL, filters: { orderId: order.id } })).items);
  const days: string[] = [];
  for (const l of op.lines) {
    const d = delivered.day.get(l.skuId);
    if (!d) return fail(`${l.skuId} has not been delivered yet.`);
    days.push(d);
  }
  // Only delivered pieces can come back, less those already asked back. Lost and RTO returns claim pieces of other parcels, so they do not count.
  const returns = (await customerReturnRepo.list(ALL)).items;
  const asked = new Map<string, number>();
  for (const r of returns.filter((x) => x.orderId === order.id && x.type !== "rto" && x.type !== "lost" && x.status !== "declined")) {
    for (const l of r.lines) asked.set(l.skuId, (asked.get(l.skuId) ?? 0) + l.qty);
  }
  const seen = { ...returnOrderOf(order), lines: order.lines.map((l) => ({ ...l, shippedQty: delivered.qty.get(l.skuId) ?? 0, returnedQty: asked.get(l.skuId) ?? 0 })) };
  const id = `ret-${globalThis.crypto.randomUUID()}`;
  const res = requestReturn(seen, { id, lines: op.lines, deliveredOn: days.sort()[0] ?? ctx.today }, ctx);
  if (!res.ok) return res;
  const number = nextReturnNumber(returns.map((r) => r.number));
  const { id: _id, ...row } = res.ret;
  await customerReturnRepo.createWithId(id, { ...row, number });
  await orderRepo.update(order.id, { lines: order.lines.map((l, i) => ({ ...l, returnedQty: l.returnedQty + res.orderPatch.lines[i].returnedQty - seen.lines[i].returnedQty })) });
  return { ok: true, id };
}

async function receiveOne(ret: ReturnRow, ctx: { at: string; today: string; by: string }): Promise<ReturnOutcome> {
  const customer = await customerRepo.get(ret.customerId);
  if (!customer) return fail("We can't find this return's customer.");
  const res = receive(ret, customer, ctx);
  if (!res.ok) return res;
  const refused = await append(res.movements);
  if (refused) return fail(refused);
  await customerReturnRepo.update(ret.id, res.patch);
  for (const m of res.messages) await messageRepo.create(m);
  return { ok: true, id: ret.id };
}

/** The courier's parcel is back: the shipment is received, an RTO return is made and received at Bhiwandi. */
async function rto(shipmentId: string, user: SessionUser, ctx: { at: string; today: string; by: string }): Promise<ReturnOutcome> {
  const shipment = await shipmentRepo.get(shipmentId);
  if (!shipment) return fail("We can't find that shipment.");
  const order = await orderRepo.get(shipment.orderId);
  const customer = order && (await customerRepo.get(order.customerId));
  if (!order || !customer) return fail("We can't find this shipment's order or customer.");
  const earlier = (await customerReturnRepo.list(ALL)).items;
  if (earlier.some((r) => r.shipmentId === shipment.id)) return fail("This parcel already has a return.");
  const back = receiveRto(shipment, ctx);
  if (!back.ok) return fail(back.error);
  const id = `ret-${globalThis.crypto.randomUUID()}`;
  const started = startRto(returnOrderOf(order), { id, lines: shipment.lines.map((l) => ({ ...l, reason: "other" as const })) });
  if (!started.ok) return started;
  if (!mayWorkAt(user, started.ret.locationId)) return fail(NOT_ALLOWED);
  const arrived = receive(started.ret, customer, ctx);
  if (!arrived.ok) return arrived;
  const refused = await append(arrived.movements);
  if (refused) return fail(refused);
  await shipmentRepo.update(shipment.id, back.patch);
  await orderRepo.update(order.id, started.orderPatch);
  const { id: _id, ...row } = { ...started.ret, ...arrived.patch };
  await customerReturnRepo.createWithId(id, { ...row, number: nextReturnNumber(earlier.map((r) => r.number)), shipmentId: shipment.id });
  for (const m of arrived.messages) await messageRepo.create(m);
  return { ok: true, id };
}

/** The courier lost the parcel: the shipment is marked lost and a return waits for the refund. Nothing comes back, so no stock moves. */
async function lost(op: Extract<ReturnOp, { kind: "lost" }>, ctx: { at: string; by: string }): Promise<ReturnOutcome> {
  const shipment = await shipmentRepo.get(op.shipmentId);
  if (!shipment) return fail("We can't find that shipment.");
  const order = await orderRepo.get(shipment.orderId);
  if (!order) return fail("We can't find this shipment's order.");
  const earlier = (await customerReturnRepo.list(ALL)).items;
  if (earlier.some((r) => r.shipmentId === shipment.id)) return fail("This parcel already has a return.");
  const gone = markLost(shipment, op.reason, ctx);
  if (!gone.ok) return fail(gone.error);
  const id = `ret-${globalThis.crypto.randomUUID()}`;
  const started = startLost(returnOrderOf(order), { id, lines: shipment.lines.map((l) => ({ ...l, reason: "other" as const })) });
  if (!started.ok) return started;
  await shipmentRepo.update(shipment.id, gone.patch);
  await orderRepo.update(order.id, started.orderPatch);
  const { id: _id, ...row } = started.ret;
  await customerReturnRepo.createWithId(id, { ...row, number: nextReturnNumber(earlier.map((r) => r.number)), shipmentId: shipment.id });
  return { ok: true, id };
}

/** Store credit, a credit note on the invoice of the shipment that delivered the pieces, points and messages. Everything is checked before anything is written. */
async function refundOne(ret: ReturnRow, ctx: { at: string; today: string; by: string }): Promise<ReturnOutcome> {
  const [order, customer, styles, points, earlier, shipments] = await Promise.all([
    orderRepo.get(ret.orderId),
    customerRepo.get(ret.customerId),
    styleRepo.list(ALL),
    pointsRepo.list(ALL),
    customerReturnRepo.list(ALL),
    shipmentRepo.list({ ...ALL, filters: { orderId: ret.orderId } }),
  ]);
  if (!order || !customer) return fail("We can't find this return's order or customer.");
  const hsn = new Map(styles.items.flatMap((s) => skusOf(s).map((k) => [k.id, s.hsn] as const)));
  const paid = refund(
    returnOrderOf(order),
    ret,
    { earlier: earlier.items, points: points.items, customer, sku: (skuId) => (hsn.has(skuId) ? { hsn: hsn.get(skuId)!, description: skuLabel(skuId, styles.items) } : undefined) },
    ctx,
  );
  if (!paid.ok) return paid;

  let invoice;
  for (const s of shipments.items.filter((x) => x.invoiceId && (ret.shipmentId ? x.id === ret.shipmentId : x.status === "delivered"))) {
    const inv = await taxInvoiceRepo.get(s.invoiceId!);
    if (inv && !(await creditNoteProblem(inv.id, paid.creditNoteLines, ctx.today))) {
      invoice = inv;
      break;
    }
  }
  if (!invoice) return fail("No single invoice of this order has all these pieces left to credit.");

  await customerReturnRepo.update(ret.id, paid.patch);
  if (paid.creditEntry) await creditRepo.create(paid.creditEntry);
  for (const p of paid.pointEntries) await pointsRepo.create(p);
  for (const m of paid.messages) await messageRepo.create(m);
  const note = await issueCreditNote(invoice, paid.creditNoteLines, ctx.today);
  await customerReturnRepo.update(ret.id, { creditNoteId: note.id });
  return { ok: true, id: ret.id, note: `Refunded ₹${paid.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })} as store credit. Credit note ${note.number}.` };
}

async function run(op: ReturnOp, user: SessionUser, can: (a: string) => boolean): Promise<ReturnOutcome> {
  if (!can(op.kind === "lost" ? "shipment.update" : MANAGE.has(op.kind) ? "salesReturn.manage" : "salesReturn.inspect")) return fail(NOT_ALLOWED);
  const now = new Date();
  const ctx = { at: now.toISOString(), today: localToday(now), by: user.name };
  if (op.kind === "request") return request(op, ctx);
  // Both change the shipment, so they also wait in the order queue, where the shipment steps run. Neither may call `inLine` again.
  if (op.kind === "rto") return inLine(() => rto(op.shipmentId, user, ctx));
  if (op.kind === "lost") return inLine(() => lost(op, ctx));

  const ret = await customerReturnRepo.get(op.id);
  if (!ret) return fail("We can't find that return.");
  if (!MANAGE.has(op.kind) && !mayWorkAt(user, ret.locationId)) return fail(NOT_ALLOWED);
  switch (op.kind) {
    case "approve":
    case "in-transit": {
      const res = op.kind === "approve" ? approve(ret) : markInTransit(ret);
      if (!res.ok) return res;
      await customerReturnRepo.update(ret.id, res.patch);
      return { ok: true, id: ret.id };
    }
    case "decline": {
      const order = await orderRepo.get(ret.orderId);
      if (!order) return fail("We can't find this return's order.");
      const res = decline(order, ret, op.reason);
      if (!res.ok) return res;
      await customerReturnRepo.update(ret.id, res.patch);
      await orderRepo.update(order.id, res.orderPatch);
      return { ok: true, id: ret.id };
    }
    case "receive":
      return receiveOne(ret, ctx);
    case "inspect": {
      const res = inspect(ret, op.results, ctx);
      if (!res.ok) return res;
      const refused = await append(res.movements);
      if (refused) return fail(refused);
      await customerReturnRepo.update(ret.id, res.patch);
      return { ok: true, id: ret.id };
    }
    case "refund":
      return refundOne(ret, ctx);
  }
}

/** One action per return step; each runs alone and a double click joins the first. The ledger moves first, a refusal writes nothing. */
export function useReturnAction() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  return (op: ReturnOp): Promise<ReturnOutcome> => serialised(JSON.stringify([user.id, op]), () => run(op, user, can), () => void qc.invalidateQueries());
}

/** After the refund: a new web order paid from that return's store credit first, then a demo payment for the rest. */
export function useReturnExchange() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  const create = useCreateOrder();
  return (ret: ReturnRow, i: { skuId: string; qty: number; method: (typeof PAYMENT_METHODS)[number] }) =>
    serialised(
      JSON.stringify(["exchange", user.id, ret.id, i]),
      async () => {
        if (!can("salesReturn.manage") || !can("order.create")) return fail(NOT_ALLOWED);
        const [customer, order, styles, credit] = await Promise.all([customerRepo.get(ret.customerId), orderRepo.get(ret.orderId), styleRepo.list(ALL), creditRepo.list(ALL)]);
        const style = styles.items.find((s) => skusOf(s).some((k) => k.id === i.skuId));
        if (!customer || !order || !style) return fail("Choose an item to exchange for.");
        const plan = planExchange(ret, credit.items, { items: [{ skuId: i.skuId, qty: i.qty, unitPrice: priceFor(style, { member: customer.member !== undefined }) }], method: i.method });
        if (!plan.ok) return plan;
        if (plan.draft.storeCredit <= 0) return fail("No store credit left for an exchange.");
        const { name, line, city, stateCode, pin } = order.shipTo;
        return create({ phone: customer.phone, shipTo: { name, line, city, stateCode, pin }, lines: [{ skuId: i.skuId, qty: i.qty }], method: i.method, points: 0, credit: plan.draft.storeCredit });
      },
      () => void qc.invalidateQueries(),
    );
}
