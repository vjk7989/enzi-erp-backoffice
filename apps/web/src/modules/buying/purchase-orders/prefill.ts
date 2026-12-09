import { localToday } from "@enzi/domain/dates";
import type { Rfq } from "@enzi/domain/procurement/quote-request";
import type { Requisition } from "@enzi/domain/procurement/requisition";

export type PoPrefill = {
  supplierId?: string;
  currency?: string;
  fxRate?: number;
  paymentTerms?: string;
  purpose: string;
  notes: string;
  lines: { materialId: string; qty: number; uom: "m" | "kg" | "roll" | "pcs"; rate?: number; dueDate: string }[];
  /** Free-text lines have no material to order, so they are left for the buyer to add. */
  skipped: number;
};

/** A calendar date plus whole days, on the local calendar. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return localToday(new Date(y, m - 1, d + days));
}

/** The awarded supplier's quote becomes the order: their currency and rate, the quoted rates per line, due on the lead time. */
export function prefillFromQuote(rfq: Rfq, today: string, paymentTerms?: string): PoPrefill | undefined {
  const quote = rfq.quotes.find((q) => q.supplierId === rfq.awardedSupplierId);
  if (!quote) return undefined;
  const lines = rfq.lines.filter((l) => l.materialId);
  return {
    supplierId: quote.supplierId,
    currency: quote.currency,
    fxRate: quote.fxToInr,
    paymentTerms,
    purpose: rfq.title,
    notes: `Raised from quote ${rfq.number}.`,
    lines: lines.map((l) => ({
      materialId: l.materialId!,
      qty: l.qty,
      uom: l.uom,
      rate: quote.rates[l.id],
      dueDate: addDays(today, quote.leadTimeDays),
    })),
    skipped: rfq.lines.length - lines.length,
  };
}

export function prefillFromRequisition(req: Requisition): PoPrefill {
  const lines = req.lines.filter((l) => l.materialId);
  return {
    purpose: req.reason,
    notes: `Raised from requisition ${req.number}.`,
    lines: lines.map((l) => ({ materialId: l.materialId!, qty: l.qty, uom: l.uom, dueDate: req.neededBy })),
    skipped: req.lines.length - lines.length,
  };
}
