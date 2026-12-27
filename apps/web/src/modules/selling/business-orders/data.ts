"use client";

import { can } from "@enzi/domain/access";
import { historyEntry } from "@enzi/domain/procurement/requisition";
import { skusOf } from "@enzi/domain/product/style";
import { BusinessOrderSchema, cancelRest, newBusinessOrder, type BusinessOrder } from "@enzi/domain/sales/business-order";
import { reserve, reserveWaiting, type OrderStep } from "@enzi/domain/sales/order";
import type { Movement, NewMovement } from "@enzi/domain/stock/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { useSession } from "@/src/data/session";
import { ledgerRepo, MOVEMENTS_KEY } from "@/src/modules/stock/ledger/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { businessRepo } from "../business-customers/data";
import { inLine, type Outcome } from "../orders/data";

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
  return () => Promise.all(["business-orders", MOVEMENTS_KEY].map((k) => qc.invalidateQueries({ queryKey: [k] })));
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

/** Cancel pieces, or set stock aside for the waiting lines, of the stored order; the ledger moves first. */
export function useBusinessOrderAction() {
  const { user } = useSession();
  const refresh = useRefresh();

  const run = async (id: string, op: BusinessOrderOp): Promise<Outcome> => {
    const order = await businessOrderRepo.get(id);
    if (!order) return fail("We could not find this order.");
    if (op.kind === "reserve" && !can(user, "order.fulfil")) return fail("Only the founder and the warehouse can set stock aside.");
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
