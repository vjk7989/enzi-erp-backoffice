"use client";

/** Stored incoming shipments (E33). Every save runs in one queue with fresh reads, so a check cannot go stale. */
import { applyTransition, canTransition, isJobWork } from "@enzi/domain/procurement/purchase-order";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import {
  createIncoming,
  endIncoming,
  IncomingShipmentSchema,
  moveDate,
  recordStep,
  setPapers,
  type IncomingInput,
  type IncomingShipment,
} from "@enzi/domain/warehouse/incoming";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/incoming-shipments.json";
import { serial } from "../../making/tech-packs/data";
import { arrivalRepo } from "../../warehouse/arrivals/data";
import { locationRepo } from "../masters";
import { poRepo } from "../purchase-orders/data";
import { receiptRepo } from "../receipts/data";
import { supplierRepo } from "../suppliers/data";

export const incomingRepo = createLocalRepository<IncomingShipment>({
  name: "incoming-shipments",
  schema: IncomingShipmentSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "ish",
});
export const incomingHooks = createEntityHooks("incoming-shipments", incomingRepo);

const ALL = { pageSize: 10_000 } as const;
const gone = { ok: false as const, error: "We could not find this shipment." };
const allArrivals = async () => (await arrivalRepo.list(ALL)).items;

/** A new shipment, checked and numbered against what is stored now (R1 to R4). */
export const createIncomingNow = (input: IncomingInput, ctx: Ctx): Promise<Result<IncomingShipment>> =>
  serial(async () => {
    const made = createIncoming(input, ctx, {
      pos: (await poRepo.list(ALL)).items,
      suppliers: (await supplierRepo.list(ALL)).items,
      locations: (await locationRepo.list(ALL)).items,
      shipments: (await incomingRepo.list(ALL)).items,
      arrivals: await allArrivals(),
      receipts: (await receiptRepo.list(ALL)).items,
    });
    return made.ok ? { ok: true, patch: await incomingRepo.create(made.patch) } : made;
  });

/** Reads the shipment fresh, applies the rule and saves what it returns. */
const change = (id: string, rule: (s: IncomingShipment) => Result<Partial<IncomingShipment>> | Promise<Result<Partial<IncomingShipment>>>): Promise<Result<IncomingShipment>> =>
  serial(async () => {
    const s = await incomingRepo.get(id);
    if (!s) return gone;
    const made = await rule(s);
    return made.ok ? { ok: true, patch: await incomingRepo.update(id, made.patch) } : made;
  });

/** Moves a planned date. The planned arrival is fixed once goods of the shipment stand at the gate. */
export const moveIncomingDate = (id: string, step: keyof IncomingShipment["dates"], planned: string, ctx: Ctx, today: string) =>
  change(id, async (s) => {
    if (step === "arrives" && (await allArrivals()).some((a) => a.shipmentId === id))
      return { ok: false, error: `Goods of ${s.number} have reached the gate, so its planned arrival date can no longer be moved.` };
    return moveDate(s, step, planned, ctx, today);
  });

export const recordIncomingStep = (id: string, step: "landed" | "cleared", on: string, ctx: Ctx, today: string) => change(id, (s) => recordStep(s, step, on, ctx, today));

export const setIncomingPapers = (id: string, documents: IncomingShipment["documents"], billOfEntryNo: string, transportNo: string, ctx: Ctx) =>
  change(id, (s) => setPapers(s, documents, billOfEntryNo, transportNo, ctx));

export const endIncomingNow = (id: string, to: "lost" | "cancelled", reason: string, ctx: Ctx) =>
  change(id, async (s) => endIncoming(s, to, reason, ctx, await allArrivals()));

/** Records the departure, then moves orders to "Shipped" (R9). Re-reads everything in one queue; an order that cannot move is left and named in the toast. */
export function departIncoming(id: string, on: string, ctx: Ctx, today: string): Promise<Result<IncomingShipment> & { notMoved: string[] }> {
  return serial(async () => {
    const notMoved: string[] = [];
    const s = await incomingRepo.get(id);
    if (!s) return { ...gone, notMoved };
    const made = recordStep(s, "departed", on, ctx, today);
    if (!made.ok) return { ...made, notMoved };
    const saved = await incomingRepo.update(id, made.patch);
    for (const poId of new Set(saved.lines.map((l) => l.poId))) {
      const po = await poRepo.get(poId);
      if (!po || po.status === "shipped") continue;
      if ((po.status === "confirmed" || po.status === "in-production") && !isJobWork(po) && canTransition(po, "shipped", ctx.user)) {
        const next = applyTransition(po, "shipped", ctx.user, ctx.at);
        await poRepo.update(po.id, { status: next.status, history: next.history });
      } else notMoved.push(po.number);
    }
    return { ok: true, patch: saved, notMoved };
  });
}
