import { z } from "zod";

import { can } from "../access";
import { TdsSchema } from "../finance/tds";
import { AttachmentSchema } from "./attachment";
import { UOMS, type UserRole } from "../masters";
import { round2, type PurchaseOrder } from "./purchase-order";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "./requisition";

export const INVOICE_STATUSES = ["draft", "matched", "difference", "approved", "paid", "on-hold", "rejected"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const InvoiceLineSchema = z.object({
  poLineId: z.string().min(1),
  materialId: z.string().min(1),
  uom: z.enum(UOMS),
  /** Quantity the supplier billed. */
  qty: z.number().min(0, "A quantity cannot be negative"),
  /** Rate the supplier billed, in the order's currency. */
  rate: z.number().min(0, "A rate cannot be negative"),
});
export type InvoiceLine = z.infer<typeof InvoiceLineSchema>;

export const SupplierInvoiceSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  /** The number printed on the supplier's invoice. */
  supplierRef: z.string().trim().min(1, "Enter the number on the supplier's invoice"),
  poId: z.string().min(1),
  supplierId: z.string().min(1),
  invoiceDate: isoDate,
  dueDate: isoDate,
  status: z.enum(INVOICE_STATUSES),
  /** Where an on-hold invoice goes back to when released. */
  heldFrom: z.enum(INVOICE_STATUSES).optional(),
  holdReason: z.string().optional(),
  rejectReason: z.string().optional(),
  /** Why a difference was accepted when the invoice was approved. */
  resolution: z.string().optional(),
  lines: z.array(InvoiceLineSchema).min(1, "Add at least one line"),
  history: z.array(HistoryEntrySchema),
  attachments: z.array(AttachmentSchema).optional(),
  /** Frozen at approval. */
  tds: TdsSchema.optional(),
});
export type SupplierInvoice = z.infer<typeof SupplierInvoiceSchema>;
export type InvoicePatch = Partial<Pick<SupplierInvoice, "status" | "heldFrom" | "holdReason" | "rejectReason" | "resolution" | "history" | "tds">>;

const r2 = round2;

/** Every invoice that still counts: not rejected. */
export const countedInvoices = <T extends { status?: InvoiceStatus }>(all: readonly T[]): T[] => all.filter((i) => i.status !== "rejected");

export interface LineMatch {
  poLineId: string;
  orderedQty: number;
  receivedQty: number;
  /** Received and not yet billed by the other invoices on the order. */
  payableQty: number;
  invoicedQty: number;
  poRate: number;
  invoicedRate: number;
  /** Billed minus what we owe, in the order's currency; positive means over-billed. */
  difference: number;
  differenceInclTax: number;
  taxPct: number;
}

export interface InvoiceMatch {
  status: "matched" | "difference";
  lines: LineMatch[];
  difference: number;
  differenceInclTax: number;
}

/**
 * Three-way match: what the order priced, what arrived, what the supplier billed.
 * Only invoices that come before this one (and are not drafts or rejected) count as already billed, so each over-billed unit is flagged once.
 * Quantity above what is received and not yet billed is charged at the billed rate; quantity within it is
 * compared at the order's rate. Billing less than received is not a difference (the rest is billed later).
 */
type Billing = Pick<SupplierInvoice, "id" | "lines"> & Partial<Pick<SupplierInvoice, "invoiceDate" | "number" | "createdAt" | "status">>;

/** The order invoices are checked in: by invoice date, then number, then when they were saved. */
const position = (i: Billing) => [i.invoiceDate ?? "", i.number ?? "", i.createdAt ?? ""].join("\u0000");

/**
 * An invoice with no date (one still being typed) is later than every saved one. When date, number and save time
 * all tie, the order of the list decides, and an invoice that is not in the list comes last.
 */
function comesBefore(other: Billing, invoice: Billing, list: readonly Billing[]): boolean {
  if (other.id === invoice.id || other.status === "draft" || other.status === "rejected") return false;
  if (invoice.invoiceDate === undefined) return true;
  const a = position(other);
  const b = position(invoice);
  if (a !== b) return a < b;
  const at = list.findIndex((x) => x.id === invoice.id);
  return at < 0 || list.findIndex((x) => x.id === other.id) < at;
}

export function matchInvoice(po: Pick<PurchaseOrder, "lines">, invoice: Billing, others: readonly Billing[] = []): InvoiceMatch {
  const lines = invoice.lines.map((il): LineMatch => {
    const pl = po.lines.find((l) => l.id === il.poLineId);
    const billedElsewhere = others
      .filter((o) => comesBefore(o, invoice, others))
      .flatMap((o) => o.lines)
      .filter((l) => l.poLineId === il.poLineId)
      .reduce((s, l) => s + l.qty, 0);
    const received = pl?.receivedQty ?? 0;
    const payable = Math.max(0, r2(received - billedElsewhere));
    const poRate = pl?.rate ?? 0;
    const taxPct = pl?.taxPct ?? 0;
    const within = Math.min(il.qty, payable);
    const over = il.qty - within;
    const difference = r2(over * il.rate + within * (il.rate - poRate));
    return {
      poLineId: il.poLineId,
      orderedQty: pl?.qty ?? 0,
      receivedQty: received,
      payableQty: payable,
      invoicedQty: il.qty,
      poRate,
      invoicedRate: il.rate,
      difference,
      differenceInclTax: r2(difference + r2((difference * taxPct) / 100)),
      taxPct,
    };
  });
  const difference = r2(lines.reduce((s, l) => s + l.difference, 0));
  return {
    status: lines.every((l) => l.difference === 0) ? "matched" : "difference",
    lines,
    difference,
    differenceInclTax: r2(lines.reduce((s, l) => s + l.differenceInclTax, 0)),
  };
}

export const invoiceSubtotal = (inv: Pick<SupplierInvoice, "lines">) => r2(inv.lines.reduce((s, l) => s + l.qty * l.rate, 0));

/** Quantity billed per order line across invoices; this is what an order line's "invoiced" shows. */
export function invoicedByLine(invoices: readonly (Pick<SupplierInvoice, "lines"> & { status?: InvoiceStatus })[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const inv of countedInvoices(invoices)) for (const l of inv.lines) out[l.poLineId] = r2((out[l.poLineId] ?? 0) + l.qty);
  return out;
}


export const canMatchInvoice = (user: { role: string } | null | undefined) => can(user as { role: UserRole } | null | undefined, "invoice.match");
/** Finance and the founder approve, hold, release and pay. */
export const canDecideInvoice = (user: { role: string } | null | undefined) => can(user as { role: UserRole } | null | undefined, "invoice.decide");

/** Demo default (ENZI to confirm): a difference is tolerated within both the percent of the billed total with tax and the amount. */
export const INVOICE_TOLERANCE: Record<string, { pct: number; abs: number }> = {
  INR: { pct: 0.5, abs: 500 },
  USD: { pct: 0.5, abs: 6 },
  EUR: { pct: 0.5, abs: 5 },
  SGD: { pct: 0.5, abs: 8 },
  CNY: { pct: 0.5, abs: 40 },
};

/** What the supplier billed, tax included. */
export const billedInclTax = (match: Pick<InvoiceMatch, "lines">) =>
  r2(match.lines.reduce((s, l) => {
    const net = r2(l.invoicedQty * l.invoicedRate);
    return s + net + r2((net * l.taxPct) / 100);
  }, 0));

/** The most a difference may be and still be tolerated; a currency without a band must match exactly. */
export function toleranceBand(billed: number, currency: string): number {
  const t = INVOICE_TOLERANCE[currency];
  return t ? r2(Math.min((billed * t.pct) / 100, t.abs)) : 0;
}

/** A difference within the band, with no line billing more than it may pay. */
export function invoiceTolerated(match: InvoiceMatch, currency: string): boolean {
  if (match.status !== "difference") return false;
  if (match.lines.some((l) => l.invoicedQty > l.payableQty)) return false;
  return Math.abs(match.differenceInclTax) <= toleranceBand(billedInclTax(match), currency);
}

/** Why a line differs, or nothing when it agrees. */
export function lineCause(l: Pick<LineMatch, "invoicedQty" | "payableQty" | "invoicedRate" | "poRate">): string | undefined {
  if (l.invoicedQty > l.payableQty) return "Billed more than delivered";
  if (l.invoicedRate !== l.poRate) return "Rate differs from the order";
  return undefined;
}

/** Supplier document numbers compare by this: lower case, without spaces, "-", "/", "." and "_". */
export const refKey = (s: string) => s.toLowerCase().replace(/[\s\-/._]/g, "");

/** Refuses a supplier number that another record of the same supplier already has; a rejected one frees its number. */
export function duplicateRefProblem(supplierId: string, ref: string, existing: readonly { supplierId: string; supplierRef: string; status?: InvoiceStatus }[]): string | undefined {
  const key = refKey(ref);
  return countedInvoices(existing).some((i) => i.supplierId === supplierId && refKey(i.supplierRef) === key) ? "This supplier invoice number is already recorded." : undefined;
}

const money = (n: number, currency: string) =>
  currency === "INR" ? `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${currency} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The difference and the band, formatted for the resolution, the history and the toast. */
export const toleranceFigures = (match: InvoiceMatch, currency: string) => ({
  diff: money(Math.abs(match.differenceInclTax), currency),
  band: money(toleranceBand(billedInclTax(match), currency), currency),
});

/** Draft → matched or difference, from the three-way match. With the currency, a difference within the band is matched. */
export function runMatch(invoice: SupplierInvoice, match: InvoiceMatch, ctx: Ctx, opts?: { currency: string }): Result<InvoicePatch> {
  if (!canMatchInvoice(ctx.user)) return { ok: false, error: "Only sourcing, finance or the founder can match an invoice." };
  if (invoice.status !== "draft") return { ok: false, error: "Only a draft invoice is matched." };
  if (opts && invoiceTolerated(match, opts.currency)) {
    const { diff, band } = toleranceFigures(match, opts.currency);
    return {
      ok: true,
      patch: {
        status: "matched",
        resolution: `Within the invoice tolerance: ${diff} of ${band} allowed.`,
        history: [...invoice.history, historyEntry(ctx, `${ctx.user.name} matched the invoice within tolerance: it differs by ${diff}, ${band} is allowed.`)],
      },
    };
  }
  const text =
    match.status === "matched"
      ? `${ctx.user.name} matched the invoice to the order and the delivery.`
      : `${ctx.user.name} matched the invoice: it differs from the order and the delivery.`;
  return { ok: true, patch: { status: match.status, history: [...invoice.history, historyEntry(ctx, text)] } };
}

const NEXT: Record<InvoiceStatus, readonly InvoiceStatus[]> = {
  draft: [],
  matched: ["approved", "on-hold"],
  difference: ["approved", "on-hold"],
  approved: ["paid", "on-hold"],
  paid: [],
  "on-hold": [],
  rejected: [],
};

/** Approve, hold or pay. A difference can be approved only with a note saying why it is accepted. */
export function transitionInvoice(
  invoice: SupplierInvoice,
  to: "approved" | "paid" | "on-hold",
  ctx: Ctx,
  opts: { note?: string } = {},
): Result<InvoicePatch> {
  if (!canDecideInvoice(ctx.user)) return { ok: false, error: "Only finance or the founder can do that." };
  if (!NEXT[invoice.status].includes(to)) return { ok: false, error: `A ${invoice.status.replace("-", " ")} invoice cannot become ${to.replace("-", " ")}.` };
  const note = opts.note?.trim();
  if (to === "on-hold") {
    if (!note) return { ok: false, error: "Say why the payment is held." };
    return {
      ok: true,
      patch: {
        status: "on-hold",
        heldFrom: invoice.status,
        holdReason: note,
        history: [...invoice.history, historyEntry(ctx, `${ctx.user.name} held the payment: ${note}`)],
      },
    };
  }
  if (to === "approved" && invoice.status === "difference" && !note) {
    return { ok: false, error: "Say why the difference is accepted before approving." };
  }
  const text =
    to === "approved"
      ? `${ctx.user.name} approved the invoice${invoice.status === "difference" ? ` and accepted the difference: ${note}` : ""}.`
      : `${ctx.user.name} marked the invoice as paid.`;
  return {
    ok: true,
    patch: {
      status: to,
      ...(to === "approved" && invoice.status === "difference" ? { resolution: note } : {}),
      history: [...invoice.history, historyEntry(ctx, text)],
    },
  };
}

/** Back from on-hold to where it was. */
export function releaseInvoice(invoice: SupplierInvoice, ctx: Ctx): Result<InvoicePatch> {
  if (!canDecideInvoice(ctx.user)) return { ok: false, error: "Only finance or the founder can do that." };
  if (invoice.status !== "on-hold") return { ok: false, error: "This invoice is not on hold." };
  return {
    ok: true,
    patch: {
      status: invoice.heldFrom && invoice.heldFrom !== "on-hold" ? invoice.heldFrom : "draft",
      heldFrom: undefined,
      holdReason: undefined,
      history: [...invoice.history, historyEntry(ctx, `${ctx.user.name} released the payment hold.`)],
    },
  };
}

/** Final. Allowed from draft, matched, difference, or on hold from one of those. */
export function rejectInvoice(invoice: SupplierInvoice, reason: string, ctx: Ctx): Result<InvoicePatch> {
  if (!canDecideInvoice(ctx.user)) return { ok: false, error: "Only finance or the founder can do that." };
  if (invoice.status === "paid") return { ok: false, error: "A paid invoice cannot be rejected." };
  if (invoice.status === "approved" || (invoice.status === "on-hold" && invoice.heldFrom === "approved")) {
    return { ok: false, error: "This invoice is approved and in the books; ask the supplier for a credit note." };
  }
  if (invoice.status === "rejected") return { ok: false, error: "This invoice is already rejected." };
  const why = reason.trim();
  if (!why) return { ok: false, error: "Say why the invoice is rejected." };
  return {
    ok: true,
    patch: {
      status: "rejected",
      rejectReason: why,
      heldFrom: undefined,
      holdReason: undefined,
      history: [...invoice.history, historyEntry(ctx, `${ctx.user.name} rejected the invoice: ${why}`)],
    },
  };
}
