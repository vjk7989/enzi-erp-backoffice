import { z } from "zod";

import { can } from "../access";
import { AttachmentSchema } from "./attachment";
import { UOMS, type UserRole } from "../masters";
import { round2, type PurchaseOrder } from "./purchase-order";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "./requisition";

export const INVOICE_STATUSES = ["draft", "matched", "difference", "approved", "paid", "on-hold"] as const;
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
  /** Why a difference was accepted when the invoice was approved. */
  resolution: z.string().optional(),
  lines: z.array(InvoiceLineSchema).min(1, "Add at least one line"),
  history: z.array(HistoryEntrySchema),
  attachments: z.array(AttachmentSchema).optional(),
});
export type SupplierInvoice = z.infer<typeof SupplierInvoiceSchema>;
export type InvoicePatch = Partial<Pick<SupplierInvoice, "status" | "heldFrom" | "holdReason" | "resolution" | "history">>;

const r2 = round2;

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
 * Only invoices that come before this one (and are not drafts) count as already billed, so each over-billed unit is flagged once.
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
  if (other.id === invoice.id || other.status === "draft") return false;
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
export function invoicedByLine(invoices: readonly Pick<SupplierInvoice, "lines">[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const inv of invoices) for (const l of inv.lines) out[l.poLineId] = r2((out[l.poLineId] ?? 0) + l.qty);
  return out;
}


export const canMatchInvoice = (user: { role: string } | null | undefined) => can(user as { role: UserRole } | null | undefined, "invoice.match");
/** Finance and the founder approve, hold, release and pay. */
export const canDecideInvoice = (user: { role: string } | null | undefined) => can(user as { role: UserRole } | null | undefined, "invoice.decide");

/** Draft → matched or difference, from the three-way match. */
export function runMatch(invoice: SupplierInvoice, match: InvoiceMatch, ctx: Ctx): Result<InvoicePatch> {
  if (!canMatchInvoice(ctx.user)) return { ok: false, error: "Only sourcing, finance or the founder can match an invoice." };
  if (invoice.status !== "draft") return { ok: false, error: "Only a draft invoice is matched." };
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
