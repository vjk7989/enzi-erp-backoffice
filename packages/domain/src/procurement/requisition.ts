import { z } from "zod";

import { ACTIONS, can } from "../access";
import { UOMS, type UserRole } from "../masters";

/** Fields every stored record carries (same shape as the masters). */
export const recordFields = {
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
};

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

export const HistoryEntrySchema = z.object({ at: z.string(), by: z.string(), text: z.string() });
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

export type Actor = { id: string; name: string; role: UserRole };
/** Who is acting and when; passed in so the rules stay pure. */
export type Ctx = { user: Actor; at: string };
/** A rule either returns the fields to save, or one sentence saying why not. */
export type Result<P> = { ok: true; patch: P } | { ok: false; error: string };

/** Who may approve requisitions, read from the access matrix; return notes still build on it until they ask `can()` too. */
export const BUYER_ROLES: readonly UserRole[] = ACTIONS.find((a) => a.key === "requisition.approve")!.roles;
/** Kept for `access.test.ts` and old callers; new code asks `can(user, key)` for the action it means. */
export const isBuyer = (user: Actor) => can(user, "requisition.approve");

export const historyEntry = (ctx: Ctx, text: string): HistoryEntry => ({
  at: ctx.at,
  by: ctx.user.name,
  text,
});

/** "quotes-in" → "Quotes in". */
export function statusLabel(status: string): string {
  const spaced = status.replace(/-/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export const REQUISITION_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "rejected",
  "withdrawn",
  "converted",
] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

export const RequisitionLineSchema = z.object({
  /** Set when the line is a known material; free-text lines leave it out. */
  materialId: z.string().min(1).optional(),
  description: z.string().trim().min(1, "Say what is needed"),
  qty: z.number().positive("Quantity must be more than zero"),
  uom: z.enum(UOMS),
});
export type RequisitionLine = z.infer<typeof RequisitionLineSchema>;

export const RequisitionSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  requestedBy: z.string().min(1),
  reason: z.string().trim().min(1, "Say what this is for"),
  neededBy: isoDate,
  lines: z.array(RequisitionLineSchema).min(1, "Add at least one line"),
  status: z.enum(REQUISITION_STATUSES),
  rejectionReason: z.string().optional(),
  history: z.array(HistoryEntrySchema),
});
export type Requisition = z.infer<typeof RequisitionSchema>;

const NEXT: Record<RequisitionStatus, readonly RequisitionStatus[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected", "withdrawn"],
  approved: ["converted"],
  rejected: [],
  withdrawn: [],
  converted: [],
};

export type RequisitionPatch = Pick<Requisition, "status" | "history"> & { rejectionReason?: string };

/**
 * Move a requisition on. Submit and withdraw belong to the requester or the founder;
 * approve, reject and convert belong to sourcing or the founder. Reject needs a reason.
 * `via` names what a conversion started ("a quote request", "a purchase order").
 */
export function transitionRequisition(
  req: Requisition,
  to: RequisitionStatus,
  ctx: Ctx,
  opts: { reason?: string; via?: string } = {},
): Result<RequisitionPatch> {
  if (!NEXT[req.status].includes(to)) {
    return { ok: false, error: `A ${req.status} requisition cannot become ${to}.` };
  }
  const { user } = ctx;
  // Per-record rule: the person who asked submits and withdraws their own requisition; requisition.override covers anyone's.
  const ownerOrFounder = user.id === req.requestedBy || can(user, "requisition.override");
  if ((to === "submitted" || to === "withdrawn") && !(can(user, "requisition.raise") && ownerOrFounder)) {
    return { ok: false, error: "Only the person who asked, or the founder, can do that." };
  }
  if ((to === "approved" || to === "rejected" || to === "converted") && !can(user, "requisition.approve")) {
    return { ok: false, error: "Only sourcing or the founder can do that." };
  }
  const reason = opts.reason?.trim();
  if (to === "rejected" && !reason) {
    return { ok: false, error: "Say why it is rejected, so the requester knows." };
  }

  const text = {
    submitted: `${user.name} submitted the requisition for approval.`,
    approved: `${user.name} approved the requisition.`,
    rejected: `${user.name} rejected the requisition: ${reason}`,
    withdrawn: `${user.name} withdrew the requisition.`,
    converted: `${user.name} started ${opts.via ?? "the next step"} from this requisition.`,
    draft: "",
  }[to];
  return {
    ok: true,
    patch: {
      status: to,
      history: [...req.history, historyEntry(ctx, text)],
      ...(to === "rejected" ? { rejectionReason: reason } : {}),
    },
  };
}
