import { z } from "zod";

import { can } from "../access";
import { localToday } from "../dates";
import { UOMS } from "../masters";
import {
  HistoryEntrySchema,
  historyEntry,
  isoDate,
  recordFields,
  type Ctx,
  type Result,
} from "./requisition";
import { isCommitted, round2, type PurchaseOrder } from "./purchase-order";

export const RFQ_STATUSES = ["draft", "sent", "quotes-in", "awarded", "cancelled"] as const;
export type RfqStatus = (typeof RFQ_STATUSES)[number];

export const RfqLineSchema = z.object({
  id: z.string().min(1),
  materialId: z.string().min(1).optional(),
  description: z.string().trim().min(1, "Say what is needed"),
  qty: z.number().positive("Quantity must be more than zero"),
  uom: z.enum(UOMS),
});
export type RfqLine = z.infer<typeof RfqLineSchema>;

export const SupplierQuoteSchema = z.object({
  supplierId: z.string().min(1),
  receivedAt: isoDate,
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Rupees per one unit of the quote currency; 1 for INR. */
  fxToInr: z.number().positive(),
  leadTimeDays: z.number().int().min(0),
  validUntil: isoDate,
  note: z.string().optional(),
  /** Why this quote lost, saved when the award is made. */
  rejectReason: z.string().optional(),
  /** Unit rate in the quote currency, by RFQ line id. A line with no rate was not quoted. */
  rates: z.record(z.string(), z.number().positive()),
});
export type SupplierQuote = z.infer<typeof SupplierQuoteSchema>;

export const RfqSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  requisitionId: z.string().min(1).optional(),
  title: z.string().trim().min(1, "Say what you are asking for"),
  dueDate: isoDate,
  supplierIds: z.array(z.string().min(1)),
  lines: z.array(RfqLineSchema).min(1, "Add at least one line"),
  quotes: z.array(SupplierQuoteSchema),
  comparisonNote: z.string().optional(),
  awardedSupplierId: z.string().optional(),
  /** Per-line award: the supplier each line went to, by RFQ line id. */
  awards: z.record(z.string(), z.string()).optional(),
  /** The draft purchase orders an award created. */
  poIds: z.array(z.string()).optional(),
  status: z.enum(RFQ_STATUSES),
  history: z.array(HistoryEntrySchema),
});
export type Rfq = z.infer<typeof RfqSchema>;

type Quoted = Pick<Rfq, "lines" | "quotes">;

export type QuoteTotal = {
  supplierId: string;
  /** Line total in rupees (paise precision), by line id; missing when the line was not quoted. */
  lineInr: Record<string, number>;
  /** Total in rupees; null when any line was not quoted, so it cannot be compared fairly. */
  totalInr: number | null;
};

const toPaise = (rupees: number) => Math.round(rupees * 100);

export function quoteTotals({ lines, quotes }: Quoted): QuoteTotal[] {
  return quotes.map((q) => {
    const lineInr: Record<string, number> = {};
    for (const l of lines) {
      const rate = q.rates[l.id];
      if (rate !== undefined) lineInr[l.id] = toPaise(l.qty * rate * q.fxToInr) / 100;
    }
    const complete = lines.every((l) => lineInr[l.id] !== undefined);
    const totalPaise = lines.reduce((sum, l) => sum + toPaise(lineInr[l.id] ?? 0), 0);
    return { supplierId: q.supplierId, lineInr, totalInr: complete ? totalPaise / 100 : null };
  });
}

const cheapest = (entries: { supplierId: string; value: number }[]): string[] => {
  if (entries.length === 0) return [];
  const low = Math.min(...entries.map((e) => toPaise(e.value)));
  return entries.filter((e) => toPaise(e.value) === low).map((e) => e.supplierId);
};

export type Comparison = {
  totals: QuoteTotal[];
  /** Every supplier tied for the lowest rupee total on a line; empty when nobody quoted it. */
  cheapestByLine: Record<string, string[]>;
  /** Every supplier tied for the lowest total among quotes that cover all lines. */
  cheapestOverall: string[];
};

/** The prices of a quote stop holding after `validUntil`. */
export const isExpired = (quote: Pick<SupplierQuote, "validUntil">, today: string) => quote.validUntil < today;

/** A quote that came in after the request's answer-by date. It is still accepted, but labelled. */
export const isLateQuote = (rfq: Pick<Rfq, "dueDate">, quote: Pick<SupplierQuote, "receivedAt">) => quote.receivedAt > rfq.dueDate;

/** Cheapest and overall winners leave out expired quotes: they cannot win. */
export function compareQuotes(rfq: Quoted, today: string = localToday()): Comparison {
  const totals = quoteTotals(rfq);
  const valid = (supplierId: string) => !isExpired(rfq.quotes.find((q) => q.supplierId === supplierId)!, today);
  const cheapestByLine: Record<string, string[]> = {};
  for (const l of rfq.lines) {
    cheapestByLine[l.id] = cheapest(
      totals.flatMap((t) => (t.lineInr[l.id] === undefined || !valid(t.supplierId) ? [] : [{ supplierId: t.supplierId, value: t.lineInr[l.id] }])),
    );
  }
  const cheapestOverall = cheapest(
    totals.flatMap((t) => (t.totalInr === null || !valid(t.supplierId) ? [] : [{ supplierId: t.supplierId, value: t.totalInr }])),
  );
  return { totals, cheapestByLine, cheapestOverall };
}

export type RfqPatch = Partial<Pick<Rfq, "status" | "history" | "quotes" | "awardedSupplierId" | "comparisonNote" | "awards" | "poIds">>;

const buyersOnly = { ok: false, error: "Only sourcing or the founder can do that." } as const;

export function sendRfq(rfq: Rfq, ctx: Ctx): Result<RfqPatch> {
  if (!can(ctx.user, "quote.manage")) return buyersOnly;
  if (rfq.status !== "draft") return { ok: false, error: "Only a draft can be sent to suppliers." };
  if (rfq.supplierIds.length === 0) return { ok: false, error: "Choose at least one supplier to ask." };
  const n = rfq.supplierIds.length;
  return {
    ok: true,
    patch: {
      status: "sent",
      history: [...rfq.history, historyEntry(ctx, `${ctx.user.name} sent the request to ${n} ${n === 1 ? "supplier" : "suppliers"}.`)],
    },
  };
}

/** Record, or replace, one supplier's quote. */
export function recordQuote(rfq: Rfq, quote: SupplierQuote, supplierName: string, ctx: Ctx): Result<RfqPatch> {
  if (!can(ctx.user, "quote.manage")) return buyersOnly;
  if (rfq.status !== "sent" && rfq.status !== "quotes-in") {
    return { ok: false, error: "Quotes can be recorded once the request has been sent, and before it is awarded." };
  }
  if (!rfq.supplierIds.includes(quote.supplierId)) {
    return { ok: false, error: "That supplier was not asked for a quote." };
  }
  const lineIds = new Set(rfq.lines.map((l) => l.id));
  const rated = Object.keys(quote.rates);
  if (rated.length === 0 || rated.some((id) => !lineIds.has(id))) {
    return { ok: false, error: "Enter a rate for at least one line of this request." };
  }
  return {
    ok: true,
    patch: {
      status: "quotes-in",
      quotes: [...rfq.quotes.filter((q) => q.supplierId !== quote.supplierId), quote],
      history: [...rfq.history, historyEntry(ctx, `${ctx.user.name} recorded a quote from ${supplierName} (${rated.length} of ${rfq.lines.length} lines)${isLateQuote(rfq, quote) ? ", late" : ""}.`)],
    },
  };
}

/** Award to one supplier whose quote covers every line. */
export function awardRfq(rfq: Rfq, supplierId: string, supplierName: string, ctx: Ctx, note?: string, today: string = localToday()): Result<RfqPatch> {
  if (!can(ctx.user, "quote.award")) return buyersOnly;
  if (rfq.status !== "quotes-in") return { ok: false, error: "Only a request with quotes in can be awarded." };
  const total = quoteTotals(rfq).find((t) => t.supplierId === supplierId);
  if (!total) return { ok: false, error: "That supplier has not sent a quote." };
  if (total.totalInr === null) return { ok: false, error: "That quote does not cover every line, so it cannot be awarded." };
  if (isExpired(rfq.quotes.find((q) => q.supplierId === supplierId)!, today)) {
    return { ok: false, error: "That quote has expired, so it cannot be awarded." };
  }
  const trimmed = note?.trim();
  return {
    ok: true,
    patch: {
      status: "awarded",
      awardedSupplierId: supplierId,
      ...(trimmed ? { comparisonNote: trimmed } : {}),
      history: [...rfq.history, historyEntry(ctx, `${ctx.user.name} awarded the request to ${supplierName}${trimmed ? `: ${trimmed}` : "."}`)],
    },
  };
}

export type AwardGroup = { supplierId: string; lineIds: string[]; why: string };

/** Each line's default winner: the cheapest valid quote in rupees. A line with no valid quote has none. */
export function defaultPicks(rfq: Quoted, today: string = localToday()): Record<string, string> {
  const picks: Record<string, string> = {};
  for (const [lineId, ids] of Object.entries(compareQuotes(rfq, today).cheapestByLine)) if (ids[0]) picks[lineId] = ids[0];
  return picks;
}

/**
 * Award every line to the supplier picked for it. One group per supplier, in RFQ line order, each with the sentence
 * for the purchase order: cheapest, fastest, or the typed reason (needed when neither holds).
 */
export function awardByLine(
  rfq: Rfq,
  picks: Record<string, string>,
  rejectReasons: Record<string, string>,
  supplierName: (id: string) => string,
  ctx: Ctx,
  note?: string,
  today: string = localToday(),
): Result<RfqPatch & { groups: AwardGroup[] }> {
  if (!can(ctx.user, "quote.award")) return buyersOnly;
  if (rfq.status !== "quotes-in") return { ok: false, error: "Only a request with quotes in can be awarded." };
  const cmp = compareQuotes(rfq, today);
  const typed = note?.trim();
  const bySupplier = new Map<string, string[]>();
  for (const l of rfq.lines) {
    const supplierId = picks[l.id];
    const quote = rfq.quotes.find((q) => q.supplierId === supplierId);
    if (!quote || quote.rates[l.id] === undefined) return { ok: false, error: `Choose a supplier that quoted "${l.description}".` };
    if (isExpired(quote, today)) return { ok: false, error: `${supplierName(supplierId)}'s quote has expired, so it cannot win "${l.description}".` };
    bySupplier.set(supplierId, [...(bySupplier.get(supplierId) ?? []), l.id]);
  }
  const groups: AwardGroup[] = [];
  for (const [supplierId, lineIds] of bySupplier) {
    const quote = rfq.quotes.find((q) => q.supplierId === supplierId)!;
    const cheapestAll = lineIds.every((id) => cmp.cheapestByLine[id]?.includes(supplierId));
    const valid = rfq.quotes.filter((q) => !isExpired(q, today) && lineIds.every((id) => q.rates[id] !== undefined));
    const fastest = valid.every((q) => quote.leadTimeDays <= q.leadTimeDays);
    if (!typed && !cheapestAll && !fastest) {
      return { ok: false, error: `Say why ${supplierName(supplierId)} was chosen when they are neither the cheapest nor the fastest.` };
    }
    const why = typed ? `Chosen: ${typed}` : cheapestAll ? "Chosen because it was the cheapest valid quote." : "Chosen because it was the fastest valid quote.";
    groups.push({ supplierId, lineIds, why });
  }
  const quotes = rfq.quotes.map((q) => {
    const reason = rejectReasons[q.supplierId]?.trim();
    return !bySupplier.has(q.supplierId) && reason ? { ...q, rejectReason: reason } : q;
  });
  const names = groups.map((g) => supplierName(g.supplierId)).join(", ");
  return {
    ok: true,
    patch: {
      status: "awarded",
      quotes,
      awards: picks,
      ...(groups.length === 1 ? { awardedSupplierId: groups[0].supplierId } : {}),
      ...(typed ? { comparisonNote: typed } : {}),
      history: [...rfq.history, historyEntry(ctx, `${ctx.user.name} awarded the request line by line to ${names}.`)],
      groups,
    },
  };
}

/** The latest rate paid for a material, in rupees, from orders that are placed (not drafts, waiting for approval or cancelled). */
export function lastPaid(
  pos: readonly Pick<PurchaseOrder, "status" | "orderDate" | "fxRate" | "number" | "lines">[],
  materialId: string,
): { rateInr: number; poNumber: string; date: string } | undefined {
  let best: { rateInr: number; poNumber: string; date: string } | undefined;
  for (const p of pos) {
    if (!isCommitted(p)) continue;
    const line = p.lines.find((l) => l.materialId === materialId);
    if (!line || line.rate <= 0 || (best && best.date > p.orderDate)) continue;
    best = { rateInr: round2(line.rate * p.fxRate), poNumber: p.number, date: p.orderDate };
  }
  return best;
}

const roundHalfAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

/** Whole-percent difference of a rupee rate against the last paid rate; 0 means the same. */
export const pctVsLastPaid = (rateInr: number, lastInr: number) => roundHalfAway(((rateInr - lastInr) / lastInr) * 100);

export function cancelRfq(rfq: Rfq, ctx: Ctx): Result<RfqPatch> {
  if (!can(ctx.user, "quote.manage")) return buyersOnly;
  if (rfq.status === "awarded" || rfq.status === "cancelled") {
    return { ok: false, error: `A ${rfq.status} request cannot be cancelled.` };
  }
  return {
    ok: true,
    patch: { status: "cancelled", history: [...rfq.history, historyEntry(ctx, `${ctx.user.name} cancelled the request.`)] },
  };
}
