import { z } from "zod";
import { GST_REGISTRATIONS, GSTIN_FORMAT, type GstRegistration } from "./gst";

export const NUMBER_SERIES = ["W", "BD", "KM", "IN", "JH", "CN"] as const;
export type NumberSeries = (typeof NUMBER_SERIES)[number];
/** W = web tax invoice, BD, KM, IN, JH = till tax invoice of Bandra, Khan Market, Indiranagar, Jubilee Hills, CN = credit note. */
const SEQ_WIDTH: Record<NumberSeries, number> = { W: 6, BD: 5, KM: 5, IN: 5, JH: 5, CN: 5 };

/** Indian financial year (April to March) of a YYYY-MM-DD date, e.g. 2026-12-11 gives "2627". */
export function financialYear(date: string): string {
  const [y, m] = date.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(-2)}${String(start + 1).slice(-2)}`;
}

/**
 * The next number for a GSTIN x financial year x series, like MH-W-2627-000001 (16 characters at most).
 * Takes one more than the highest number ever issued, so a number is never reused, even after a gap.
 */
export function nextNumber(scope: { gstin: string; fy: string; series: NumberSeries }, existing: readonly string[], registrations: readonly GstRegistration[] = GST_REGISTRATIONS): string {
  const reg = registrations.find((r) => r.gstin === scope.gstin);
  if (!reg) throw new Error(`Unknown GSTIN ${scope.gstin}`);
  if (!/^\d{4}$/.test(scope.fy)) throw new Error(`Bad financial year ${scope.fy}`);
  const prefix = `${reg.state}-${scope.series}-${scope.fy}-`;
  const width = SEQ_WIDTH[scope.series];
  let max = 0;
  for (const n of existing) {
    if (!n.startsWith(prefix)) continue;
    const tail = n.slice(prefix.length);
    if (tail.length === width && /^\d+$/.test(tail)) max = Math.max(max, Number(tail));
  }
  const seq = max + 1;
  if (String(seq).length > width) throw new Error(`Series ${prefix} is full`);
  return prefix + String(seq).padStart(width, "0");
}

const money = z.number().min(0);

export const InvoiceLineSchema = z.object({
  description: z.string().min(1),
  hsn: z.string().min(1),
  qty: z.number().int().positive(),
  taxable: money,
  rate: z.number(),
  cgst: money,
  sgst: money,
  igst: money,
  total: money,
});

export const InvoiceTotalsSchema = z.object({ taxable: money, cgst: money, sgst: money, igst: money, total: money });

const party = z.object({ name: z.string().min(1), gstin: z.string().regex(GSTIN_FORMAT).optional(), address: z.string().min(1) });
const placeOfSupply = z.object({ name: z.string().min(1), stateCode: z.string().length(2) });

const document = z.object({
  id: z.string().min(1),
  number: z.string().max(16),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  supplierGstin: z.string().regex(GSTIN_FORMAT),
  supplierAddress: z.string().min(1),
  recipient: party,
  placeOfSupply,
  lines: z.array(InvoiceLineSchema).min(1),
  totals: InvoiceTotalsSchema,
});

/** Rule 46 tax invoice. */
export const TaxInvoiceSchema = document;
export type TaxInvoice = z.infer<typeof TaxInvoiceSchema>;

/** Rule 53 credit note: also names the invoice it corrects. */
export const CreditNoteSchema = document.extend({
  originalInvoiceNumber: z.string().min(1),
  originalInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type CreditNote = z.infer<typeof CreditNoteSchema>;
