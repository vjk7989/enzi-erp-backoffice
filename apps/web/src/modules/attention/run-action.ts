"use client";

import { addHistory, applyTransition } from "@enzi/domain/procurement/purchase-order";
import { transitionRequisition } from "@enzi/domain/procurement/requisition";
import { approveSample, awaitingSlot } from "@enzi/domain/procurement/sample";
import { toast } from "@enzi/ui";

import { useSession } from "@/src/data/session";
import { poHooks, poRepo } from "@/src/modules/buying/purchase-orders/data";
import { requisitionHooks, requisitionRepo } from "@/src/modules/buying/requisitions/data";
import { sampleHooks, sampleRepo } from "@/src/modules/buying/samples/data";

import type { Attention, AttentionAction } from "./engine";

/** Actions in progress, so a second click or a second tab-open cannot run the same thing twice. */
const inFlight = new Set<string>();

/**
 * Runs a card action by calling the same rules and updates the record's own screen uses.
 * Resolves to the sentence for "Done today", or null when the rule refused (the reason is toasted).
 */
export function useRunAction(): (item: Attention, action: AttentionAction) => Promise<string | null> {
  const { user } = useSession();
  const updatePo = poHooks.useUpdate();
  const updateReq = requisitionHooks.useUpdate();
  const updateSample = sampleHooks.useUpdate();

  return async (item, action) => {
    if (!action.run) return null;
    const key = `${item.kind}:${item.recordId}`;
    if (inFlight.has(key)) return null;
    inFlight.add(key);
    try {
      return await perform(item, action);
    } finally {
      inFlight.delete(key);
    }
  };

  async function perform(item: Attention, action: AttentionAction): Promise<string | null> {
    const ctx = { user, at: new Date().toISOString() };
    const refuse = (why: string) => {
      toast(why);
      return null;
    };
    const done = (message: string) => {
      toast(message);
      return message;
    };
    try {
      if (action.run === "credit-note" || action.run === "accept-short") {
        const po = await poRepo.get(item.recordId);
        if (!po) return refuse("That purchase order is no longer there.");
        const next =
          action.run === "accept-short"
            ? applyTransition(po, "closed", user, ctx.at, action.history)
            : addHistory(po, user.name, action.history ?? "Asked for a credit note", ctx.at);
        await updatePo.mutateAsync({ id: po.id, patch: { status: next.status, history: next.history } });
        return done(action.message ?? "Done.");
      }
      if (action.run === "approve-requisition") {
        const req = await requisitionRepo.get(item.recordId);
        if (!req) return refuse("That requisition is no longer there.");
        const r = transitionRequisition(req, "approved", ctx);
        if (!r.ok) return refuse(r.error);
        await updateReq.mutateAsync({ id: req.id, patch: r.patch });
        return done(`${req.number} is approved.`);
      }
      if (action.run === "approve-sample") {
        const sample = await sampleRepo.get(item.recordId);
        const slot = sample && awaitingSlot(sample);
        if (!sample || !slot) return refuse("That sample is not waiting for an approval any more.");
        const r = approveSample(sample, slot, ctx);
        if (!r.ok) return refuse(r.error);
        await updateSample.mutateAsync({ id: sample.id, patch: r.patch });
        return done(`${sample.number} is approved as ${slot}.`);
      }
    } catch (e) {
      return refuse(e instanceof Error ? e.message : "That did not save. Try again.");
    }
    return null;
  }
}
