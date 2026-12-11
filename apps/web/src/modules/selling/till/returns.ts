"use client";

import { ValidationError } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { skusOf } from "@enzi/domain/product/style";
import { LOYALTY_RULES, type Customer } from "@enzi/domain/sales/customer";
import { inspect, planExchange, refund, startStoreReturn, type ReturnOrder, type ReturnReason } from "@enzi/domain/sales/customer-return";
import { priceFor } from "@enzi/domain/sales/pricing";
import { POS_REF } from "@enzi/domain/sales/pos-sale";
import { useQueryClient } from "@tanstack/react-query";
import { useSession, type SessionUser } from "@/src/data/session";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { styleRepo } from "@/src/modules/stock/styles/data";
import { customerRepo, creditRepo, pointsRepo } from "../customers/data";
import { customerReturnRepo, type ReturnRow } from "../customer-returns/data";
import { messageRepo } from "../messages/data";
import { creditNoteRepo, issueCreditNote, taxInvoiceRepo, type StoredCreditNote } from "../tax-invoices/data";
import { ALL, canSellAt, saleRepo, serialised, styleOfSku, useSell, type SaleRow } from "./data";

const r2 = (n: number) => Math.round(n * 100) / 100;
const fail = (error: string) => ({ ok: false as const, error });
const REFUSED = "You can take returns only at your own store";

/** Pieces of each SKU of a sale already sent back by earlier returns (a till return is never declined). */
export const returnedQtyOf = (saleId: string, returns: readonly Pick<ReturnRow, "orderId" | "lines">[]) => {
  const m = new Map<string, number>();
  for (const r of returns) if (r.orderId === saleId) for (const l of r.lines) m.set(l.skuId, (m.get(l.skuId) ?? 0) + l.qty);
  return m;
};

/** A till sale as the returns domain sees an order: everything shipped at once; cash and card net of change, credit and points as tendered. */
export function returnOrderOf(sale: SaleRow, customerId: string, returns: readonly ReturnRow[]): ReturnOrder {
  const returned = returnedQtyOf(sale.id, returns);
  const tendered = (m: string) => sale.tenders.filter((t) => t.method === m).reduce((s, t) => s + t.amount, 0);
  return {
    id: sale.id,
    number: sale.number,
    customerId,
    lines: sale.lines.map((l) => ({ ...l, reservedQty: 0, shippedQty: l.qty, cancelledQty: 0, returnedQty: returned.get(l.skuId) ?? 0 })),
    payment: {
      method: "card",
      gatewayRef: `DEMO-PAY-${sale.number}`,
      paidAt: sale.at,
      amount: r2(tendered("cash") + tendered("card") - sale.changeGiven),
      storeCredit: tendered("store-credit"),
      points: Math.round(tendered("points") / LOYALTY_RULES.pointValue),
    },
  };
}

export type CounterReturnInput = {
  saleId: string;
  /** Needed when the sale had no customer. */
  customer?: Customer;
  lines: { skuId: string; reason?: ReturnReason; ready: number; rework: number; rejected: number }[];
};
export type CounterReturnOutcome = { ok: true; ret: ReturnRow; creditNote: StoredCreditNote; amount: number } | { ok: false; error: string };

async function counterReturn(i: CounterReturnInput, user: SessionUser, can: (a: string) => boolean): Promise<CounterReturnOutcome> {
  const sale = await saleRepo.get(i.saleId);
  if (!sale) return fail("We can't find that sale.");
  if (!canSellAt(user, can, sale.storeId)) return fail(REFUSED);
  const earlier = (await customerReturnRepo.list(ALL)).items;
  const first = earlier.find((r) => r.orderId === sale.id); // a guest sale's returns all go to the customer of the first
  const customer = sale.customerId ? await customerRepo.get(sale.customerId) : first ? await customerRepo.get(first.customerId) : i.customer;
  if (!customer) return fail("Choose or enrol the customer first: the refund is store credit.");
  if (!sale.customerId && first && i.customer && i.customer.id !== customer.id) return fail(`This sale's returns go to ${customer.name ?? customer.phone}`);
  const listed = (await taxInvoiceRepo.list(ALL)).items.find((x) => x.refType === POS_REF && x.refId === sale.number);
  const invoice = listed && (await taxInvoiceRepo.get(listed.id)); // read as issueCreditNote reads it
  if (!invoice) return fail("This sale has no tax invoice to credit.");

  const lines = i.lines.map((l) => ({ ...l, qty: l.ready + l.rework + l.rejected })).filter((l) => l.qty > 0);
  const [styles, points] = await Promise.all([styleRepo.list(ALL), pointsRepo.list(ALL)]);
  const at = new Date().toISOString();
  const ctx = { at, today: localToday(new Date(at)), by: user.name };
  const id = `ret-${globalThis.crypto.randomUUID()}`;
  const order = returnOrderOf(sale, customer.id, earlier);

  // Everything is planned before anything is written, so a refusal leaves no trace.
  const start = startStoreReturn(order, { id, lines: lines.map((l) => ({ skuId: l.skuId, qty: l.qty, reason: l.reason as ReturnReason })), storeId: sale.storeId }, customer, ctx);
  if (!start.ok) return start;
  const checked = inspect(start.ret, lines.map(({ skuId, ready, rework, rejected }) => ({ skuId, ready, rework, rejected })), ctx);
  if (!checked.ok) return checked;
  const inspected = { ...start.ret, ...checked.patch };
  const styleOf = styleOfSku(styles.items);
  const paid = refund(
    order,
    inspected,
    {
      earlier,
      points: points.items,
      customer,
      sku: (skuId) => {
        const style = styleOf(skuId);
        const sku = style && skusOf(style).find((k) => k.id === skuId);
        return style && sku ? { hsn: style.hsn, description: `${style.name} · ${sku.colour.name} · ${sku.size}` } : undefined;
      },
    },
    ctx,
  );
  if (!paid.ok) return paid;

  // What issueCreditNote will enforce, checked before anything is written.
  if (ctx.today < invoice.date) return fail("A credit note cannot be dated before its invoice");
  const sum = (ls: readonly { skuId: string; qty: number }[]) => ls.reduce((m, l) => m.set(l.skuId, (m.get(l.skuId) ?? 0) + l.qty), new Map<string, number>());
  const invoiced = sum(invoice.lines);
  const credited = sum((await creditNoteRepo.list(ALL)).items.filter((c) => c.originalInvoiceNumber === invoice.number).flatMap((c) => c.lines));
  for (const [sku, qty] of sum(paid.creditNoteLines)) {
    const left = (invoiced.get(sku) ?? 0) - (credited.get(sku) ?? 0);
    if (qty > left) return fail(`Cannot credit ${qty} of ${sku}: only ${left} left to credit`);
  }

  try {
    await ledgerRepo.append([...start.movements, ...checked.movements]); // the ledger first: if it refuses, nothing else is written
  } catch (e) {
    if (e instanceof ValidationError) return fail(Object.values(e.fieldErrors).flat()[0] ?? "The stock ledger refused this return");
    throw e;
  }
  const { id: _id, ...row } = { ...inspected, ...paid.patch };
  await customerReturnRepo.createWithId(id, row);
  if (paid.creditEntry) await creditRepo.create(paid.creditEntry);
  for (const p of paid.pointEntries) await pointsRepo.create(p);
  for (const m of [...start.messages, ...paid.messages]) await messageRepo.create(m);
  const creditNote = await issueCreditNote(invoice, paid.creditNoteLines, ctx.today);
  const ret = await customerReturnRepo.update(id, { creditNoteId: creditNote.id });
  return { ok: true, ret, creditNote, amount: paid.amount };
}

/** A return at the counter: received, inspected, refunded as store credit with a credit note, as one serialised action. */
export function useCounterReturn() {
  const qc = useQueryClient();
  const { user, can } = useSession();
  return (i: CounterReturnInput): Promise<CounterReturnOutcome> =>
    serialised(JSON.stringify(["return", user.id, i.saleId, i.lines, i.customer?.id]), () => counterReturn(i, user, can), () => void qc.invalidateQueries());
}

/** A new till sale paid from the return's store credit first, then the other tender. */
export function useExchange() {
  const sell = useSell();
  return async (ret: ReturnRow, i: { skuId: string; qty: number; method?: "cash" | "card" }) => {
    const storeId = ret.locationId;
    const [customer, styles, credit] = await Promise.all([customerRepo.get(ret.customerId), styleRepo.list(ALL), creditRepo.list(ALL)]);
    const style = styleOfSku(styles.items)(i.skuId);
    if (!customer || !style) return fail("Choose an item to exchange for.");
    const plan = planExchange(ret, credit.items, { items: [{ skuId: i.skuId, qty: i.qty, unitPrice: priceFor(style, { member: customer.member !== undefined }) }], ...(i.method ? { method: "card" as const } : {}) });
    if (!plan.ok) return plan;
    const { draft } = plan;
    const tenders = [
      ...(draft.storeCredit > 0 ? [{ method: "store-credit" as const, amount: draft.storeCredit }] : []),
      ...(draft.payNow ? [{ method: i.method!, amount: draft.payNow.amount }] : []),
    ];
    return sell({ storeId, lines: [{ skuId: i.skuId, qty: i.qty }], tenders, customer });
  };
}
