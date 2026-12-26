"use client";

import { localToday } from "@enzi/domain";
import { earlyAccessFrom, onSaleFor, skusOf, type Style } from "@enzi/domain/product/style";
import { findOrCreateByPhone, LOYALTY_RULES } from "@enzi/domain/sales/customer";
import { earn, forReturn, redeem } from "@enzi/domain/sales/loyalty";
import { cancelLines, changeSize, OrderSchema, ORDER_REF, reserve, reserveWaiting, type Order, type OrderLine, type OrderStep, type PAYMENT_METHODS } from "@enzi/domain/sales/order";
import { priceFor } from "@enzi/domain/sales/pricing";
import { applyPromotions, type Promotion } from "@enzi/domain/sales/promotion";
import { issue, spend } from "@enzi/domain/sales/store-credit";
import type { Movement } from "@enzi/domain/stock/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/selling/orders.json";
import shippedSeed from "@/src/data/seed/selling/orders-shipped.json";
import { useSession } from "@/src/data/session";
import { ledgerRepo, MOVEMENTS_KEY } from "@/src/modules/stock/ledger/data";
import { fullDate, styleRepo } from "@/src/modules/stock/styles/data";
import { creditRepo, customerRepo, pointsRepo } from "../customers/data";
import { pointStartFrom } from "../customers/points";
import { customerReturnRepo } from "../customer-returns/data";
import { promotionRepo } from "../promotions/data";
import { useSendMessages } from "../messages/data";
import { shipmentRepo } from "../shipments/repo";

export const ALL = { pageSize: 10_000 } as const;
const EVERYTHING = { pageSize: Number.MAX_SAFE_INTEGER };

export const orderRepo = createLocalRepository<Order>({
  name: "sales-orders",
  schema: OrderSchema,
  seed: [...seed, ...shippedSeed] as never,
  version: 1,
  idPrefix: "ord",
});
export const orderHooks = createEntityHooks("sales-orders", orderRepo);

export type NewOrder = {
  phone: string;
  shipTo: { name: string; line: string; city: string; stateCode: string; pin: string };
  lines: { skuId: string; qty: number }[];
  method: (typeof PAYMENT_METHODS)[number];
  points: number;
  credit: number;
  /** An offer code; blank means none. */
  code?: string;
};
export type Outcome = { ok: true; id: string; note?: string } | { ok: false; error: string };
export type OrderOp = { kind: "cancel"; cancels: { line: number; qty: number }[] } | { kind: "change-size"; line: number; skuId: string } | { kind: "reserve" };

/** One sentence when the typed offer code cannot be used today; undefined when it is blank or fine. */
export function codeProblem(promos: readonly Pick<Promotion, "kind" | "code" | "startsOn" | "endsOn">[], code: string | undefined, today: string): string | undefined {
  const typed = code?.trim().toLowerCase();
  if (!typed) return undefined;
  const same = promos.filter((p) => p.kind === "code" && p.code?.trim().toLowerCase() === typed);
  if (same.length === 0) return `We do not know the offer code ${code!.trim()}.`;
  if (same.some((p) => p.startsOn <= today && today <= p.endsOn)) return undefined;
  const next = same.filter((p) => today < p.startsOn).sort((x, y) => x.startsOn.localeCompare(y.startsOn))[0];
  if (next) return `The offer code ${code!.trim()} starts on ${next.startsOn}.`;
  const last = same.sort((x, y) => y.endsOn.localeCompare(x.endsOn))[0]!;
  return `The offer code ${code!.trim()} ended on ${last.endsOn}.`;
}

/**
 * Web cart lines at their net prices. Offers work off the MRP; the member price is only a candidate, so the two never stack.
 * The lower wins and a tie goes to the member price. `listPrice` (the MRP) and `promotionId` are set only when an offer gave the lowest price.
 * Unknown SKUs are left out.
 */
export function priceWebLines(
  lines: readonly { skuId: string; qty: number }[],
  styles: readonly Style[],
  promos: readonly Promotion[],
  ctx: { today: string; member: boolean; birthday?: string; code?: string },
): { lines: { skuId: string; qty: number; unitPrice: number; listPrice?: number; promotionId?: string }[]; discount: number } {
  const skuStyle = new Map(styles.flatMap((s) => skusOf(s).map((k) => [k.id, s] as const)));
  const known = lines.flatMap((l) => {
    const style = skuStyle.get(l.skuId);
    return style ? [{ skuId: l.skuId, styleCode: style.code, qty: l.qty, listPrice: style.mrp, floor: priceFor(style, { member: ctx.member }) }] : [];
  });
  const res = applyPromotions(known, promos, { today: ctx.today, member: ctx.member, ...(ctx.birthday ? { birthday: ctx.birthday } : {}), ...(ctx.code ? { code: ctx.code } : {}) });
  type Net = { skuId: string; qty: number; unitPrice: number; listPrice?: number; promotionId?: string };
  const out = res.lines.map((l, i): Net => {
    const floor = known[i]!.floor;
    return l.unitPrice < floor
      ? { skuId: l.skuId, qty: l.qty, unitPrice: l.unitPrice, listPrice: l.listPrice, ...(l.promotionId ? { promotionId: l.promotionId } : {}) }
      : { skuId: l.skuId, qty: l.qty, unitPrice: floor };
  });
  return { lines: out, discount: r2(out.reduce((n, l) => n + (l.listPrice === undefined ? 0 : (l.listPrice - l.unitPrice) * l.qty), 0)) };
}

/** One sentence when this style cannot be bought yet by this customer; undefined when it is on sale for them. */
export const launchProblem = (style: Pick<Style, "launchOn">, member: boolean, today: string): string | undefined =>
  onSaleFor(style, { member }, today) ? undefined : member ? `Members can order from ${fullDate(earlyAccessFrom(style.launchOn!))}.` : `Members only until ${fullDate(style.launchOn!)}.`;

const fail = (error: string): Outcome => ({ ok: false, error });
const r2 = (n: number) => Math.round(n * 100) / 100;
const worth = (lines: readonly OrderLine[], qty: (l: OrderLine) => number) => lines.reduce((s, l) => s + qty(l) * l.unitPrice, 0);

/** The ledger's first reason, or one sentence when it gave none. */
const ledgerReason = (e: unknown) => {
  const errors = (e as { fieldErrors?: Record<string, string[]> }).fieldErrors;
  return (errors ? Object.values(errors).flat()[0] : undefined) ?? "The stock could not be moved.";
};

let queue: Promise<unknown> = Promise.resolve(); // one order change at a time, so two calls cannot take the same number or the same stock
export const inLine = <T,>(run: () => Promise<T>): Promise<T> => {
  const next = queue.then(run);
  queue = next.catch(() => undefined);
  return next;
};

function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all(["sales-orders", "customers", "loyalty-entries", "credit-entries", MOVEMENTS_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

/**
 * Records a paid web order. The stock is set aside first (the ledger may refuse, and then nothing is written), then the order,
 * then the points and credit entries, then the confirmation message.
 */
export function useCreateOrder() {
  const { user } = useSession();
  const refresh = useRefresh();
  const ctx = useRef({ at: "", refType: ORDER_REF, refId: "", orderNumber: "", amount: 0 });
  const send = useSendMessages("order-confirmed", () => ctx.current);

  const run = async (input: NewOrder): Promise<Outcome> => {
    const now = new Date();
    const at = now.toISOString();
    const today = localToday(now);
    const [customers, styles, orders, stock, points, credit, promos, shipments] = await Promise.all([
      customerRepo.list(EVERYTHING),
      styleRepo.list(EVERYTHING),
      orderRepo.list(EVERYTHING),
      ledgerRepo.list(EVERYTHING),
      pointsRepo.list(EVERYTHING),
      creditRepo.list(EVERYTHING),
      promotionRepo.list(EVERYTHING),
      shipmentRepo.list(EVERYTHING),
    ]);
    const found = findOrCreateByPhone(customers.items, input.phone);
    if (!found.ok) return found;
    const { customer } = found;
    const member = customer.member !== undefined;
    if (Object.values(input.shipTo).some((v) => v.trim() === "")) return fail("Fill in the name, address, city, state and PIN code.");
    if (input.lines.length === 0) return fail("Add at least one line.");
    if (!(input.points >= 0) || !(input.credit >= 0)) return fail("Points and store credit are zero or more.");
    if (input.points > 0 && !member) return fail("Only members can use points.");

    if (input.lines.some((l) => !Number.isInteger(l.qty) || l.qty < 1)) return fail("Enter a whole number of pieces, 1 or more, on every line.");

    const skuStyle = new Set(styles.items.flatMap((st) => skusOf(st).map((k) => k.id)));
    if (input.lines.some((l) => !skuStyle.has(l.skuId))) return fail("Choose a style, colour and size for every line.");
    const early = input.lines.map((l) => styles.items.find((st) => skusOf(st).some((k) => k.id === l.skuId))).find((st) => st && launchProblem(st, member, today));
    if (early) return fail(`${early.name}: ${launchProblem(early, member, today)}`);
    const wrongCode = codeProblem(promos.items, input.code, today);
    if (wrongCode) return fail(wrongCode);
    const priced = priceWebLines(input.lines, styles.items, promos.items, { today, member, ...(customer.member?.birthday ? { birthday: customer.member.birthday } : {}), ...(input.code?.trim() ? { code: input.code.trim() } : {}) });
    const lines: OrderLine[] = priced.lines.map((l) => ({
      skuId: l.skuId,
      qty: l.qty,
      unitPrice: l.unitPrice,
      ...(l.listPrice !== undefined ? { listPrice: l.listPrice } : {}),
      ...(l.promotionId ? { promotionId: l.promotionId } : {}),
      reservedQty: 0,
      shippedQty: 0,
      cancelledQty: 0,
      returnedQty: 0,
    }));
    const total = r2(worth(lines, (l) => l.qty));
    const pointsValue = input.points * LOYALTY_RULES.pointValue;
    if (pointsValue + input.credit > total) return fail("Points and store credit cannot be more than the order total.");

    const number = `ENZ-${Math.max(...orders.items.map((o) => Number(o.number.slice(4))), 100_000) + 1}`;
    const redeemed = input.points > 0 ? redeem(points.items, customer.id, input.points, number, today, pointStartFrom(orders.items, shipments.items)) : undefined;
    if (redeemed && !redeemed.ok) return redeemed;
    const spent = input.credit > 0 ? spend(credit.items, customer.id, input.credit, number, today) : undefined;
    if (spent && !spent.ok) return spent;

    const id = `ord-${globalThis.crypto.randomUUID()}`;
    const reserved = reserve({ id, lines }, stock.items, { at, by: user.name });
    if (!reserved.ok) return fail(reserved.error);
    const amount = r2(total - input.credit - pointsValue);
    const order = {
      number,
      channel: "web" as const,
      customerId: customer.id,
      shipTo: { ...input.shipTo, phone: customer.phone },
      lines: reserved.patch.lines,
      payment: { method: input.method, gatewayRef: `DEMO-PAY-${number.slice(4)}`, paidAt: at, amount, storeCredit: input.credit, points: input.points },
      shipping: 0 as const,
      ...(input.code?.trim() ? { promoCode: input.code.trim() } : {}),
    };
    const valid = OrderSchema.safeParse({ ...order, id, createdAt: at, updatedAt: at });
    if (!valid.success) return fail(valid.error.issues[0].message);

    if (reserved.movements.length > 0) {
      try {
        await ledgerRepo.append(reserved.movements);
      } catch (e) {
        return fail(ledgerReason(e));
      }
    }
    if (found.created) {
      const { id: _id, ...guest } = customer;
      await customerRepo.createWithId(customer.id, guest);
    }
    await orderRepo.createWithId(id, order);
    if (redeemed?.ok) await pointsRepo.create(redeemed.entry);
    const earned = customer.member ? earn(customer.id, amount, customer.member.tier, number, today) : null;
    if (earned) await pointsRepo.create(earned);
    if (spent?.ok) await creditRepo.create(spent.entry);
    ctx.current = { at, refType: ORDER_REF, refId: id, orderNumber: number, amount: total };
    await send([customer]);
    await refresh();
    return { ok: true, id };
  };
  return (input: NewOrder) => inLine(() => run(input));
}

/** Cancel lines, change a size, or reserve the waiting lines of the stored order; the ledger moves first. */
export function useOrderAction() {
  const { user } = useSession();
  const refresh = useRefresh();

  const run = async (id: string, op: OrderOp): Promise<Outcome> => {
    const order = await orderRepo.get(id);
    if (!order) return fail("We could not find this order.");
    const now = new Date();
    const stock = (await ledgerRepo.list(EVERYTHING)).items as Movement[];
    const shipments = (await shipmentRepo.list({ ...EVERYTHING, filters: { orderId: id } })).items;
    const c = { at: now.toISOString(), by: user.name };
    const step: OrderStep =
      op.kind === "cancel" ? cancelLines(order, op.cancels, stock, c, shipments) : op.kind === "change-size" ? changeSize(order, op.line, op.skuId, stock, c, shipments) : reserveWaiting(order, stock, c);
    if (!step.ok) return fail(step.error);
    if (op.kind === "reserve" && step.movements.length === 0) return fail("There is no stock to set aside yet.");
    // What was already returned counts in the points share of a cancel; read before anything is written.
    const returned = op.kind === "cancel" ? (await customerReturnRepo.list(EVERYTHING)).items.reduce((s, r) => s + (r.orderId === id && r.status === "refunded" ? (r.refund?.value ?? 0) : 0), 0) : 0;
    if (step.movements.length > 0) {
      try {
        await ledgerRepo.append(step.movements);
      } catch (e) {
        return fail(ledgerReason(e));
      }
    }
    await orderRepo.update(id, step.patch);

    let note: string | undefined;
    if (op.kind === "cancel") {
      const today = localToday(now);
      const total = worth(order.lines, (l) => l.qty);
      const before = worth(order.lines, (l) => l.cancelledQty);
      const after = worth(step.patch.lines, (l) => l.cancelledQty);
      // The paid value is what was paid in money and credit; the points part comes back as points, pro rata.
      const paid = (v: number) => r2((v * (total - order.payment.points * LOYALTY_RULES.pointValue)) / total);
      const refund = r2(paid(after) - paid(before));
      if (refund > 0) {
        const entry = issue(order.customerId, refund, order.number, today);
        if (entry.ok) await creditRepo.create(entry.entry);
        note = `₹${refund.toLocaleString("en-IN", { minimumFractionDigits: 2 })} refunded as store credit (client to confirm).`;
      }
      const entries = (await pointsRepo.list(EVERYTHING)).items;
      for (const e of forReturn(entries, { customerId: order.customerId, orderRef: order.number, orderValue: total, returnedValue: after - before, previouslyReturnedValue: r2(before + returned), at: today })) {
        await pointsRepo.create(e);
      }
    }
    await refresh();
    return { ok: true, id, note };
  };
  return (id: string, op: OrderOp) => inLine(() => run(id, op));
}
