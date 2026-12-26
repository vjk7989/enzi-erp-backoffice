"use client";

import { ValidationError } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { skusOf, type Style } from "@enzi/domain/product/style";
import type { Customer } from "@enzi/domain/sales/customer";
import { registrationFor } from "@enzi/domain/sales/gst";
import { planSale, POS_REF } from "@enzi/domain/sales/pos-sale";
import { addCashMove, closeSession, openSession, reviewSession, TENDER_METHODS, TILL_CASH_REASONS, type Amounts, type CashMove, type TenderMethod } from "@enzi/domain/sales/till";
import type { MessageCtx } from "@enzi/domain/sales/message";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { z } from "zod";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { useSession, type SessionUser } from "@/src/data/session";
import posSeed from "@/src/data/seed/selling/pos-sales.json";
import sessionSeed from "@/src/data/seed/selling/till-sessions.json";
import { locationRepo } from "@/src/modules/buying/masters";
import { bundleRepo } from "@/src/modules/stock/bundles/data";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { creditRepo, pointsRepo } from "../customers/data";
import { pointStartFrom } from "../customers/points";
import { orderRepo } from "../orders/data";
import { shipmentRepo } from "../shipments/repo";
import { absoluteLink, recordHref } from "@/src/shell/links";
import { useSendMessages } from "../messages/data";
import { promotionRepo } from "../promotions/data";
import { loadRegistrations } from "@/src/modules/settings/gstins/data";
import { issueTaxInvoice, STORE_SERIES, type StoredInvoice } from "../tax-invoices/data";

export const ALL = { pageSize: 10_000 } as const;
const stamp = { createdAt: z.string(), updatedAt: z.string() };
const money = z.number().min(0);

const SaleRowSchema = z.object({
  id: z.string(),
  ...stamp,
  number: z.string().min(1),
  storeId: z.string().min(1),
  sessionId: z.string().min(1),
  at: z.string(),
  customerId: z.string().optional(),
  lines: z.array(z.object({ skuId: z.string().min(1), qty: z.number().int().positive(), unitPrice: money, listPrice: money.optional(), promotionId: z.string().optional(), bundleId: z.string().optional() })).min(1),
  tenders: z.array(z.object({ method: z.enum(TENDER_METHODS), amount: z.number().positive(), ref: z.string().optional() })).min(1),
  changeGiven: money,
});
export type SaleRow = z.infer<typeof SaleRowSchema>;

const amounts = z.object({ cash: money, card: money, upi: money.default(0), "store-credit": money, points: money });
const cashMove = z.object({
  at: z.string(),
  by: z.string(),
  reason: z.enum(Object.keys(TILL_CASH_REASONS) as [CashMove["reason"], ...CashMove["reason"][]]),
  amount: z.number().positive(),
  note: z.string().min(1),
});
const SessionRowSchema = z.object({
  id: z.string(),
  ...stamp,
  storeId: z.string().min(1),
  openedAt: z.string(),
  openedBy: z.string(),
  float: money,
  status: z.enum(["open", "closed", "reviewed"]),
  closedAt: z.string().optional(),
  closedBy: z.string().optional(),
  counted: amounts.optional(),
  expected: amounts.optional(),
  differenceReason: z.string().optional(),
  reviewNote: z.string().optional(),
  reviewedBy: z.string().optional(),
  cashMoves: z.array(cashMove).optional(),
});
export type SessionRow = z.infer<typeof SessionRowSchema>;

export const saleRepo = createLocalRepository<SaleRow>({ name: "pos-sales", schema: SaleRowSchema, seed: posSeed as never, version: 1, idPrefix: "sale" });
export const saleHooks = createEntityHooks("pos-sales", saleRepo);
export const sessionRepo = createLocalRepository<SessionRow>({ name: "till-sessions", schema: SessionRowSchema, seed: sessionSeed as never, version: 1, idPrefix: "ses" });
export const sessionHooks = createEntityHooks("till-sessions", sessionRepo);

/** A store user sells only at their own store; the founder at any. */
export const canSellAt = (user: SessionUser, can: (a: string) => boolean, storeId: string) =>
  can("pos.sell") && (user.role !== "store" || user.locationId === storeId);
const REFUSED = "You can sell only at your own store";

/** "BD-R-0007": the till series, R for receipt, then a number that follows the receipts already issued. */
export function nextSaleNumber(sales: readonly { number: string }[], storeId: string): string {
  const prefix = `${STORE_SERIES[storeId]}-R-`;
  const max = sales.reduce((m, s) => (s.number.startsWith(prefix) ? Math.max(m, Number(s.number.slice(prefix.length))) : m), 0);
  return `${prefix}${String(max + 1).padStart(4, "0")}`;
}

/** The invoice schema needs an address; a counter sale has none, so it names only where the sale happened. */
export const counterAddress = (city: string | undefined, state: string) => `Counter sale, ${city ? `${city}, ` : ""}${state}`;

export const styleOfSku = (styles: readonly Style[]) => {
  const bySku = new Map(styles.flatMap((s) => skusOf(s).map((k) => [k.id, s] as const)));
  return (skuId: string) => bySku.get(skuId);
};

let queue: Promise<unknown> = Promise.resolve(); // one till action at a time
const inFlight = new Map<string, Promise<unknown>>(); // a double click joins the first request

export function serialised<T>(key: string, run: () => Promise<T>, done: () => void): Promise<T> {
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  const guarded = result.finally(() => {
    inFlight.delete(key);
    done();
  });
  inFlight.set(key, guarded);
  return guarded;
}

export type SellInput = {
  storeId: string;
  lines: { skuId: string; qty: number }[];
  bundles?: { bundleId: string; qty: number }[];
  tenders: { method: TenderMethod; amount: number }[];
  customer?: Customer;
  code?: string;
};
export type SellOutcome = { ok: true; sale: SaleRow; invoice: StoredInvoice } | { ok: false; error: string };

async function sell(i: SellInput, user: SessionUser): Promise<SellOutcome> {
  const all = async <T extends { id: string }>(repo: { list: (q: typeof ALL) => Promise<{ items: T[] }> }) => (await repo.list(ALL)).items;
  const [sessions, sales, styles, ledger, points, credit, promotions, bundles, orders, shipments] = await Promise.all([
    all(sessionRepo), all(saleRepo), all(styleRepo), all(ledgerRepo), all(pointsRepo), all(creditRepo), all(promotionRepo), all(bundleRepo), all(orderRepo), all(shipmentRepo),
  ]);
  const at = new Date().toISOString();
  const number = nextSaleNumber(sales, i.storeId);
  const plan = planSale(
    { id: number, number, at, by: user.name, lines: i.lines, ...(i.bundles ? { bundles: i.bundles } : {}), tenders: i.tenders, ...(i.customer ? { customer: i.customer } : {}), ...(i.code ? { code: i.code } : {}) },
    { session: sessions.find((s) => s.storeId === i.storeId && s.status === "open"), styleOf: styleOfSku(styles), bundleOf: (id) => bundles.find((b) => b.id === id), ledger, points, pointStart: pointStartFrom(orders, shipments), credit, promotions },
  );
  if (!plan.ok) return plan;
  const reg = registrationFor(i.storeId, await loadRegistrations()); // before any write: a store with no GSTIN refuses the sale whole
  try {
    await ledgerRepo.append(plan.movements); // the ledger first: if it refuses, nothing else is written
  } catch (e) {
    if (e instanceof ValidationError) return { ok: false, error: Object.values(e.fieldErrors).flat()[0] ?? "The stock ledger refused this sale" };
    throw e;
  }
  const { id: _planned, ...row } = plan.sale;
  const sale = await saleRepo.create(row);
  for (const p of plan.pointsEntries) await pointsRepo.create(p);
  for (const c of plan.creditEntries) await creditRepo.create(c);
  const styleOf = styleOfSku(styles);
  const home = i.customer?.addresses[0];
  const city = (await locationRepo.get(i.storeId))?.city;
  const counter = counterAddress(city, reg.state);
  const invoice = await issueTaxInvoice({
    series: STORE_SERIES[i.storeId],
    locationId: i.storeId,
    date: localToday(new Date(at)), // the India day of the sale, not the UTC day
    recipient: i.customer
      ? { name: i.customer.name ?? i.customer.phone, address: home ? `${home.line}, ${home.city}` : counter }
      : { name: "Walk-in customer", address: counter },
    placeOfSupplyState: reg.state,
    lines: sale.lines.map((l) => {
      const style = styleOf(l.skuId)!;
      const sku = skusOf(style).find((k) => k.id === l.skuId)!;
      return { skuId: l.skuId, hsn: style.hsn, description: `${style.name} · ${sku.colour.name} · ${sku.size}`, qty: l.qty, unitPrice: l.unitPrice };
    }),
    refType: POS_REF,
    refId: sale.number,
  });
  return { ok: true, sale, invoice };
}

/** Rings up one sale: plan, ledger, sale, points and credit, then the invoice, as one serialised action. */
export function useSell() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  const ctx = useRef<MessageCtx>({ at: "", refType: POS_REF, refId: "", orderNumber: "" });
  const sendReceipt = useSendMessages("receipt", () => ctx.current);
  return (i: SellInput): Promise<SellOutcome> => {
    if (!canSellAt(user, can, i.storeId)) return Promise.resolve({ ok: false, error: REFUSED });
    const key = JSON.stringify(["sell", user.id, i.storeId, i.lines, i.bundles, i.tenders, i.customer?.id, i.code]);
    return serialised(
      key,
      async () => {
        const res = await sell(i, user);
        if (res.ok && i.customer) {
          // The receipt goes to a customer who agreed to messages, on their preferred channel; a guest gets nothing.
          const amount = Math.round(res.sale.lines.reduce((s, l) => s + l.unitPrice * l.qty, 0) * 100) / 100;
          ctx.current = { at: res.sale.at, refType: POS_REF, refId: res.sale.id, orderNumber: res.sale.number, amount, link: absoluteLink(recordHref("sales", res.sale.id)) };
          await sendReceipt([i.customer]);
        }
        return res;
      },
      () => void qc.invalidateQueries(),
    );
  };
}

export type OpenOutcome = { ok: true; session: SessionRow } | { ok: false; error: string };

/** Opens the till for a store with a float; one open session per store. */
export function useOpenSession() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  return (storeId: string, float: number): Promise<OpenOutcome> => {
    if (!canSellAt(user, can, storeId)) return Promise.resolve({ ok: false, error: REFUSED });
    return serialised(
      JSON.stringify(["open", storeId]),
      async () => {
        const res = openSession((await sessionRepo.list(ALL)).items, { id: "new", storeId, at: new Date().toISOString(), by: user.name, float });
        if (!res.ok) return res;
        const { id: _id, ...row } = res.session;
        return { ok: true as const, session: await sessionRepo.create(row) };
      },
      () => void qc.invalidateQueries(),
    );
  };
}

export const METHOD_LABEL: Record<TenderMethod, string> = { cash: "Cash", card: "Card", upi: "UPI", "store-credit": "Store credit", points: "Points" };

/** A closed or reviewed session whose count differed from what was expected in any method. */
export const hasDifference = (s: SessionRow) =>
  !!s.counted && !!s.expected && TENDER_METHODS.some((m) => Math.round((s.counted![m] - s.expected![m]) * 100) !== 0);

export type SessionOutcome = { ok: true; session: SessionRow } | { ok: false; error: string };
const NO_SESSION = "We can't find that till session";

/** Closes a session with the counted amounts; a store user closes only their own store's. */
export function useCloseSession() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  return (sessionId: string, counted: Amounts, reason?: string): Promise<SessionOutcome> =>
    serialised(
      JSON.stringify(["close", sessionId]),
      async (): Promise<SessionOutcome> => {
        const row = await sessionRepo.get(sessionId);
        if (!row) return { ok: false, error: NO_SESSION };
        if (!canSellAt(user, can, row.storeId)) return { ok: false, error: "You can close only your own store's till" };
        const sales = (await saleRepo.list(ALL)).items;
        const res = closeSession(row, sales, { counted, at: new Date().toISOString(), by: user.name, ...(reason ? { reason } : {}) });
        if (!res.ok) return res;
        const { id: _id, ...patch } = res.session;
        return { ok: true, session: await sessionRepo.update(sessionId, patch) };
      },
      () => void qc.invalidateQueries(),
    );
}

/** Cash in or out of an open till; a store user only at their own store. A double click records one movement. */
export function useCashMove() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  return (sessionId: string, i: Pick<CashMove, "reason" | "amount" | "note">): Promise<SessionOutcome> =>
    serialised(
      JSON.stringify(["cash", sessionId, i.reason, i.amount, i.note]),
      async (): Promise<SessionOutcome> => {
        const row = await sessionRepo.get(sessionId);
        if (!row) return { ok: false, error: NO_SESSION };
        if (!canSellAt(user, can, row.storeId)) return { ok: false, error: "You can move cash only in your own store's till" };
        const sales = (await saleRepo.list(ALL)).items;
        const res = addCashMove(row, sales, { ...i, at: new Date().toISOString(), by: user.name });
        if (!res.ok) return res;
        const { id: _id, ...patch } = res.session;
        return { ok: true, session: await sessionRepo.update(sessionId, patch) };
      },
      () => void qc.invalidateQueries(),
    );
}

/** Finance review of a closed session; a note is required. */
export function useReviewSession() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  return (sessionId: string, note: string): Promise<SessionOutcome> => {
    if (!can("till.review")) return Promise.resolve({ ok: false, error: "Reviewing till sessions is for finance and the founder" });
    return serialised(
      JSON.stringify(["review", sessionId]),
      async (): Promise<SessionOutcome> => {
        const row = await sessionRepo.get(sessionId);
        if (!row) return { ok: false, error: NO_SESSION };
        const res = reviewSession(row, note, user.name);
        if (!res.ok) return res;
        const { id: _id, ...patch } = res.session;
        return { ok: true, session: await sessionRepo.update(sessionId, patch) };
      },
      () => void qc.invalidateQueries(),
    );
  };
}
