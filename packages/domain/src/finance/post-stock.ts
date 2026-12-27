import { localToday } from "../dates";
import type { Style } from "../product/style";
import { round3, type Movement } from "../stock/ledger";
import { cogs, type CostEvent } from "./valuation";
import { sourceKey, type JournalLine, type NewJournal } from "./journal";

export type StockPosting = { drafts: NewJournal[] } | { refusal: string };

export type Side = [account: string, minor: number];
export type StockMovement = Pick<Movement, "at" | "skuId" | "qty" | "ownerId" | "kind" | "refType" | "refId">;

/** The local calendar date of a timestamp; a plain date passes through. */
export const dayOf = (at: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(at) ? at : localToday(new Date(at)));

/** What left or came back without a cost of its own, one event per owner, SKU and day (rules 2 and 3). */
export function quantityEvents(movements: readonly Movement[]): CostEvent[] {
  const nets = new Map<string, { companyId: string; skuId: string; date: string; qty: number }>();
  for (const m of movements) {
    // arrivals with a cost of their own have their own cost events
    if (m.kind === "receipt" || (m.qty > 0 && (m.kind === "owner-change" || m.kind === "conversion"))) continue;
    const date = dayOf(m.at);
    const key = `${m.ownerId}|${m.skuId}|${date}`;
    const net = nets.get(key) ?? { companyId: m.ownerId, skuId: m.skuId, date, qty: 0 };
    net.qty = round3(net.qty + m.qty);
    nets.set(key, net);
  }
  // seq from 1,000,000: after every other event of the day
  return [...nets.values()].filter((n) => n.qty !== 0).map((n, i) => ({ ...n, qty: Math.abs(n.qty), kind: n.qty < 0 ? ("issue" as const) : ("stock-in" as const), seq: 1_000_000 + i }));
}

/** A balanced draft from debit and credit sides (zero sides dropped), or a refusal sentence. */
export function buildDraft(
  companyId: string,
  date: string,
  src: { type: string; id: string; step?: string },
  memo: string,
  dr: readonly Side[],
  cr: readonly Side[],
  placeholder?: boolean,
): NewJournal | string {
  const lines: JournalLine[] = [];
  let debits = 0;
  let credits = 0;
  for (const [account, n] of dr) {
    if (n < 0) return `${memo}: a debit to ${account} is negative.`;
    if (n > 0) lines.push({ account, debit: n, credit: 0 });
    debits += n;
  }
  for (const [account, n] of cr) {
    if (n < 0) return `${memo}: a credit to ${account} is negative.`;
    if (n > 0) lines.push({ account, debit: 0, credit: n });
    credits += n;
  }
  if (debits !== credits) return `${memo} does not balance: debits ${debits}, credits ${credits}.`;
  if (lines.length < 2) return `${memo}: nothing to post.`;
  return {
    companyId,
    date,
    source: { type: src.type, id: src.id, key: sourceKey(src.type, src.id, src.step) },
    memo,
    lines,
    ...(placeholder ? { placeholder: true } : {}),
    by: "posting",
    at: date,
  };
}

type Group = { owner: string; refId: string; rows: StockMovement[] };
const groupBy = (rows: readonly StockMovement[]): Group[] => {
  const map = new Map<string, Group>();
  for (const m of rows) {
    const key = `${m.ownerId}|${m.refId ?? ""}`;
    const g = map.get(key) ?? { owner: m.ownerId, refId: m.refId ?? "", rows: [] };
    map.set(key, g);
    g.rows.push(m);
  }
  return [...map.values()];
};

/** Posts each group at the cost of its rows: `side` gives the debit and credit accounts. */
export function postGroups(
  rows: readonly StockMovement[],
  costEvents: readonly CostEvent[],
  styles: readonly Style[] | undefined,
  type: string,
  memoOf: (g: Group) => string,
  accounts: (owner: string) => [dr: string, cr: string] | string,
): StockPosting {
  const drafts: NewJournal[] = [];
  for (const g of groupBy(rows)) {
    if (!g.refId) return { refusal: `${type}: a stock movement has no reference.` };
    const acc = accounts(g.owner);
    if (typeof acc === "string") return { refusal: acc };
    let total = 0;
    let date = "";
    for (const m of g.rows) {
      const d = dayOf(m.at);
      const r = cogs(costEvents, m.skuId, Math.abs(m.qty), g.owner, d, styles);
      if (!r.ok) return { refusal: `${memoOf(g)}: ${r.error}` };
      total += r.patch.valueMinor;
      if (d > date) date = d;
    }
    const d = buildDraft(g.owner, date, { type, id: g.refId, step: g.owner }, memoOf(g), [[acc[0], total]], [[acc[1], total]]);
    if (typeof d === "string") return { refusal: d };
    drafts.push(d);
  }
  return { drafts };
}

/** Stock adjustments and count corrections: the rows of each owner and reference are valued at the average and netted. A net loss is Dr 5300 / Cr 1300, a net gain the reverse, and a net of nothing posts nothing. */
export function postShrinkage(
  rows: readonly StockMovement[],
  costEvents: readonly CostEvent[],
  styles: readonly Style[] | undefined,
  type: "stock-adjustment" | "stock-count",
): StockPosting {
  const label = type === "stock-adjustment" ? "Stock adjustment" : "Stock count";
  const drafts: NewJournal[] = [];
  for (const g of groupBy(rows)) {
    const memo = `${label} ${g.refId}`;
    if (!g.refId) return { refusal: `${type}: a stock movement has no reference.` };
    let net = 0;
    let date = "";
    for (const m of g.rows) {
      const d = dayOf(m.at);
      const r = cogs(costEvents, m.skuId, Math.abs(m.qty), g.owner, d, styles);
      if (!r.ok) return { refusal: `${memo}: ${r.error}` };
      net += m.qty < 0 ? -r.patch.valueMinor : r.patch.valueMinor;
      if (d > date) date = d;
    }
    if (net === 0) continue;
    const loss = net < 0;
    const v = Math.abs(net);
    const d = buildDraft(g.owner, date, { type, id: g.refId, step: g.owner }, memo, [[loss ? "5300" : "1300", v]], [[loss ? "1300" : "5300", v]]);
    if (typeof d === "string") return { refusal: d };
    drafts.push(d);
  }
  return { drafts };
}

export const SALE_REFS = ["pos-sale", "sales-order", "business-delivery"];

/** Cost of goods sold on sales (Dr 5000 / Cr 1300) and back on customer returns (Dr 1300 / Cr 5000), at the average on each movement's local date. Rows without a sale reference (seeded history) post nothing. */
export function postCogs(movements: readonly StockMovement[], costEvents: readonly CostEvent[], styles?: readonly Style[]): StockPosting {
  const sales = movements.filter((m) => m.kind === "sale" && m.refType !== undefined && SALE_REFS.includes(m.refType));
  const returns = movements.filter((m) => m.kind === "sale-return" && (m.refType === "customer-return" || m.refType === "business-return"));
  const a = postGroups(sales, costEvents, styles, "cogs", (g) => `COGS ${g.refId}`, () => ["5000", "1300"]);
  if ("refusal" in a) return a;
  const b = postGroups(returns, costEvents, styles, "cogs-return", (g) => `COGS return ${g.refId}`, () => ["1300", "5000"]);
  if ("refusal" in b) return b;
  return { drafts: [...a.drafts, ...b.drafts] };
}

/** One row per owner, reference, SKU, local day and direction. */
export function perDay(rows: readonly StockMovement[]): StockMovement[] {
  // Fabric moves one row per roll; costing them as one figure rounds once, as the stock value does (quantityEvents).
  const sums = new Map<string, StockMovement>();
  for (const m of rows) {
    const key = JSON.stringify([m.ownerId, m.refId, m.skuId, dayOf(m.at), Math.sign(m.qty)]);
    const sum = sums.get(key);
    sums.set(key, sum ? { ...sum, qty: round3(sum.qty + m.qty) } : m);
  }
  return [...sums.values()];
}

/** Fabric used by production orders becomes the cost of the goods made: Dr 1300 (co-in) or 1320 (co-sg) / Cr 1310, at the material's average. */
export function postCapitalisation(consumptionMovements: readonly StockMovement[], costEvents: readonly CostEvent[]): StockPosting {
  const rows = consumptionMovements.filter((m) => m.kind === "consumption");
  return postGroups(perDay(rows), costEvents, undefined, "capitalisation", (g) => `Capitalisation ${g.refId}`, (owner) =>
    owner === "co-in" ? ["1300", "1310"] : owner === "co-sg" ? ["1320", "1310"] : `Capitalisation: no inventory account for owner ${owner}.`,
  );
}
