import { z } from "zod";
import { APPROVE_ACTION, can } from "../access";
import { isRealDate } from "../dates";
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
    // A switched-off rule may name a role that has since lost the right; refusing it would discard the whole saved list.
    if (!r.active) return;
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
      byId: z.string().optional(),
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

export type ApprovalActor = { id: string; name: string; role: UserRole; status?: "active" | "inactive"; actsFor?: { role: UserRole; name: string }[] };
export type ApprovalResult = { ok: true; state: ApprovalState } | { ok: false; error: string };

const PERMISSION: Record<ApprovalDocument, string> = APPROVE_ACTION;
/** The action a person must hold to decide a document of this kind. */
export const approvePermission = (document: ApprovalDocument): string => PERMISSION[document];

/** Index of the level waiting for a decision, or -1 when nothing is waiting. */
export const currentLevel = (state: ApprovalState): number => (state.outcome === "pending" ? state.levels.findIndex((l) => l.status === "pending") : -1);

const SENT_IT = "You sent this for approval, so you cannot approve it for someone else.";
const EARLIER_LEVEL = "You already approved an earlier level of this order, so someone else must decide this one.";

/** Who may decide the current level, and for whom: the level's own role, or someone acting for a person of that role. Or the one sentence that says why not. */
function route(state: ApprovalState, document: ApprovalDocument, user: ApprovalActor | null | undefined): { ok: true; forName?: string } | { ok: false; error: string } {
  const notYours = { ok: false, error: "This level is not yours to decide." } as const;
  const i = currentLevel(state);
  if (i < 0 || !user) return notYours;
  const role = state.levels[i].role;
  let forName: string | undefined;
  if (!(user.role === role && can(user, PERMISSION[document]))) {
    const acting = user.actsFor?.find((a) => a.role === role && can({ role: a.role }, PERMISSION[document]));
    if (!acting) return notYours;
    if (state.submittedBy === user.id) return { ok: false, error: SENT_IT };
    forName = acting.name;
  }
  if (user.actsFor && state.levels.slice(0, i).some((l) => l.byId === user.id)) return { ok: false, error: EARLIER_LEVEL };
  return { ok: true, forName };
}

/** Only the current level's role (or a person acting for that role), and only someone who also holds the approve permission for this kind of document. */
export function canDecide(state: ApprovalState, document: ApprovalDocument, user: ApprovalActor | null | undefined): boolean {
  return route(state, document, user).ok;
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
  const r = route(state, document, user);
  if (!r.ok) return fail(r.error);
  const by = r.forName ? `${user.name} for ${r.forName}` : user.name;
  const levels = state.levels.map((l, j) => (j === i ? { ...l, status, by, byId: user.id, at, ...(note ? { note } : {}) } : l));
  const last = i === levels.length - 1;
  const outcome = status === "approved" ? (last ? "approved" : "pending") : status;
  return { ok: true, state: { ...state, levels, outcome, history: [{ at, by: user.name, text: r.forName ? `${text} for ${r.forName}` : text }, ...state.history] } };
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

/* ---------- delegation ---------- */

const day = (message: string) => z.string().refine(isRealDate, message);

export const DelegationSchema = z
  .object({
    id: z.string().min(1),
    createdAt: z.string(),
    updatedAt: z.string(),
    fromUserId: z.string().min(1, "Choose who is away."),
    toUserId: z.string().min(1, "Choose who approves for them."),
    startDate: day("Choose the first day."),
    endDate: day("Choose the last day."),
  })
  .refine((d) => !d.fromUserId || d.fromUserId !== d.toUserId, { path: ["toUserId"], message: "Pick someone else to approve for them." })
  .refine((d) => !isRealDate(d.startDate) || !isRealDate(d.endDate) || d.endDate >= d.startDate, { path: ["endDate"], message: "The last day cannot be before the first day." });
export type Delegation = z.infer<typeof DelegationSchema>;

/** Against a local date (yyyy-mm-dd), both days inclusive. */
export const delegationState = (d: Pick<Delegation, "startDate" | "endDate">, today: string): "active" | "planned" | "ended" =>
  today < d.startDate ? "planned" : today > d.endDate ? "ended" : "active";

/** Each active delegator this person approves for today. */
export function actsFor(
  userId: string,
  delegations: readonly Delegation[],
  users: readonly Pick<ApprovalActor, "id" | "name" | "role" | "status">[],
  today: string,
): { role: UserRole; name: string }[] {
  const out: { role: UserRole; name: string }[] = [];
  for (const d of delegations) {
    if (d.toUserId !== userId || delegationState(d, today) !== "active") continue;
    const from = users.find((u) => u.id === d.fromUserId);
    if (from && from.status !== "inactive") out.push({ role: from.role, name: from.name });
  }
  return out;
}
