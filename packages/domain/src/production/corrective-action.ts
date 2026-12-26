// A supplier problem with an owner and a due date: open -> done -> closed after a quality check (E32 R6-R8).
import { z } from "zod";

import { can } from "../access";
import { isRealDate, localToday } from "../dates";
import { nextNumber } from "../masters";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "../procurement/requisition";

export const ACTION_STATUSES = ["open", "done", "closed"] as const;
/** Where an action can come from. */
export const ACTION_SOURCES = ["inspection", "receipt", "roll"] as const;

export const CorrectiveActionSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^CA-/),
  supplierId: z.string().min(1),
  problem: z.string().min(1),
  ownerId: z.string().min(1),
  dueOn: isoDate,
  source: z.object({ type: z.enum(ACTION_SOURCES), id: z.string().min(1) }).optional(),
  status: z.enum(ACTION_STATUSES),
  /** What was done about it. */
  fix: z.string().optional(),
  history: z.array(HistoryEntrySchema),
});
export type CorrectiveAction = z.infer<typeof CorrectiveActionSchema>;
export type NewCorrectiveAction = Omit<CorrectiveAction, "id" | "createdAt" | "updatedAt">;
export type CorrectiveActionPatch = Partial<Pick<CorrectiveAction, "status" | "fix" | "dueOn" | "ownerId">> & Pick<CorrectiveAction, "history">;
export type ActionInput = Pick<CorrectiveAction, "supplierId" | "problem" | "ownerId" | "dueOn" | "source">;

type Who = Parameters<typeof can>[0];
type Owner = NonNullable<Who> & { id: string; name: string };

/** An owner must be able to mark the action done: active, with the right to manage inspections. */
export const canOwnAction = (u: Who): boolean => can(u, "inspection.manage");
const OWNER_PROBLEM = "Pick an active owner who can mark the action done.";

/** Why this cannot be a due date, or undefined. */
function dueProblem(dueOn: string, ctx: Ctx): string | undefined {
  if (!isoDate.safeParse(dueOn).success || !isRealDate(dueOn)) return "Pick a due date.";
  if (dueOn < localToday(new Date(ctx.at))) return "The due date must be today or later.";
}

/** A new open action: supplier, problem, an active owner and a due date today or later. */
export function openAction(
  input: ActionInput,
  ctx: Ctx,
  all: readonly Pick<CorrectiveAction, "number">[],
  users: readonly Owner[],
): Result<NewCorrectiveAction> {
  if (!can(ctx.user, "inspection.manage")) return { ok: false, error: "You cannot open corrective actions." };
  const problem = input.problem.trim();
  if (!input.supplierId) return { ok: false, error: "Pick the supplier." };
  if (!problem) return { ok: false, error: "Say what is wrong." };
  if (!canOwnAction(users.find((u) => u.id === input.ownerId))) return { ok: false, error: OWNER_PROBLEM };
  const late = dueProblem(input.dueOn, ctx);
  if (late) return { ok: false, error: late };
  return {
    ok: true,
    patch: {
      ...input,
      problem,
      number: nextNumber("CA", all.map((a) => a.number)),
      status: "open",
      history: [historyEntry(ctx, `${ctx.user.name} opened the action.`)],
    },
  };
}

/** Open only: another owner or due date. A late date may stay when only the owner changes. */
export function changeAction(a: CorrectiveAction, to: { ownerId: string; dueOn: string }, ctx: Ctx, users: readonly Owner[]): Result<CorrectiveActionPatch> {
  if (!can(ctx.user, "inspection.manage")) return { ok: false, error: "You cannot change corrective actions." };
  if (a.status !== "open") return { ok: false, error: "Only an open action can be changed." };
  const owner = users.find((u) => u.id === to.ownerId);
  if (!owner || !canOwnAction(owner)) return { ok: false, error: OWNER_PROBLEM };
  const changes: string[] = [];
  if (to.ownerId !== a.ownerId) changes.push(`the owner from ${users.find((u) => u.id === a.ownerId)?.name ?? a.ownerId} to ${owner.name}`);
  if (to.dueOn !== a.dueOn) {
    const late = dueProblem(to.dueOn, ctx);
    if (late) return { ok: false, error: late };
    changes.push(`the due date from ${a.dueOn} to ${to.dueOn}`);
  }
  if (!changes.length) return { ok: false, error: "Nothing was changed." };
  return { ok: true, patch: { ...to, history: [...a.history, historyEntry(ctx, `${ctx.user.name} changed ${changes.join(" and ")}.`)] } };
}

/** Open only: the owner's side says what was fixed. */
export function markDone(a: CorrectiveAction, fix: string, ctx: Ctx): Result<CorrectiveActionPatch> {
  if (!can(ctx.user, "inspection.manage")) return { ok: false, error: "You cannot mark corrective actions done." };
  if (a.status !== "open") return { ok: false, error: "Only an open action can be marked done." };
  const said = fix.trim();
  if (!said) return { ok: false, error: "Say what was fixed." };
  return { ok: true, patch: { status: "done", fix: said, history: [...a.history, historyEntry(ctx, `${ctx.user.name} marked it done: ${said}`)] } };
}

/** Done only: the quality check closes it, or sends it back to open with a new due date. */
export function checkAction(a: CorrectiveAction, fixed: boolean, ctx: Ctx, newDueOn?: string): Result<CorrectiveActionPatch> {
  if (!can(ctx.user, "inspection.record")) return { ok: false, error: "Only quality control or the founder can check a corrective action." };
  if (a.status !== "done") return { ok: false, error: "Only an action marked done can be checked." };
  if (fixed) return { ok: true, patch: { status: "closed", history: [...a.history, historyEntry(ctx, `${ctx.user.name} checked it and closed the action.`)] } };
  const late = dueProblem(newDueOn ?? "", ctx);
  if (late) return { ok: false, error: late };
  return {
    ok: true,
    patch: { status: "open", dueOn: newDueOn, history: [...a.history, historyEntry(ctx, `${ctx.user.name} checked it: not fixed. New due date ${newDueOn}.`)] },
  };
}

/** Open and due before today. */
export const isLate = (a: Pick<CorrectiveAction, "status" | "dueOn">, today: string): boolean => a.status === "open" && a.dueOn < today;
