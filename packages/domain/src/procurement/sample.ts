import { z } from "zod";

import { can } from "../access";
import { nextNumber } from "../masters";
import {
  HistoryEntrySchema,
  historyEntry,
  recordFields,
  type Actor,
  type Ctx,
  type Result,
} from "./requisition";

export const SAMPLE_STATUSES = ["requested", "received", "designer-approved", "approved", "rejected"] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];

/** Two approval slots, in order: the designer first, then the founder. Each is acted on by its own role only. */
export const SAMPLE_SLOTS = ["designer", "founder"] as const;
export type SampleSlot = (typeof SAMPLE_SLOTS)[number];

const ApprovalSchema = z.object({ by: z.string(), at: z.string(), note: z.string().optional() });

export const SampleSchema = z.object({
  ...recordFields,
  number: z.string().min(1),
  materialId: z.string().min(1),
  supplierId: z.string().min(1),
  /** First sample is round 1; a rejected one is followed by a new sample at round + 1. */
  round: z.number().int().min(1),
  previousSampleId: z.string().optional(),
  note: z.string().optional(),
  requestedAt: z.string(),
  status: z.enum(SAMPLE_STATUSES),
  approvals: z.object({ designer: ApprovalSchema.optional(), founder: ApprovalSchema.optional() }),
  rejection: z.object({ slot: z.enum(SAMPLE_SLOTS), by: z.string(), at: z.string(), reason: z.string() }).optional(),
  history: z.array(HistoryEntrySchema),
});
export type Sample = z.infer<typeof SampleSchema>;

export type SamplePatch = Partial<Pick<Sample, "status" | "approvals" | "rejection" | "history">>;

/** The slot that can act now, or null when the sample is not waiting on an approval. */
export function awaitingSlot(sample: Pick<Sample, "status">): SampleSlot | null {
  if (sample.status === "received") return "designer";
  if (sample.status === "designer-approved") return "founder";
  return null;
}

/** Each slot belongs to its own approval key: the designer's step to `sample.approveDesigner`, the founder's to `sample.approveFounder`. */
export const canActOnSlot = (user: Pick<Actor, "role">, slot: SampleSlot): boolean =>
  can(user, slot === "designer" ? "sample.approveDesigner" : "sample.approveFounder");

function checkSlot(sample: Sample, slot: SampleSlot, user: Actor): string | null {
  if (!canActOnSlot(user, slot)) return `Only the ${slot} can act on the ${slot} step.`;
  const open = awaitingSlot(sample);
  if (open === null) return "This sample is not waiting for an approval.";
  if (open !== slot) return open === "designer" ? "The designer has to approve first." : "The designer has already approved; this step is the founder's.";
  return null;
}

export function markSampleReceived(sample: Sample, ctx: Ctx): Result<SamplePatch> {
  if (!can(ctx.user, "sample.manage")) return { ok: false, error: "Only sourcing or the founder can do that." };
  if (sample.status !== "requested") return { ok: false, error: "Only a requested sample can be marked as received." };
  return {
    ok: true,
    patch: { status: "received", history: [...sample.history, historyEntry(ctx, `${ctx.user.name} marked the sample as received.`)] },
  };
}

export function approveSample(sample: Sample, slot: SampleSlot, ctx: Ctx, note?: string): Result<SamplePatch> {
  const error = checkSlot(sample, slot, ctx.user);
  if (error) return { ok: false, error };
  const trimmed = note?.trim();
  const approval = { by: ctx.user.name, at: ctx.at, ...(trimmed ? { note: trimmed } : {}) };
  const done = slot === "founder";
  return {
    ok: true,
    patch: {
      status: done ? "approved" : "designer-approved",
      approvals: { ...sample.approvals, [slot]: approval },
      history: [
        ...sample.history,
        historyEntry(ctx, `${ctx.user.name} approved the sample as ${slot}${done ? ", so it is approved for bulk." : "; it now waits for the founder."}`),
      ],
    },
  };
}

/** Either slot can reject; a reason is required. */
export function rejectSample(sample: Sample, slot: SampleSlot, reason: string, ctx: Ctx): Result<SamplePatch> {
  const error = checkSlot(sample, slot, ctx.user);
  if (error) return { ok: false, error };
  const why = reason.trim();
  if (!why) return { ok: false, error: "Say why it is rejected, so the mill knows what to fix." };
  return {
    ok: true,
    patch: {
      status: "rejected",
      rejection: { slot, by: ctx.user.name, at: ctx.at, reason: why },
      history: [...sample.history, historyEntry(ctx, `${ctx.user.name} rejected the sample as ${slot}: ${why}`)],
    },
  };
}

/** The next round after a rejection, ready to store. Pass `all` samples so a second next round is refused. */
export function newSampleRound(
  sample: Sample,
  ctx: Ctx,
  existingNumbers: readonly string[],
  all: readonly Pick<Sample, "previousSampleId">[] = [],
): Result<Omit<Sample, "id" | "createdAt" | "updatedAt">> {
  if (!can(ctx.user, "sample.manage")) return { ok: false, error: "Only sourcing or the founder can do that." };
  if (sample.status !== "rejected") return { ok: false, error: "A new round starts after a sample is rejected." };
  if (all.some((x) => x.previousSampleId === sample.id)) {
    return { ok: false, error: `Round ${sample.round + 1} has already been asked for.` };
  }
  return {
    ok: true,
    patch: {
      number: nextNumber("SMP", existingNumbers),
      materialId: sample.materialId,
      supplierId: sample.supplierId,
      round: sample.round + 1,
      previousSampleId: sample.id,
      requestedAt: ctx.at,
      status: "requested",
      approvals: {},
      history: [historyEntry(ctx, `${ctx.user.name} asked for round ${sample.round + 1} after round ${sample.round} was rejected.`)],
    },
  };
}
