import { priceFor } from "./pricing";
import { LOYALTY_RULES, type Customer } from "./customer";
import { earn, redeem, type PointEntry } from "./loyalty";
import { spend, type CreditEntry } from "./store-credit";
import { TENDER_METHODS, type TenderMethod, type TillSession } from "./till";
import { saleOut, sellable, validateMovementBatch, balances, type Movement, type NewMovement } from "../stock/ledger";
import type { Style } from "../product/style";

export const POS_REF = "pos-sale";
export const STORE_OWNER_ID = "co-in";
export const CARD_DEMO_REF = "DEMO-APPROVED";

export type Tender = { method: TenderMethod; amount: number; ref?: string };
export type SaleLine = { skuId: string; qty: number; unitPrice: number };
export type Sale = {
  id: string;
  number: string;
  storeId: string;
  sessionId: string;
  at: string;
  customerId?: string;
  lines: SaleLine[];
  tenders: Tender[];
  changeGiven: number;
};

export type SaleInput = {
  id: string;
  number: string;
  at: string;
  by: string;
  lines: { skuId: string; qty: number }[];
  tenders: { method: TenderMethod; amount: number }[];
  customer?: Customer;
};

export type SaleContext = {
  session: TillSession | undefined;
  /** The style a SKU belongs to; undefined when the SKU is unknown. */
  styleOf: (skuId: string) => Pick<Style, "mrp" | "memberPrice"> | undefined;
  ledger: readonly Movement[];
  points: readonly PointEntry[];
  credit: readonly CreditEntry[];
};

export type SalePlan =
  | { ok: true; sale: Sale; movements: NewMovement[]; pointsEntries: PointEntry[]; creditEntries: CreditEntry[] }
  | { ok: false; error: string };

const r2 = (n: number) => Math.round(n * 100) / 100;
const fail = (error: string): SalePlan => ({ ok: false, error });
const bySource = (x: { binId?: string }, y: { binId?: string }) => Number(!!x.binId) - Number(!!y.binId) || (x.binId ?? "").localeCompare(y.binId ?? "");

export function planSale(i: SaleInput, c: SaleContext): SalePlan {
  const { session } = c;
  if (!session || session.status !== "open") return fail("Open a till session before selling");
  if (i.lines.length === 0) return fail("Add at least one item");

  const qtyBySku = new Map<string, number>();
  for (const l of i.lines) {
    if (!Number.isInteger(l.qty) || l.qty <= 0) return fail("Sell a whole number of pieces above zero");
    qtyBySku.set(l.skuId, (qtyBySku.get(l.skuId) ?? 0) + l.qty);
  }

  const member = i.customer?.member !== undefined;
  const lines: SaleLine[] = [];
  for (const [skuId, qty] of qtyBySku) {
    const style = c.styleOf(skuId);
    if (!style) return fail(`Unknown item ${skuId}`);
    lines.push({ skuId, qty, unitPrice: priceFor(style, { member }) });
  }
  const total = r2(lines.reduce((s, l) => s + l.unitPrice * l.qty, 0));

  const paid: Record<TenderMethod, number> = { cash: 0, card: 0, "store-credit": 0, points: 0 };
  for (const t of i.tenders) {
    if (!TENDER_METHODS.includes(t.method)) return fail(`Unknown payment method ${t.method}`);
    if (!Number.isFinite(t.amount) || !(t.amount > 0) || r2(t.amount) !== t.amount) return fail("Enter each payment in rupees and paise above zero");
    paid[t.method] = r2(paid[t.method] + t.amount);
  }
  const tendered = r2(TENDER_METHODS.reduce((s, m) => s + paid[m], 0));
  if (tendered < total) return fail(`Payments of ₹${tendered.toFixed(2)} do not cover the total of ₹${total.toFixed(2)}`);
  const changeGiven = r2(tendered - total);
  if (changeGiven > paid.cash) return fail("Only cash can be over the total, so change cannot be given");

  const pointsEntries: PointEntry[] = [];
  const creditEntries: CreditEntry[] = [];
  const day = i.at.slice(0, 10);
  if (paid.points > 0 || paid["store-credit"] > 0) {
    if (!i.customer) return fail("Points and store credit need a customer");
  }
  if (paid.points > 0 && i.customer) {
    const pts = paid.points / LOYALTY_RULES.pointValue;
    if (!Number.isInteger(pts)) return fail("Points are paid in whole points");
    if (!member) return fail("Only members can pay with points");
    const r = redeem(c.points, i.customer.id, pts, i.id, day);
    if (!r.ok) return fail(r.error);
    pointsEntries.push(r.entry);
  }
  if (paid["store-credit"] > 0 && i.customer) {
    const r = spend(c.credit, i.customer.id, paid["store-credit"], i.id, day);
    if (!r.ok) return fail(r.error);
    creditEntries.push(r.entry);
  }
  if (i.customer?.member) {
    const e = earn(i.customer.id, r2(paid.cash + paid.card - changeGiven), i.customer.member.tier, i.id, day);
    if (e) pointsEntries.push(e);
  }

  const movements: NewMovement[] = [];
  const place = { locationId: session.storeId, ownerId: STORE_OWNER_ID };
  for (const l of lines) {
    const have = sellable(c.ledger, l.skuId, session.storeId, { channel: "store", ownerId: STORE_OWNER_ID });
    if (l.qty > have) return fail(`Not enough stock: ${l.skuId} has ${have} ready at this store, ${l.qty} asked for`);
    let left = l.qty;
    const rows = balances(c.ledger, { skuId: l.skuId, ...place, state: "ready" }).filter((b) => b.qty > 0).sort(bySource);
    for (const r of rows) {
      const n = Math.min(left, Math.floor(r.qty));
      if (n <= 0) continue;
      movements.push(
        saleOut({ skuId: l.skuId, ...place, at: i.at, by: i.by, refType: POS_REF, refId: i.id, state: "ready", qty: n, ...(r.binId ? { binId: r.binId } : {}), ...(r.lotId ? { lotId: r.lotId } : {}) }),
      );
      left -= n;
    }
    if (left > 0) return fail(`Not enough stock: ${l.skuId} has ${l.qty - left} whole pieces ready at this store, ${l.qty} asked for`);
  }
  const problems = validateMovementBatch(c.ledger, movements);
  if (problems.length > 0) return fail(problems[0]);

  const tenders: Tender[] = TENDER_METHODS.filter((m) => paid[m] > 0).map((m) => ({
    method: m,
    amount: paid[m],
    ...(m === "card" ? { ref: CARD_DEMO_REF } : {}),
  }));
  const sale: Sale = {
    id: i.id,
    number: i.number,
    storeId: session.storeId,
    sessionId: session.id,
    at: i.at,
    ...(i.customer ? { customerId: i.customer.id } : {}),
    lines,
    tenders,
    changeGiven,
  };
  return { ok: true, sale, movements, pointsEntries, creditEntries };
}
