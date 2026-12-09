import { z } from "zod";
import { nextNumber, UOMS, type UserRole } from "../masters";
import type { PoLine, PurchaseOrder } from "./purchase-order";
import type { Receipt } from "./receipt";
import { BUYER_ROLES, HistoryEntrySchema, historyEntry, isoDate, recordFields, type Actor, type Ctx, type Result } from "./requisition";

export const RETURN_TYPES = ["debit-note", "credit-note-request", "goods-return"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];

export const RETURN_TYPE_LABELS: Record<ReturnType, string> = {
  "debit-note": "Debit note",
  "credit-note-request": "Credit note request",
  "goods-return": "Goods return",
};

const PREFIX: Record<ReturnType, string> = { "debit-note": "DN", "credit-note-request": "CNR", "goods-return": "GRT" };

export const RETURN_STATUSES = ["raised", "acknowledged", "settled"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export const ReturnLineSchema = z.object({
  /** The order line this comes from, when it is raised from an order or a receipt. */
  poLineId: z.string().optional(),
  materialId: z.string().optional(),
  description: z.string().min(1, "Say what this line is"),
  qty: z.number().positive("Enter a quantity above zero"),
  uom: z.enum(UOMS),
  rate: z.number().min(0),
  taxPct: z.number().min(0).max(100),
});
export type ReturnLine = z.infer<typeof ReturnLineSchema>;

export const ReturnNoteSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  type: z.enum(RETURN_TYPES),
  supplierId: z.string().min(1),
  poId: z.string().min(1, "Choose the purchase order"),
  receiptId: z.string().optional(),
  /** Only the id: invoices live on their own screens. */
  invoiceId: z.string().optional(),
  lines: z.array(ReturnLineSchema).min(1, "Add at least one line"),
  reason: z.string().trim().min(1, "Say why"),
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Rate to rupees, 1 for INR. */
  fxRate: z.number().positive(),
  status: z.enum(RETURN_STATUSES),
  raisedOn: isoDate,
  history: z.array(HistoryEntrySchema),
});
export type ReturnNote = z.infer<typeof ReturnNoteSchema>;

export const nextReturnNumber = (type: ReturnType, existing: readonly string[]) => nextNumber(PREFIX[type], existing);

/* ---------- amounts ---------- */

const r2 = (n: number) => Math.round(n * 100) / 100;

export const returnLineSubtotal = (l: Pick<ReturnLine, "qty" | "rate">) => r2(l.qty * l.rate);
export const returnLineTax = (l: Pick<ReturnLine, "qty" | "rate" | "taxPct">) => r2((returnLineSubtotal(l) * l.taxPct) / 100);

/** Quantity times rate, plus tax; `totalInr` uses the note's own rate. */
export function returnTotals(n: Pick<ReturnNote, "lines" | "fxRate">) {
  const subtotal = r2(n.lines.reduce((s, l) => s + returnLineSubtotal(l), 0));
  const tax = r2(n.lines.reduce((s, l) => s + returnLineTax(l), 0));
  const total = r2(subtotal + tax);
  return { subtotal, tax, total, totalInr: Math.round(total * n.fxRate) };
}

/* ---------- limits and prefill ---------- */

type Others = readonly Pick<ReturnNote, "id" | "type" | "lines">[];

/** A shortfall is claimed once, by a debit note or a credit note request; a goods return is counted on its own. */
const sameClaim = (a: ReturnType, b: ReturnType) => (a === "goods-return" ? b === "goods-return" : b !== "goods-return");

const claimed = (others: Others, type: ReturnType, poLineId: string, selfId?: string) =>
  others
    .filter((o) => sameClaim(o.type, type) && o.id !== selfId)
    .reduce((s, o) => s + o.lines.filter((l) => l.poLineId === poLineId).reduce((q, l) => q + l.qty, 0), 0);

/**
 * How much of an order line a note of this type can still cover.
 * Debit notes and credit note requests cover the shortfall (ordered minus received). A goods return covers what arrived
 * (the receipt's quantity when raised from a receipt). Quantities already on other notes that cover the same thing (a debit note and a credit note request share the shortfall) are taken off.
 */
export function availableQty(
  type: ReturnType,
  line: Pick<PoLine, "id" | "qty" | "receivedQty">,
  receipt: Pick<Receipt, "lines"> | undefined,
  others: Others,
  selfId?: string,
): number {
  const base =
    type === "goods-return"
      ? receipt
        ? receipt.lines.filter((l) => l.poLineId === line.id).reduce((s, l) => s + l.qty, 0)
        : line.receivedQty
      : Math.max(0, line.qty - line.receivedQty);
  return Math.max(0, r2(base - claimed(others, type, line.id, selfId)));
}

/** Lines to start from, one per order line that still has something to cover; a shortfall needs some goods in first. */
export function prefillLines(
  type: ReturnType,
  po: Pick<PurchaseOrder, "lines">,
  receipt: Pick<Receipt, "lines"> | undefined,
  others: Others,
  describe: (materialId: string) => string,
): ReturnLine[] {
  return po.lines
    .filter((l) => type === "goods-return" || l.receivedQty > 0)
    .map((l) => ({ l, qty: availableQty(type, l, receipt, others) }))
    .filter(({ qty }) => qty > 0)
    .map(({ l, qty }) => ({ poLineId: l.id, materialId: l.materialId, description: describe(l.materialId), qty, uom: l.uom, rate: l.rate, taxPct: l.taxPct }));
}

/** Sentences for every line that asks for more than the order or receipt allows; empty when it is fine. */
export function returnProblems(
  note: Pick<ReturnNote, "id" | "type" | "lines">,
  po: Pick<PurchaseOrder, "lines">,
  receipt: Pick<Receipt, "lines"> | undefined,
  others: Others,
): string[] {
  const out: string[] = [];
  for (const l of note.lines) {
    if (!l.poLineId) continue;
    const poLine = po.lines.find((p) => p.id === l.poLineId);
    if (!poLine) {
      out.push(`${l.description} is not on this purchase order.`);
      continue;
    }
    const max = availableQty(note.type, poLine, receipt, others, note.id);
    if (l.qty > max) {
      out.push(
        max === 0
          ? `Nothing is left to cover on ${l.description}.`
          : `${l.description}: at most ${max} ${l.uom} can be ${note.type === "goods-return" ? "returned" : "claimed"}, not ${l.qty}.`,
      );
    }
  }
  return out;
}

/* ---------- who and what next ---------- */

const SETTLERS: readonly UserRole[] = [...BUYER_ROLES, "finance"];
/** Sourcing, the founder, finance and the warehouse can raise one. */
export const canRaiseReturn = (user: Pick<Actor, "role">) => SETTLERS.includes(user.role) || user.role === "warehouse";
/** Sourcing, the founder and finance acknowledge and settle. */
export const canSettleReturn = (user: Pick<Actor, "role">) => SETTLERS.includes(user.role);

export const raisedHistory = (ctx: Ctx, n: Pick<ReturnNote, "type" | "number">) =>
  historyEntry(ctx, `${ctx.user.name} raised ${RETURN_TYPE_LABELS[n.type].toLowerCase()} ${n.number}.`);

type Patch = Pick<ReturnNote, "status" | "history">;

export function acknowledgeReturn(n: Pick<ReturnNote, "status" | "history">, ctx: Ctx): Result<Patch> {
  if (!canSettleReturn(ctx.user)) return { ok: false, error: "Only sourcing, finance or the founder can do that." };
  if (n.status !== "raised") return { ok: false, error: "Only a raised note can be acknowledged." };
  return { ok: true, patch: { status: "acknowledged", history: [...n.history, historyEntry(ctx, `${ctx.user.name} recorded that the supplier acknowledged it.`)] } };
}

export function settleReturn(n: Pick<ReturnNote, "status" | "history">, ctx: Ctx): Result<Patch> {
  if (!canSettleReturn(ctx.user)) return { ok: false, error: "Only sourcing, finance or the founder can do that." };
  if (n.status !== "acknowledged") return { ok: false, error: "The supplier has to acknowledge it before it can be settled." };
  return { ok: true, patch: { status: "settled", history: [...n.history, historyEntry(ctx, `${ctx.user.name} marked it as settled.`)] } };
}
