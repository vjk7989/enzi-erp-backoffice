import { z } from "zod";
import { can } from "../access";
import { MATERIAL_KINDS, USER_ROLES, type UserRole } from "../masters";

/**
 * The approval engine (ADR-033): rules say how many levels a document needs, the state walks the levels in order.
 * Pure functions; who may decide comes from `can()` plus the level's own role.
 */

export const APPROVAL_DOCUMENTS = ["po", "template", "work-order"] as const;
export type ApprovalDocument = (typeof APPROVAL_DOCUMENTS)[number];

export const ApprovalRuleSchema = z
  .object({
    id: z.string().min(1),
    createdAt: z.string(),
    updatedAt: z.string(),
    document: z.enum(APPROVAL_DOCUMENTS),
    name: z.string().trim().min(1, "Give the rule a name"),
    minValueInr: z.number().min(0, "Enter a value of zero or more"),
    maxValueInr: z.number().min(0).optional(),
    supplierIds: z.array(z.string()).optional(),
    materialKinds: z.array(z.enum(MATERIAL_KINDS)).optional(),
    companyIds: z.array(z.string()).optional(),
    levels: z.array(z.enum(USER_ROLES)).min(1, "Choose at least one level").max(3, "At most three levels"),
    active: z.boolean(),
  })
  .superRefine((r, ctx) => {
    for (const role of r.levels) {
      if (!can({ role }, PERMISSION[r.document])) ctx.addIssue({ code: "custom", path: ["levels"], message: `${role} does not hold ${PERMISSION[r.document]}, so it cannot approve a ${r.document}` });
    }
  })
  .refine((r) => r.maxValueInr === undefined || r.maxValueInr >= r.minValueInr, { path: ["maxValueInr"], message: "The top value cannot be below the bottom value" });
export type ApprovalRule = z.infer<typeof ApprovalRuleSchema>;

/** What a rule is matched against. */
export interface ApprovalSubject {
  document: ApprovalDocument;
  valueInr: number;
  supplierId?: string;
  companyId?: string;
  materialKinds?: readonly string[];
}

const matches = (r: ApprovalRule, s: ApprovalSubject): boolean =>
  r.active &&
  r.document === s.document &&
  s.valueInr >= r.minValueInr &&
  (r.maxValueInr === undefined || s.valueInr <= r.maxValueInr) &&
  (!r.supplierIds?.length || (!!s.supplierId && r.supplierIds.includes(s.supplierId))) &&
  (!r.companyIds?.length || (!!s.companyId && r.companyIds.includes(s.companyId))) &&
  (!r.materialKinds?.length || (s.materialKinds ?? []).some((k) => (r.materialKinds as readonly string[]).includes(k)));

/** The levels a document needs: of all active matching rules the one with the most levels wins, the first on a tie. Empty = no approval. */
export function requiredLevels(rules: readonly ApprovalRule[], subject: ApprovalSubject): UserRole[] {
  let best: ApprovalRule | undefined;
  for (const r of rules) if (matches(r, subject) && (!best || r.levels.length > best.levels.length)) best = r;
  return best ? [...best.levels] : [];
}

/* ---------- state ---------- */

export const LEVEL_STATUSES = ["pending", "approved", "rejected", "returned"] as const;
export const OUTCOMES = ["pending", "approved", "rejected", "returned", "withdrawn"] as const;

export const ApprovalStateSchema = z.object({
  levels: z.array(
    z.object({
      role: z.enum(USER_ROLES),
      status: z.enum(LEVEL_STATUSES),
      by: z.string().optional(),
      at: z.string().optional(),
      note: z.string().optional(),
    }),
  ),
  outcome: z.enum(OUTCOMES),
  submittedBy: z.string(),
  submittedAt: z.string(),
  revision: z.number().int().min(0),
  history: z.array(z.object({ at: z.string(), by: z.string(), text: z.string() })),
});
export type ApprovalState = z.infer<typeof ApprovalStateSchema>;

export type ApprovalActor = { id: string; name: string; role: UserRole; status?: "active" | "inactive" };
export type ApprovalResult = { ok: true; state: ApprovalState } | { ok: false; error: string };

const PERMISSION: Record<ApprovalDocument, string> = { po: "po.approve", "work-order": "po.approve", template: "template.approve" };
/** The action a person must hold to decide a document of this kind. */
export const approvePermission = (document: ApprovalDocument): string => PERMISSION[document];

/** Index of the level waiting for a decision, or -1 when nothing is waiting. */
export const currentLevel = (state: ApprovalState): number => (state.outcome === "pending" ? state.levels.findIndex((l) => l.status === "pending") : -1);

/** Only the current level's role, and only a person who also holds the approve permission for this kind of document. */
export function canDecide(state: ApprovalState, document: ApprovalDocument, user: ApprovalActor | null | undefined): boolean {
  const i = currentLevel(state);
  return i >= 0 && !!user && user.role === state.levels[i].role && can(user, PERMISSION[document]);
}

export type ApprovalAction = { type: "approve" } | { type: "reject"; note: string } | { type: "return"; comment: string } | { type: "withdraw" };

const fail = (error: string): ApprovalResult => ({ ok: false, error });

/** Starts a round: every level pending, in order. */
export function submit(levels: readonly UserRole[], by: ApprovalActor, at: string, revision = 0): ApprovalResult {
  if (levels.length < 1 || levels.length > 3) return fail("An approval needs one to three levels.");
  const text = `Sent for approval · ${levels.length === 1 ? "1 level" : `${levels.length} levels`}`;
  return {
    ok: true,
    state: {
      levels: levels.map((role) => ({ role, status: "pending" as const })),
      outcome: "pending",
      submittedBy: by.id,
      submittedAt: at,
      revision,
      history: [{ at, by: by.name, text }],
    },
  };
}

function decide(state: ApprovalState, document: ApprovalDocument, user: ApprovalActor, at: string, status: "approved" | "rejected" | "returned", note: string | undefined, text: string): ApprovalResult {
  const i = currentLevel(state);
  if (i < 0) return fail("Nothing is waiting for approval.");
  if (!canDecide(state, document, user)) return fail("This level is not yours to decide.");
  const levels = state.levels.map((l, j) => (j === i ? { ...l, status, by: user.name, at, ...(note ? { note } : {}) } : l));
  const last = i === levels.length - 1;
  const outcome = status === "approved" ? (last ? "approved" : "pending") : status;
  return { ok: true, state: { ...state, levels, outcome, history: [{ at, by: user.name, text }, ...state.history] } };
}

export const approve = (state: ApprovalState, document: ApprovalDocument, user: ApprovalActor, at: string, note?: string): ApprovalResult =>
  decide(state, document, user, at, "approved", note?.trim() || undefined, `Approved at level ${currentLevel(state) + 1} of ${state.levels.length}`);

export function reject(state: ApprovalState, document: ApprovalDocument, user: ApprovalActor, at: string, note: string): ApprovalResult {
  if (!note.trim()) return fail("Say why you are rejecting it.");
  return decide(state, document, user, at, "rejected", note.trim(), `Rejected: ${note.trim()}`);
}

export function returnForChanges(state: ApprovalState, document: ApprovalDocument, user: ApprovalActor, at: string, comment?: string): ApprovalResult {
  const c = comment?.trim();
  if (!c) return fail("Say what needs to change.");
  return decide(state, document, user, at, "returned", c, `Returned for changes: ${c}`);
}

/** Only the person who sent it in can take it back. */
export function withdraw(state: ApprovalState, user: ApprovalActor, at: string): ApprovalResult {
  if (state.outcome !== "pending") return fail("Nothing is waiting for approval.");
  if (user.id !== state.submittedBy) return fail("Only the person who sent it for approval can withdraw it.");
  return { ok: true, state: { ...state, outcome: "withdrawn", history: [{ at, by: user.name, text: "Withdrew the approval request" }, ...state.history] } };
}
