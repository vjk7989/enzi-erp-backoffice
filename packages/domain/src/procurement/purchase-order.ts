import { z } from "zod";
import { can } from "../access";
import { isoDayMs } from "../dates";
import type { FxRate, Material, UserRole } from "../masters";
import { AttachmentSchema } from "./attachment";
import { ApprovalStateSchema, approve, reject, requiredLevels, returnForChanges, submit, withdraw, type ApprovalAction, type ApprovalRule, type ApprovalState } from "./approvals";

export const PO_STATUSES = [
  "draft",
  "pending-approval",
  "sent",
  "materials-issued",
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
export const PO_LIFECYCLE: readonly PoStatus[] = PO_STATUSES.filter((s) => s !== "cancelled" && s !== "pending-approval" && s !== "materials-issued");

/** A work order skips confirmed and shipped; "sent" is its release and "in-production" its work in progress. */
export const WORK_ORDER_LIFECYCLE: readonly PoStatus[] = ["draft", "sent", "materials-issued", "in-production", "partly-received", "received", "closed"];

export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  draft: "Draft",
  "pending-approval": "Waiting for approval",
  sent: "Sent",
  "materials-issued": "Materials issued",
  confirmed: "Confirmed",
  "in-production": "In production",
  shipped: "Shipped",
  "partly-received": "Partly received",
  received: "Received",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** Goods order (default) or job-work: a work order where ENZI supplies the materials. */
export const PO_KINDS = ["goods", "job-work", "service"] as const;
export type PoKind = (typeof PO_KINDS)[number];

const money = z.number().min(0);

export const PoLineSchema = z.object({
  id: z.string().min(1),
  materialId: z.string().min(1, "Choose a material"),
  qty: z.number().positive("Enter a quantity above zero"),
  uom: z.enum(["m", "kg", "roll", "pcs"]),
  rate: money,
  taxPct: z.number().min(0).max(100),
  tolerancePct: z.number().min(0).max(100),
  /** Percent off the line before tax, 0–100, at most 2 decimals. Missing means none. */
  discountPct: z.number().min(0).max(100).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-7, "Use at most 2 decimals").optional(),
  /** Quantity cancelled with the rest of the order. Missing means 0. */
  cancelledQty: money.optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a due date"),
  receivedQty: money,
  invoicedQty: money,
  /** Service orders: the expense account the line is billed to, copied from the service when the line is saved. */
  accountCode: z.string().regex(/^\d{4}$/).optional(),
});
export type PoLine = z.infer<typeof PoLineSchema>;

export const PoChargesSchema = z.object({
  freight: money,
  insurance: money,
  duty: money,
  other: money,
});
export type PoCharges = z.infer<typeof PoChargesSchema>;

/** A material ENZI supplies to the job worker: per finished unit. */
export const WorkOrderComponentSchema = z.object({
  materialId: z.string().min(1, "Choose a material"),
  qtyPerUnit: z.number().positive("Enter a quantity above zero"),
  uom: z.enum(["m", "kg", "roll", "pcs"]),
});
export type WorkOrderComponent = z.infer<typeof WorkOrderComponentSchema>;

/** One recorded hand-over of materials to the job worker. The stock ledger write is `issueMovements` (work-order.ts). */
export const MaterialIssueSchema = z.object({
  id: z.string().min(1),
  lines: z.array(z.object({ materialId: z.string().min(1), qty: z.number().positive(), lotId: z.string().min(1).optional() })).min(1),
  by: z.string(),
  at: z.string(),
  note: z.string().optional(),
});
export type MaterialIssue = z.infer<typeof MaterialIssueSchema>;

export const PoHistorySchema = z.object({ at: z.string(), by: z.string(), text: z.string() });
export type PoHistoryEntry = z.infer<typeof PoHistorySchema>;

export const CANCEL_REASONS = ["supplier-cannot-deliver", "price-changed", "placed-by-mistake", "duplicate", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  "supplier-cannot-deliver": "Supplier can't deliver",
  "price-changed": "Price changed",
  "placed-by-mistake": "Order placed by mistake",
  duplicate: "Duplicate",
  other: "Other",
};
export const CancellationSchema = z.object({ reason: z.enum(CANCEL_REASONS), note: z.string().optional(), by: z.string(), at: z.string() });
export type Cancellation = z.infer<typeof CancellationSchema>;

export const LATE_REASONS = ["supplier-capacity", "material-delay", "quality-rework", "transport", "other"] as const;
export const LATE_REASON_LABELS: Record<(typeof LATE_REASONS)[number], string> = {
  "supplier-capacity": "Supplier capacity",
  "material-delay": "Material delay",
  "quality-rework": "Quality rework",
  transport: "Transport",
  other: "Other",
};
export const LateReasonSchema = z.object({ reason: z.enum(LATE_REASONS), note: z.string().optional(), at: z.string(), by: z.string() });
export type LateReason = z.infer<typeof LateReasonSchema>;

export const CHANGE_REASONS = ["supplier-asked", "need-changed", "price-agreed", "date-moved", "correction", "other"] as const;
export type ChangeReason = (typeof CHANGE_REASONS)[number];
export const CHANGE_REASON_LABELS: Record<ChangeReason, string> = {
  "supplier-asked": "Supplier asked",
  "need-changed": "Our need changed",
  "price-agreed": "New price agreed",
  "date-moved": "Date moved",
  correction: "Correcting a mistake",
  other: "Other",
};

/** `reason` and `note` are missing on changes stored before reasons were asked. */
export const AmendmentSchema = z.object({ version: z.number().int().min(1), at: z.string(), by: z.string(), field: z.string(), from: z.string(), to: z.string(), reason: z.enum(CHANGE_REASONS).optional(), note: z.string().optional() });
export type Amendment = z.infer<typeof AmendmentSchema>;

export const PurchaseOrderSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  number: z.string().min(1),
  status: z.enum(PO_STATUSES),
  /** Missing means "goods". */
  kind: z.enum(PO_KINDS).optional(),
  /** Job-work only: the materials ENZI supplies. */
  components: z.array(WorkOrderComponentSchema).optional(),
  /** Job-work only: materials handed over so far, newest first. */
  issues: z.array(MaterialIssueSchema).optional(),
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
  /** Bumped each time a price or quantity changes after the order is sent. Missing means 0. */
  revision: z.number().int().min(0).optional(),
  /** The rupee total when the order last became sent (approved, or sent without approval). A later edit needs approval only above it. */
  approvedTotalInr: z.number().min(0).optional(),
  /** The latest approval round, kept after a rejection so its note stays visible. */
  approval: ApprovalStateSchema.optional(),
  /** Newest first. */
  amendments: z.array(AmendmentSchema).optional(),
  cancellation: CancellationSchema.optional(),
  /** Why the order is late, as the buyer recorded it. */
  late: LateReasonSchema.optional(),
  attachments: z.array(AttachmentSchema).optional(),
  /** The open-to-buy budget this order counts against. */
  budgetId: z.string().min(1).optional(),
  /** Made by a bill recorded without an order: rejecting its last bill cancels it. */
  fromBill: z.literal(true).optional(),
});
export type PurchaseOrder = z.infer<typeof PurchaseOrderSchema>;

export const isJobWork = (po: Pick<PurchaseOrder, "kind">) => po.kind === "job-work";
export const isService = (po: Pick<PurchaseOrder, "kind">) => po.kind === "service";

/** A service order has no receipt: "confirm done" stands in for it. */
export const SERVICE_LIFECYCLE: readonly PoStatus[] = ["draft", "sent", "received", "closed"];

/** The status as people say it for this kind of order. */
export function poStatusLabel(po: Pick<PurchaseOrder, "kind" | "status">): string {
  if (isJobWork(po)) {
    if (po.status === "sent") return "Released";
    if (po.status === "in-production") return "In progress";
  }
  if (isService(po)) {
    if (po.status === "received") return "Done";
    if (po.status === "partly-received") return "Partly done";
  }
  return PO_STATUS_LABELS[po.status];
}

export const poLifecycle = (po: Pick<PurchaseOrder, "kind">): readonly PoStatus[] => (isJobWork(po) ? WORK_ORDER_LIFECYCLE : isService(po) ? SERVICE_LIFECYCLE : PO_LIFECYCLE);

export type Actor = { id: string; name: string; role: UserRole };

/** Rounds to the paisa, half away from zero, without binary noise (4.25 × 18% = 0.765 → 0.77). */
export const round2 = (n: number) => (n === 0 ? 0 : Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-7) / 100);
const r2 = round2;

/* ---------- totals ---------- */

/** Rate after the line discount. */
export const netRate = (l: Pick<PoLine, "rate" | "discountPct">) => l.rate * (1 - (l.discountPct ?? 0) / 100);

/** Net amount before tax: quantity × rate × (1 − discount%). */
export const lineSubtotal = (l: Pick<PoLine, "qty" | "rate" | "discountPct">) => r2(l.qty * netRate(l));
export const lineTax = (l: Pick<PoLine, "qty" | "rate" | "taxPct" | "discountPct">) => r2((lineSubtotal(l) * l.taxPct) / 100);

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

/** `convertQty` without rounding; undefined when the material cannot convert. */
export function convertExact(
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
  if (to === "m") return m1;
  if (to === "kg") return m.mPerKg ? m1 / m.mPerKg : undefined;
  if (to === "roll") return m.mPerRoll ? m1 / m.mPerRoll : undefined;
  return undefined;
}

/** m, kg and roll conversions from the material, to 2 decimals; undefined when the material cannot convert. */
export function convertQty(...args: Parameters<typeof convertExact>): number | undefined {
  const [, , from, to] = args;
  const v = convertExact(...args);
  return v === undefined || from === to ? v : r2(v);
}

/* ---------- receiving ---------- */

/** Pending: ordered − received − cancelled. */
export const lineRemaining = (l: Pick<PoLine, "qty" | "receivedQty" | "cancelledQty">) => Math.max(0, r2(l.qty - l.receivedQty - (l.cancelledQty ?? 0)));
/** Ordered × (1 + tolerance%), floored to 2 decimals so the limit is never rounded up. */
export const lineMaxReceivable = (l: Pick<PoLine, "qty" | "tolerancePct">) =>
  Math.floor(l.qty * (1 + l.tolerancePct / 100) * 100 + 1e-6) / 100;
/** Received minus ordered: negative is short, positive is over. */
export const lineDifference = (l: Pick<PoLine, "qty" | "receivedQty" | "cancelledQty">) => r2(l.receivedQty - (l.qty - (l.cancelledQty ?? 0)));
export const lineDifferenceValue = (l: Pick<PoLine, "qty" | "receivedQty" | "cancelledQty" | "rate" | "discountPct">) => r2(lineDifference(l) * netRate(l));

/** True when adding `qty` keeps the line within ordered × (1 + tolerance%). */
export const withinTolerance = (l: Pick<PoLine, "qty" | "tolerancePct" | "receivedQty">, qty: number) =>
  l.receivedQty + qty <= lineMaxReceivable(l) + 1e-9;

export const orderedQty = (po: Pick<PurchaseOrder, "lines">) => po.lines.reduce((s, l) => s + l.qty, 0);
export const receivedQty = (po: Pick<PurchaseOrder, "lines">) => po.lines.reduce((s, l) => s + l.receivedQty, 0);
/** 0–100, capped; lines of different units are weighted by quantity. */
export function receivedPct(po: { lines: readonly PoLine[] }): number {
  const keep = (l: PoLine) => Math.max(0, l.qty - (l.cancelledQty ?? 0));
  const ordered = po.lines.reduce((s, l) => s + keep(l), 0);
  if (ordered <= 0) return 0;
  const got = po.lines.reduce((s, l) => s + Math.min(l.receivedQty, keep(l)), 0);
  return Math.round((got / ordered) * 100);
}

const RECEIVABLE: readonly PoStatus[] = ["confirmed", "in-production", "shipped", "partly-received"];
export const canReceive = (po: Pick<PurchaseOrder, "status" | "kind">) => !isService(po) && RECEIVABLE.includes(po.status);

/** Placed with the supplier: not a draft, not waiting for approval, not cancelled. */
export const isCommitted = (po: Pick<PurchaseOrder, "status">) => !["draft", "pending-approval", "cancelled"].includes(po.status);

const LIVE: readonly PoStatus[] = ["sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received"];

/** Late = a line's due date has passed and it is not fully received. `today` is YYYY-MM-DD. */
export function isLate(po: Pick<PurchaseOrder, "status" | "lines">, today: string): boolean {
  return LIVE.includes(po.status) && po.lines.some((l) => l.dueDate < today && lineRemaining(l) > 0);
}

/** Whole days a received date is past a due date, 0 when on or before it. Both YYYY-MM-DD. */
export function daysPast(dueDate: string, on: string): number {
  return Math.max(0, Math.round((isoDayMs(on) - isoDayMs(dueDate)) / 86_400_000));
}

/** Records why a late order is late. `today` is the local date (YYYY-MM-DD); `at` is only the timestamp. Throws one sentence when the order is not late or a reason is missing. */
export function recordLateReason(po: PurchaseOrder, input: { reason: LateReason["reason"]; note?: string }, user: Actor, at: string, today: string): PurchaseOrder {
  if (!isLate(po, today)) throw new Error(`${po.number} is not late, so there is no reason to record.`);
  const note = input.note?.trim() || undefined;
  if (input.reason === "other" && !note) throw new Error("Say what the reason is when you choose Other.");
  const text = `Late: ${LATE_REASON_LABELS[input.reason]}${note ? ` (${note})` : ""}`;
  return addHistory({ ...po, late: { reason: input.reason, note, at, by: user.name } }, user.name, text, at);
}

/** Why the order needs a decision, if it does. */
export function attentionKind(po: Pick<PurchaseOrder, "status" | "lines" | "kind">, today: string): "short" | "over" | "late" | null {
  if (isService(po)) return isLate(po, today) ? "late" : null;
  if (po.status === "partly-received" && po.lines.some((l) => l.receivedQty > 0 && lineRemaining(l) > 0)) return "short";
  if ([...LIVE, "received"].includes(po.status) && po.lines.some((l) => l.receivedQty > l.qty)) return "over";
  return isLate(po, today) ? "late" : null;
}

/** Status after a posted receipt: every line fully received means received, otherwise partly received. */
export function statusAfterReceipt(lines: readonly PoLine[]): PoStatus {
  return lines.every((l) => lineRemaining(l) === 0) ? "received" : "partly-received";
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
export const isEditable = (po: Pick<PurchaseOrder, "status">) => !["pending-approval", "received", "closed", "cancelled"].includes(po.status);

const NEXT: Record<PoStatus, readonly PoStatus[]> = {
  draft: ["sent", "pending-approval", "cancelled"],
  // Leaves only through the approval actions below, or by cancelling.
  "pending-approval": ["cancelled"],
  sent: ["confirmed", "cancelled"],
  "materials-issued": [],
  confirmed: ["in-production", "shipped", "cancelled"],
  "in-production": ["shipped"],
  shipped: [],
  "partly-received": ["closed"],
  received: ["closed"],
  closed: [],
  cancelled: [],
};

/** Work orders: released work waits for materials, which move it on through issueMaterials; then "Start work". */
const NEXT_WORK_ORDER: Record<PoStatus, readonly PoStatus[]> = {
  ...NEXT,
  sent: ["cancelled"],
  "materials-issued": ["in-production", "cancelled"],
  "in-production": [],
  confirmed: [],
  shipped: [],
};

/** Service orders: no confirmation step; "sent" is the order, and confirmDone moves it on. */
const NEXT_SERVICE: Record<PoStatus, readonly PoStatus[]> = {
  ...NEXT,
  sent: ["cancelled"],
  confirmed: [],
  "in-production": [],
  shipped: [],
  "materials-issued": [],
};

/** Statuses a PO of this kind can move to from its current one (before permission and line checks). */
export const nextStatuses = (po: Pick<PurchaseOrder, "status" | "kind">): readonly PoStatus[] => (isJobWork(po) ? NEXT_WORK_ORDER : isService(po) ? NEXT_SERVICE : NEXT)[po.status];

export function canTransition(po: Pick<PurchaseOrder, "status" | "lines" | "kind">, to: PoStatus, user: Pick<Actor, "role"> | null | undefined): boolean {
  if (!can(user, "po.transition") || !nextStatuses(po).includes(to)) return false;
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

export type CancelInput = { reason: CancelReason; note?: string };

/** Plain-language problem with a cancellation reason, or null when it is complete. */
export function cancelProblem(input: Partial<CancelInput>): string | null {
  if (!input.reason) return "Choose a reason";
  if (input.reason === "other" && !input.note?.trim()) return "Add a note when the reason is Other";
  return null;
}

/**
 * Cancels the order with a reason. Before any receipt the whole order is cancelled; once part has arrived,
 * the pending quantity of every line is cancelled and the order closes. Throws when not allowed or the reason is incomplete.
 */
export function cancelOrder(po: PurchaseOrder, input: CancelInput, user: Actor, at: string): PurchaseOrder {
  const problem = cancelProblem(input);
  if (problem) throw new Error(problem);
  const note = input.note?.trim() || undefined;
  const why = `${CANCEL_REASON_LABELS[input.reason]}${note ? ` (${note})` : ""}`;
  const cancellation: Cancellation = { reason: input.reason, ...(note ? { note } : {}), by: user.name, at };
  if (po.status === "partly-received") {
    const lines = po.lines.map((l) => ({ ...l, cancelledQty: round2((l.cancelledQty ?? 0) + lineRemaining(l)) }));
    return applyTransition({ ...po, lines, cancellation }, "closed", user, at, `Cancelled the rest of the order: ${why}`);
  }
  return applyTransition({ ...po, cancellation }, "cancelled", user, at, `Cancelled the order: ${why}`);
}

/** Returns the PO moved to `to` with a history entry; throws when the move is not allowed. */
export function applyTransition(po: PurchaseOrder, to: PoStatus, user: Actor, at: string, text?: string): PurchaseOrder {
  if (!canTransition(po, to, user)) throw new Error(`Cannot move ${po.number} from ${po.status} to ${to}`);
  const said = text ?? (isJobWork(po) && to === "in-production" ? "Started work" : TRANSITION_TEXT[to]) ?? `Moved to ${to}`;
  return addHistory({ ...po, status: to }, user.name, said, at);
}

/* ---------- approvals and amendments ---------- */

/** Which approval rules apply: work orders have their own. */
export const approvalDocument = (po: Pick<PurchaseOrder, "kind">) => (isJobWork(po) ? "work-order" : "po") as "po" | "work-order";

type Kinds = (materialId: string) => string | undefined;

/** The levels this order needs under the rules; empty when it can go straight out. The value is the grand total in rupees. */
export function poRequiredLevels(po: Pick<PurchaseOrder, "lines" | "charges" | "fxRate" | "supplierId" | "companyId" | "kind">, rules: readonly ApprovalRule[], kindOf?: Kinds): UserRole[] {
  const materialKinds = kindOf ? [...new Set(po.lines.map((l) => kindOf(l.materialId)).filter((k): k is string => !!k))] : undefined;
  return requiredLevels(rules, { document: approvalDocument(po), valueInr: poTotals(po).totalInr, supplierId: po.supplierId, companyId: po.companyId, materialKinds });
}

const levelNames = (levels: readonly UserRole[]) => levels.join(" then ");

/** The levels with the founder added as the last one; with 3 levels and no founder, the third becomes the founder. */
export function withFounder(levels: readonly UserRole[]): UserRole[] {
  if (levels.includes("founder")) return [...levels];
  return levels.length >= 3 ? [...levels.slice(0, 2), "founder"] : [...levels, "founder"];
}

/** "Send to supplier" on a draft: sent when no rule applies, otherwise waiting for approval. `overBudget` is the reason sentence; it adds the founder. */
export function submitOrSend(po: PurchaseOrder, rules: readonly ApprovalRule[], user: Actor, at: string, kindOf?: Kinds, overBudget?: string): PurchaseOrder {
  if (po.status !== "draft" || !can(user, "po.transition")) throw new Error(`Cannot send ${po.number}`);
  const required = poRequiredLevels(po, rules, kindOf);
  const levels = overBudget ? withFounder(required) : required;
  if (levels.length === 0) return { ...applyTransition(po, "sent", user, at), approvedTotalInr: poTotals(po).totalInr };
  return startApproval(overBudget ? addHistory(po, user.name, overBudget, at) : po, levels, user, at);
}

function startApproval(po: PurchaseOrder, levels: readonly UserRole[], user: Actor, at: string): PurchaseOrder {
  const r = submit(levels, user, at, po.revision ?? 0);
  if (!r.ok) throw new Error(r.error);
  return addHistory({ ...po, status: "pending-approval", approval: r.state }, user.name, `Sent for approval (${levelNames(levels)})`, at);
}

/** Applies an approval action to an order that is waiting. Last approval sends it; reject, return and withdraw send it back to draft. Throws when not allowed. */
export function decideApproval(po: PurchaseOrder, action: ApprovalAction, user: Actor, at: string): PurchaseOrder {
  if (po.status !== "pending-approval" || !po.approval) throw new Error(`${po.number} is not waiting for approval`);
  const a: ApprovalState = po.approval;
  const doc = approvalDocument(po);
  const r =
    action.type === "approve" ? approve(a, doc, user, at)
    : action.type === "reject" ? reject(a, doc, user, at, action.note)
    : action.type === "return" ? returnForChanges(a, doc, user, at, action.comment)
    : withdraw(a, user, at);
  if (!r.ok) throw new Error(r.error);
  const withState = { ...po, approval: r.state };
  const said = r.state.history[0].text;
  if (r.state.outcome === "pending") return addHistory(withState, user.name, said, at);
  if (r.state.outcome === "approved") return addHistory(addHistory({ ...withState, status: "sent", approvedTotalInr: poTotals(po).totalInr }, user.name, said, at), user.name, TRANSITION_TEXT.sent!, at);
  return addHistory({ ...withState, status: "draft" }, user.name, said, at);
}

/**
 * Saves an edit of an order that has left draft: revision + 1, and one amendment per changed rate, quantity, discount or due date.
 * An order that is only sent (the supplier has not confirmed) goes back to approval when a rule applies to the new total
 * and that total is higher than at the last approval or send. A cut never does, nor does a changed due date alone.
 */
export function amendOrder(po: PurchaseOrder, edited: Partial<PurchaseOrder> & Pick<PurchaseOrder, "lines">, user: Actor, at: string, rules: readonly ApprovalRule[], kindOf?: Kinds, overBudget?: string): PurchaseOrder {
  const changes: { field: string; from: string; to: string }[] = [];
  po.lines.forEach((old, i) => {
    const next = edited.lines.find((l) => l.id === old.id);
    if (!next) return;
    if (next.rate !== old.rate) changes.push({ field: `Line ${i + 1} rate`, from: String(old.rate), to: String(next.rate) });
    if (next.qty !== old.qty) changes.push({ field: `Line ${i + 1} quantity`, from: String(old.qty), to: String(next.qty) });
    if ((next.discountPct ?? 0) !== (old.discountPct ?? 0)) changes.push({ field: `Line ${i + 1} discount %`, from: String(old.discountPct ?? 0), to: String(next.discountPct ?? 0) });
  });
  const dates = po.lines.flatMap((old, i) => {
    const next = edited.lines.find((l) => l.id === old.id);
    return next && next.dueDate !== old.dueDate ? [{ field: `Line ${i + 1} due date`, from: old.dueDate, to: next.dueDate }] : [];
  });
  const changed: PurchaseOrder = { ...po, ...edited };
  if (po.status === "draft") return addHistory(changed, user.name, "Changed the order", at);
  const before = poTotals(po);
  const after = poTotals(changed);
  const money =
    changes.length > 0 ||
    after.totalInr !== before.totalInr ||
    po.fxRate !== changed.fxRate ||
    po.lines.length !== changed.lines.length ||
    JSON.stringify(po.charges) !== JSON.stringify(changed.charges) ||
    po.lines.some((l) => changed.lines.find((x) => x.id === l.id)?.taxPct !== l.taxPct);
  if (!money && dates.length === 0) return addHistory(changed, user.name, "Changed the order", at);
  changes.push(...dates);
  const version = (po.revision ?? 0) + 1;
  const amended: PurchaseOrder = {
    ...changed,
    revision: version,
    ...(changes.length > 0 ? { amendments: [...changes.map((c) => ({ version, at, by: user.name, ...c })), ...(po.amendments ?? [])] } : {}),
  };
  const withNote = addHistory(amended, user.name, `Changed the order (revision ${version})`, at);
  if (!money || po.status !== "sent" || after.totalInr <= (po.approvedTotalInr ?? before.totalInr)) return withNote;
  const required = poRequiredLevels(withNote, rules, kindOf);
  const levels = overBudget ? withFounder(required) : required;
  if (levels.length === 0) return withNote;
  return startApproval(overBudget ? addHistory(withNote, user.name, overBudget, at) : withNote, levels, user, at);
}

type ChangeWhy = { reason?: ChangeReason; note?: string };

/** Why the change cannot be saved: no reason, or "Other" without a note. Same shape as `cancelProblem`. */
export function changeProblem(why: ChangeWhy | undefined): string | null {
  if (!why?.reason) return "Choose a reason";
  if (why.reason === "other" && !why.note?.trim()) return "Add a note when the reason is Other";
  return null;
}

/**
 * The only way the app saves an edit. A draft goes straight to amendOrder. Otherwise it throws changeProblem's sentence,
 * calls amendOrder, then writes the reason on this revision's amendments and in the history line.
 */
export function changeOrder(po: PurchaseOrder, edited: Parameters<typeof amendOrder>[1], why: ChangeWhy | undefined, user: Actor, at: string, rules: readonly ApprovalRule[], kindOf?: Kinds, overBudget?: string): PurchaseOrder {
  if (po.status === "draft") return amendOrder(po, edited, user, at, rules, kindOf, overBudget);
  const problem = changeProblem(why);
  if (problem) throw new Error(problem);
  const reason = why!.reason!;
  const note = why!.note?.trim() || undefined;
  const changed = amendOrder(po, edited, user, at, rules, kindOf, overBudget);
  const added = (changed.amendments?.length ?? 0) - (po.amendments?.length ?? 0);
  return {
    ...changed,
    ...(changed.amendments ? { amendments: changed.amendments.map((a, i) => (i < added ? { ...a, reason, ...(note ? { note } : {}) } : a)) } : {}),
    history: changed.history.map((h) => (!po.history.includes(h) && h.text.startsWith("Changed the order") ? { ...h, text: `${h.text}: ${CHANGE_REASON_LABELS[reason]}${note ? ` (${note})` : ""}` } : h)),
  };
}

/* ---------- service orders ---------- */

type MaterialOf = (id: string) => Pick<Material, "kind" | "name" | "expenseAccount"> | undefined;

/** The first sentence that stops these lines from being on this order, or null. */
export function serviceLinesProblem(po: Pick<PurchaseOrder, "kind" | "lines">, materialOf: MaterialOf): string | null {
  for (const l of po.lines) {
    const m = materialOf(l.materialId);
    const name = m?.name ?? l.materialId;
    if (isService(po)) {
      if (m?.kind !== "service") return `${name} is not a service; a service order only takes services.`;
      if (!m.expenseAccount) return `${name} has no expense account. Set one on the service first.`;
    } else if (m?.kind === "service") return `${name} is a service; put it on a service order.`;
  }
  return null;
}

/** Copies each service's expense account onto its line; runs at every save of a service order. */
export function serviceAccounts(lines: readonly PoLine[], materialOf: MaterialOf): PoLine[] {
  return lines.map((l) => {
    const account = materialOf(l.materialId)?.expenseAccount;
    return account ? { ...l, accountCode: account } : l;
  });
}

/** Confirms work done on a service order, in parts. Throws one sentence when it is not allowed. */
export function confirmDone(po: PurchaseOrder, done: readonly { lineId: string; qty?: number }[], user: Actor, at: string, note?: string): PurchaseOrder {
  if (!isService(po)) throw new Error("Only a service order is confirmed as done.");
  if (po.status !== "sent" && po.status !== "partly-received") throw new Error(`${po.number} is ${poStatusLabel(po)}, so nothing can be confirmed as done.`);
  if (!can(user, "po.transition")) throw new Error("You cannot confirm work on this order.");
  if (done.some((d) => (d.qty ?? 0) < 0)) throw new Error("A quantity cannot be negative.");
  const given = done.filter((d) => (d.qty ?? 0) > 0);
  if (given.length === 0) throw new Error("Enter how much was done.");
  const parts: string[] = [];
  const lines = po.lines.map((l, i) => {
    const qty = given.find((d) => d.lineId === l.id)?.qty ?? 0;
    if (qty <= 0) return l;
    const received = round2(l.receivedQty + qty);
    if (received > lineMaxReceivable(l) + 1e-9) throw new Error(`Line ${i + 1}: ${received} done is more than the ${l.qty} ordered.`);
    parts.push(`${qty} of ${l.qty} on line ${i + 1}`);
    return { ...l, receivedQty: received };
  });
  const text = `Confirmed done: ${parts.join("; ")}${note?.trim() ? ` (${note.trim()})` : ""}`;
  return addHistory({ ...po, lines, status: statusAfterReceipt(lines) }, user.name, text, at);
}
