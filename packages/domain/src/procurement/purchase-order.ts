import { z } from "zod";
import { can } from "../access";
import type { FxRate, Material, UserRole } from "../masters";

export const PO_STATUSES = [
  "draft",
  "sent",
  "confirmed",
  "in-production",
  "shipped",
  "partly-received",
  "received",
  "closed",
  "cancelled",
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

/** Lifecycle shown as the stepper; a cancelled order is off the line. */
export const PO_LIFECYCLE: readonly PoStatus[] = PO_STATUSES.filter((s) => s !== "cancelled");

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  confirmed: "Confirmed",
  "in-production": "In production",
  shipped: "Shipped",
  "partly-received": "Partly received",
  received: "Received",
  closed: "Closed",
  cancelled: "Cancelled",
};

const money = z.number().min(0);

export const PoLineSchema = z.object({
  id: z.string().min(1),
  materialId: z.string().min(1, "Choose a material"),
  qty: z.number().positive("Enter a quantity above zero"),
  uom: z.enum(["m", "kg", "roll", "pcs"]),
  rate: money,
  taxPct: z.number().min(0).max(100),
  tolerancePct: z.number().min(0).max(100),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a due date"),
  receivedQty: money,
  invoicedQty: money,
});
export type PoLine = z.infer<typeof PoLineSchema>;

export const PoChargesSchema = z.object({
  freight: money,
  insurance: money,
  duty: money,
  other: money,
});
export type PoCharges = z.infer<typeof PoChargesSchema>;

export const PoHistorySchema = z.object({ at: z.string(), by: z.string(), text: z.string() });
export type PoHistoryEntry = z.infer<typeof PoHistorySchema>;

export const PurchaseOrderSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  number: z.string().min(1),
  status: z.enum(PO_STATUSES),
  companyId: z.string().min(1, "Choose the buying company"),
  supplierId: z.string().min(1, "Choose a supplier"),
  deliverToId: z.string().min(1, "Choose where it is delivered"),
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** Rate to rupees, 1 for INR. */
  fxRate: z.number().positive("Enter an exchange rate"),
  paymentTerms: z.string(),
  /** What the order is for, as a phrase: "Pace Tee · Ember, next run". */
  purpose: z.string(),
  ownerId: z.string().min(1),
  orderDate: z.string(),
  lines: z.array(PoLineSchema).min(1, "Add at least one line"),
  charges: PoChargesSchema,
  notes: z.string(),
  history: z.array(PoHistorySchema),
});
export type PurchaseOrder = z.infer<typeof PurchaseOrderSchema>;

export type Actor = { id: string; name: string; role: UserRole };

/** Rounds to the paisa, half away from zero, without binary noise (4.25 × 18% = 0.765 → 0.77). */
export const round2 = (n: number) => (n === 0 ? 0 : Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-7) / 100);
const r2 = round2;

/* ---------- totals ---------- */

export const lineSubtotal = (l: Pick<PoLine, "qty" | "rate">) => r2(l.qty * l.rate);
export const lineTax = (l: Pick<PoLine, "qty" | "rate" | "taxPct">) => r2((lineSubtotal(l) * l.taxPct) / 100);

export function poTotals(po: Pick<PurchaseOrder, "lines" | "charges" | "fxRate">) {
  const subtotal = r2(po.lines.reduce((s, l) => s + lineSubtotal(l), 0));
  const tax = r2(po.lines.reduce((s, l) => s + lineTax(l), 0));
  const charges = r2(po.charges.freight + po.charges.insurance + po.charges.duty + po.charges.other);
  const total = r2(subtotal + charges + tax);
  return { subtotal, tax, charges, total, totalInr: Math.round(total * po.fxRate) };
}

/** Latest rate from `from` to rupees (inverse of a rupee-to-`from` rate if that is all there is). */
export function latestRateToInr(rates: readonly FxRate[], from: string): number | undefined {
  if (from === "INR") return 1;
  const latest = (a: string, b: string) =>
    rates.filter((r) => r.from === a && r.to === b).sort((x, y) => y.date.localeCompare(x.date))[0];
  const direct = latest(from, "INR");
  if (direct) return direct.rate;
  const inverse = latest("INR", from);
  return inverse ? r2(1 / inverse.rate) : undefined;
}

/** m, kg and roll conversions from the material; undefined when the material cannot convert. */
export function convertQty(
  m: Pick<Material, "mPerKg" | "mPerRoll">,
  qty: number,
  from: "m" | "kg" | "roll" | "pcs",
  to: "m" | "kg" | "roll" | "pcs",
): number | undefined {
  if (from === to) return qty;
  const metres = (u: typeof from, q: number) =>
    u === "m" ? q : u === "kg" ? (m.mPerKg ? q * m.mPerKg : undefined) : u === "roll" ? (m.mPerRoll ? q * m.mPerRoll : undefined) : undefined;
  const m1 = metres(from, qty);
  if (m1 === undefined) return undefined;
  if (to === "m") return r2(m1);
  if (to === "kg") return m.mPerKg ? r2(m1 / m.mPerKg) : undefined;
  if (to === "roll") return m.mPerRoll ? r2(m1 / m.mPerRoll) : undefined;
  return undefined;
}

/* ---------- receiving ---------- */

export const lineRemaining = (l: Pick<PoLine, "qty" | "receivedQty">) => Math.max(0, r2(l.qty - l.receivedQty));
/** Ordered × (1 + tolerance%), floored to 2 decimals so the limit is never rounded up. */
export const lineMaxReceivable = (l: Pick<PoLine, "qty" | "tolerancePct">) =>
  Math.floor(l.qty * (1 + l.tolerancePct / 100) * 100 + 1e-6) / 100;
/** Received minus ordered: negative is short, positive is over. */
export const lineDifference = (l: Pick<PoLine, "qty" | "receivedQty">) => r2(l.receivedQty - l.qty);
export const lineDifferenceValue = (l: Pick<PoLine, "qty" | "receivedQty" | "rate">) => r2(lineDifference(l) * l.rate);

/** True when adding `qty` keeps the line within ordered × (1 + tolerance%). */
export const withinTolerance = (l: Pick<PoLine, "qty" | "tolerancePct" | "receivedQty">, qty: number) =>
  l.receivedQty + qty <= lineMaxReceivable(l) + 1e-9;

export const orderedQty = (po: Pick<PurchaseOrder, "lines">) => po.lines.reduce((s, l) => s + l.qty, 0);
export const receivedQty = (po: Pick<PurchaseOrder, "lines">) => po.lines.reduce((s, l) => s + l.receivedQty, 0);
/** 0–100, capped; lines of different units are weighted by quantity. */
export function receivedPct(po: Pick<PurchaseOrder, "lines">): number {
  const ordered = orderedQty(po);
  if (ordered <= 0) return 0;
  const got = po.lines.reduce((s, l) => s + Math.min(l.receivedQty, l.qty), 0);
  return Math.round((got / ordered) * 100);
}

const RECEIVABLE: readonly PoStatus[] = ["confirmed", "in-production", "shipped", "partly-received"];
export const canReceive = (po: Pick<PurchaseOrder, "status">) => RECEIVABLE.includes(po.status);

const LIVE: readonly PoStatus[] = ["sent", "confirmed", "in-production", "shipped", "partly-received"];

/** Late = a line's due date has passed and it is not fully received. `today` is YYYY-MM-DD. */
export function isLate(po: Pick<PurchaseOrder, "status" | "lines">, today: string): boolean {
  return LIVE.includes(po.status) && po.lines.some((l) => l.dueDate < today && l.receivedQty < l.qty);
}

/** Why the order needs a decision, if it does. */
export function attentionKind(po: Pick<PurchaseOrder, "status" | "lines">, today: string): "short" | "over" | "late" | null {
  if (po.status === "partly-received" && po.lines.some((l) => l.receivedQty > 0 && lineRemaining(l) > 0)) return "short";
  if ([...LIVE, "received"].includes(po.status) && po.lines.some((l) => l.receivedQty > l.qty)) return "over";
  return isLate(po, today) ? "late" : null;
}

/** Status after a posted receipt: every line fully received means received, otherwise partly received. */
export function statusAfterReceipt(lines: readonly PoLine[]): PoStatus {
  return lines.every((l) => l.receivedQty >= l.qty) ? "received" : "partly-received";
}

/* ---------- permissions and transitions ---------- */

// Who may do what comes only from the access matrix (ADR-030); what a record's status allows stays here.

/** Raise and edit purchase orders. */
export const canRaise = (user: Pick<Actor, "role"> | null | undefined) => can(user, "po.raise");

/** Price is open to a raiser while the order is a draft; after that only whoever may change prices. */
export function canEditPrice(po: Pick<PurchaseOrder, "status">, user: Pick<Actor, "role"> | null | undefined): boolean {
  return po.status === "draft" ? can(user, "po.raise") : can(user, "po.changePrice");
}

/** "Change this order" is open until the goods are all in. */
export const isEditable = (po: Pick<PurchaseOrder, "status">) => !["received", "closed", "cancelled"].includes(po.status);

const NEXT: Record<PoStatus, readonly PoStatus[]> = {
  draft: ["sent", "cancelled"],
  sent: ["confirmed", "cancelled"],
  confirmed: ["in-production", "shipped", "cancelled"],
  "in-production": ["shipped"],
  shipped: [],
  "partly-received": ["closed"],
  received: ["closed"],
  closed: [],
  cancelled: [],
};

export function canTransition(po: Pick<PurchaseOrder, "status" | "lines">, to: PoStatus, user: Pick<Actor, "role"> | null | undefined): boolean {
  if (!can(user, "po.transition") || !NEXT[po.status].includes(to)) return false;
  return to !== "sent" || po.lines.length > 0;
}

/** Material ids on the order that are flagged for a sample and have none approved: they block "confirmed". */
export function sampleGateBlocks(
  po: Pick<PurchaseOrder, "lines">,
  needsSample: (materialId: string) => boolean,
  hasApprovedSample: (materialId: string) => boolean,
): string[] {
  const ids = po.lines.map((l) => l.materialId).filter((id) => needsSample(id) && !hasApprovedSample(id));
  return [...new Set(ids)];
}

const TRANSITION_TEXT: Partial<Record<PoStatus, string>> = {
  sent: "Sent to the supplier",
  confirmed: "Confirmed by the supplier",
  "in-production": "Moved into production",
  shipped: "Marked as shipped",
  closed: "Closed the order",
  cancelled: "Cancelled the order",
};

export function addHistory(po: PurchaseOrder, by: string, text: string, at: string): PurchaseOrder {
  return { ...po, history: [{ at, by, text }, ...po.history] };
}

/** Returns the PO moved to `to` with a history entry; throws when the move is not allowed. */
export function applyTransition(po: PurchaseOrder, to: PoStatus, user: Actor, at: string, text?: string): PurchaseOrder {
  if (!canTransition(po, to, user)) throw new Error(`Cannot move ${po.number} from ${po.status} to ${to}`);
  return addHistory({ ...po, status: to }, user.name, text ?? TRANSITION_TEXT[to] ?? `Moved to ${to}`, at);
}
