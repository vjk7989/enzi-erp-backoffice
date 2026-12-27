import { parseSkuId, type Style } from "../product/style";
import type { Movement } from "../stock/ledger";
import { toMinor } from "./money";
import { dayOf, SALE_REFS } from "./post-stock";
import { cogs, type CostEvent } from "./valuation";

export type MarginRow = { key: string; pieces: number; salesMinor: number; costMinor: number | null; marginMinor: number | null; marginPct: number | null; standardPieces: number };

/** The place of everything not sold or taken back in a store. */
export const WEBSITE = "Website";
/** The place of sales to business customers and of their goods back. */
export const BUSINESS = "Business";

type Line = { skuId: string; qty: number; taxable: number };
type MarginInput = {
  invoices: readonly { number?: string; date: string; refType: string; refId: string; lines: readonly Line[] }[];
  notes: readonly { id: string; date: string; originalInvoiceNumber?: string; lines: readonly Line[] }[];
  returns: readonly { creditNoteId?: string; locationId: string }[];
  /** Till sales: an invoice names its sale, the sale names the store. */
  sales: readonly { number: string; storeId: string }[];
  /** Location ids that are stores; any other place counts as the website, as in the Store P&L. */
  stores: readonly string[];
  movements: readonly Pick<Movement, "at" | "skuId" | "qty" | "ownerId" | "kind" | "locationId" | "refType">[];
  events: readonly CostEvent[];
  styles: readonly Style[];
  from: string;
  to: string;
  by: "style" | "place" | "month";
  place?: string;
};

/** Margin as a percent of sales, one decimal; null without net sales above zero or a cost. */
const pct = (margin: number | null, sales: number) => (margin === null || sales <= 0 ? null : Math.round((margin / sales) * 1000) / 10);

/** Net sales, cost and margin in a period by style, place or month (R5, R6). `events` is costEvents(...).events, which posting also uses. */
export function marginRows(i: MarginInput): { rows: MarginRow[]; total: MarginRow } {
  /** Net pieces costed at standard, by SKU. */
  type Standard = Map<string, number>;
  type Sum = { pieces: number; salesMinor: number; costMinor: number; standard: Standard; unknown: boolean };
  const allStandard: Standard = new Map();
  const addTo = (map: Standard, sku: string, qty: number) => map.set(sku, (map.get(sku) ?? 0) + qty);
  /** Netted within a SKU only: one SKU out and another back are both at standard. */
  const standardPieces = (map: Standard) => [...map.values()].reduce((n, q) => n + Math.abs(q), 0);
  const sums = new Map<string, Sum>();
  const placeOf = (locationId: string | undefined) => (locationId !== undefined && i.stores.includes(locationId) ? locationId : WEBSITE);
  /** The line of a document or movement; undefined when it is outside the period or the chosen place. */
  const lineFor = (date: string, place: string, skuId: string): Sum | undefined => {
    if (date < i.from || date > i.to || (i.place !== undefined && place !== i.place)) return undefined;
    const key = i.by === "month" ? date.slice(0, 7) : i.by === "place" ? place : (parseSkuId(skuId)?.styleCode ?? skuId);
    const sum = sums.get(key) ?? { pieces: 0, salesMinor: 0, costMinor: 0, standard: new Map(), unknown: false };
    sums.set(key, sum);
    return sum;
  };

  // 1. Sales: invoice lines dated in the period, plus; credit note lines, minus; in paise. The style comes from parseSkuId(skuId),
  //    the place from the invoice's till sale store or "Website", or from the return's location for a credit note;
  //    a business invoice and the credit notes on it are "Business".
  const document = (date: string, place: string, lines: readonly Line[], sign: 1 | -1) => {
    for (const l of lines) {
      const sum = lineFor(date, place, l.skuId);
      if (!sum) continue;
      sum.pieces += sign * l.qty;
      sum.salesMinor += sign * toMinor(l.taxable, "INR");
    }
  };
  const business = new Set<string | undefined>();
  for (const inv of i.invoices) {
    const toBusiness = inv.refType === "business-delivery";
    if (toBusiness) business.add(inv.number);
    document(inv.date, toBusiness ? BUSINESS : placeOf(inv.refType === "pos-sale" ? i.sales.find((s) => s.number === inv.refId)?.storeId : undefined), inv.lines, 1);
  }
  for (const note of i.notes) {
    const place = business.has(note.originalInvoiceNumber) ? BUSINESS : placeOf(i.returns.find((r) => r.creditNoteId === note.id)?.locationId);
    document(note.date, place, note.lines, -1);
  }

  // 2. Cost: `sale` rows with a till, web or business reference and `sale-return` rows of customer and business returns, by local day;
  //    cogs(events, sku, qty, "co-in", day, styles) each, returns negative.
  for (const m of i.movements) {
    const sold = m.kind === "sale" && SALE_REFS.includes(m.refType ?? "");
    const toBusiness = m.refType === "business-delivery" || m.refType === "business-return";
    if (m.ownerId !== "co-in" || !(sold || (m.kind === "sale-return" && (m.refType === "customer-return" || toBusiness)))) continue;
    const day = dayOf(m.at);
    // a web order is the website's sale even when a store ships it; a return counts where the goods came back (R6)
    const sum = lineFor(day, toBusiness ? BUSINESS : placeOf(m.refType === "sales-order" ? undefined : m.locationId), m.skuId);
    if (!sum) continue;
    const c = cogs(i.events, m.skuId, Math.abs(m.qty), "co-in", day, i.styles);
    if (!c.ok) {
      sum.unknown = true;
      continue;
    }
    const sign = sold ? 1 : -1;
    sum.costMinor += sign * c.patch.valueMinor;
    if (c.patch.standard) {
      addTo(sum.standard, m.skuId, sign * Math.abs(m.qty));
      addTo(allStandard, m.skuId, sign * Math.abs(m.qty));
    }
  }

  // 3. Cost unknown for any row: cost and margin of that line are empty, never zero.
  const rows = [...sums].map(([key, { unknown, standard, ...s }]): MarginRow => {
    const costMinor = unknown ? null : s.costMinor;
    const marginMinor = costMinor === null ? null : s.salesMinor - costMinor;
    return { key, ...s, costMinor, marginMinor, marginPct: pct(marginMinor, s.salesMinor), standardPieces: standardPieces(standard) };
  });
  // 4. Sort by margin, lowest last; lines without a margin after those.
  rows.sort((a, b) => (b.marginMinor ?? -Infinity) - (a.marginMinor ?? -Infinity) || a.key.localeCompare(b.key));

  // The total's cost and margin cover the lines with a known cost only; its sales cover every line.
  const known = rows.filter((r) => r.costMinor !== null);
  const add = (list: readonly MarginRow[], of: (r: MarginRow) => number) => list.reduce((n, r) => n + of(r), 0);
  const none = rows.length > 0 && known.length === 0;
  const costMinor = none ? null : add(known, (r) => r.costMinor!);
  const marginMinor = none ? null : add(known, (r) => r.marginMinor!);
  const total: MarginRow = {
    key: "total",
    pieces: add(rows, (r) => r.pieces),
    salesMinor: add(rows, (r) => r.salesMinor),
    costMinor,
    marginMinor,
    marginPct: pct(marginMinor, add(known, (r) => r.salesMinor)),
    standardPieces: standardPieces(allStandard),
  };
  return { rows, total };
}
