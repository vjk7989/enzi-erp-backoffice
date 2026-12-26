import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/making/production-orders.json";

import { ValidationError } from "@enzi/domain";
import { issuedQty } from "@enzi/domain/procurement/work-order";
import { applyTransition } from "@enzi/domain/procurement/purchase-order";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import { explodeBom } from "@enzi/domain/production/bom";
import { closeOut, consumptionPlan, orderStock, takeFrom, type FactoryStock } from "@enzi/domain/production/close-out";
import { finalPassedQty } from "@enzi/domain/production/inspection";
import { balances, type Movement } from "@enzi/domain/stock/ledger";
import {
  ProductionOrderSchema,
  addStageReport,
  recordStageLateReason,
  reviseFinish,
  type DueStage,
  type FabricBy,
  type ProductionOrder,
  type ProductionStatus,
  type StageLateReason,
  type StageReportInput,
} from "@enzi/domain/production/order";
import { jobFigures } from "@enzi/domain/production/stages";
import {
  closeJobShort,
  receiveFromJobber,
  sendToJobber,
  type JobPatch,
  type ReceiveInput,
  type SendInput,
} from "@enzi/domain/production/stage-jobs";
import type { StatusTone } from "@enzi/ui";

import { materialRepo } from "../../buying/materials/data";
import { poRepo } from "../../buying/purchase-orders/data";
import { supplierRepo } from "../../buying/suppliers/data";
import { ledgerRepo } from "../../stock/ledger/data";
import { inspectionRepo } from "../inspections/data";
import { serial, techPackRepo } from "../tech-packs/data";

export const productionOrderRepo = createLocalRepository({
  name: "production-orders",
  schema: ProductionOrderSchema,
  seed: seed as unknown as Omit<ProductionOrder, "createdAt" | "updatedAt">[],
  version: 1,
});

export const productionOrderHooks = createEntityHooks("production-orders", productionOrderRepo);

export const PRODUCTION_STATUS_LABELS: Record<ProductionStatus, string> = {
  planned: "Planned",
  "in-production": "In production",
  closed: "Closed",
};

export const PRODUCTION_STATUS_TONES: Record<ProductionStatus, StatusTone> = {
  planned: "blue",
  "in-production": "amber",
  closed: "neutral",
};

/** "ember" → "Ember" */
export const colourName = (code: string) => code.charAt(0).toUpperCase() + code.slice(1);

/** Writes one stage report. The order is saved first, then (on the first report) the PO moves to in-production. `poProblem` says why the PO could not move; the report is saved either way. */
export function reportStage(orderId: string, input: StageReportInput, ctx: Ctx, today: string): Promise<Result<ProductionOrder> & { poProblem?: string }> {
  return serial(async () => {
    const order = await productionOrderRepo.get(orderId);
    if (!order) return { ok: false as const, error: "That production order is no longer there." };
    const po = await poRepo.get(order.poId);
    const line = po?.lines.find((l) => l.id === order.poLineId);
    const r = addStageReport(order, input, ctx, today, (line?.tolerancePct ?? 0) / 100);
    if (!r.ok) return r;
    const { movePoToInProduction, ...patch } = r.patch;
    const saved = await productionOrderRepo.update(order.id, patch);
    let poProblem: string | undefined;
    if (movePoToInProduction && po && po.status !== "in-production") {
      try {
        const next = applyTransition(po, "in-production", ctx.user, ctx.at, `Production ${order.number} started: first stage report.`);
        await poRepo.update(po.id, { status: next.status, history: next.history });
      } catch (e) {
        poProblem = `${po.number} could not be moved to in-production${e instanceof Error ? ` (${e.message})` : ""}.`;
      }
    }
    return { ok: true as const, patch: saved, poProblem };
  });
}

/** Saves a job patch, then (on the first report) moves the PO to in-production, as `reportStage` does. */
async function saveJobPatch(order: ProductionOrder, patch: JobPatch, ctx: Ctx): Promise<Result<ProductionOrder> & { poProblem?: string }> {
  const { movePoToInProduction, ...rest } = patch;
  const saved = await productionOrderRepo.update(order.id, rest);
  const po = await poRepo.get(order.poId);
  let poProblem: string | undefined;
  if (movePoToInProduction && po && po.status !== "in-production") {
    try {
      const next = applyTransition(po, "in-production", ctx.user, ctx.at, `Production ${order.number} started: first stage report.`);
      await poRepo.update(po.id, { status: next.status, history: next.history });
    } catch (e) {
      poProblem = `${po.number} could not be moved to in-production${e instanceof Error ? ` (${e.message})` : ""}.`;
    }
  }
  return { ok: true as const, patch: saved, poProblem };
}

async function jobContext(orderId: string) {
  const order = await productionOrderRepo.get(orderId);
  if (!order) return null;
  const po = await poRepo.get(order.poId);
  const line = po?.lines.find((l) => l.id === order.poLineId);
  return { order, tolerance: (line?.tolerancePct ?? 0) / 100, jobbers: (await supplierRepo.list(ALL)).items };
}

const GONE = { ok: false as const, error: "That production order is no longer there." };

/** Sends pieces of a job-work stage to a jobber on a new challan. */
export function sendJob(orderId: string, input: SendInput, ctx: Ctx, today: string): Promise<Result<ProductionOrder> & { poProblem?: string }> {
  return serial(async () => {
    const c = await jobContext(orderId);
    if (!c) return GONE;
    const challans = (await productionOrderRepo.list(ALL)).items.flatMap((o) => (o.jobs ?? []).map((j) => j.challan));
    const r = sendToJobber(c.order, input, { jobbers: c.jobbers, challans, ctx, today, tolerance: c.tolerance });
    return r.ok ? saveJobPatch(c.order, r.patch, ctx) : r;
  });
}

/** Receives pieces back on a job; one stage report is written. With `closeReason`, pieces still out after this receipt are then closed short, in the same write; a refusal of either step saves nothing. */
export function receiveJob(
  orderId: string,
  jobId: string,
  input: ReceiveInput,
  ctx: Ctx,
  today: string,
  closeReason?: string,
): Promise<Result<ProductionOrder> & { poProblem?: string }> {
  return serial(async () => {
    const c = await jobContext(orderId);
    if (!c) return GONE;
    const r = receiveFromJobber(c.order, jobId, input, ctx, today, c.tolerance, c.jobbers);
    if (!r.ok) return r;
    const job = r.patch.jobs.find((j) => j.id === jobId);
    if (closeReason === undefined || !job || jobFigures(job).out === 0) return saveJobPatch(c.order, r.patch, ctx);
    const { movePoToInProduction, ...rest } = r.patch;
    const k = closeJobShort({ ...c.order, ...rest }, jobId, closeReason, ctx, today, c.tolerance, c.jobbers);
    return k.ok ? saveJobPatch(c.order, { ...k.patch, movePoToInProduction: movePoToInProduction || k.patch.movePoToInProduction }, ctx) : k;
  });
}

/** Closes a job short: the pieces still out are written off as lost. */
export function closeJob(orderId: string, jobId: string, reason: string, ctx: Ctx, today: string): Promise<Result<ProductionOrder> & { poProblem?: string }> {
  return serial(async () => {
    const c = await jobContext(orderId);
    if (!c) return GONE;
    const r = closeJobShort(c.order, jobId, reason, ctx, today, c.tolerance, c.jobbers);
    return r.ok ? saveJobPatch(c.order, r.patch, ctx) : r;
  });
}

/** Saves the reason a stage (or ex-factory) is late. */
export function lateReason(
  orderId: string,
  stage: DueStage,
  input: { reason: StageLateReason["reason"]; note?: string },
  ctx: Ctx,
  today: string,
): Promise<Result<ProductionOrder>> {
  return serial(async () => {
    const order = await productionOrderRepo.get(orderId);
    if (!order) return { ok: false as const, error: "That production order is no longer there." };
    const r = recordStageLateReason(order, stage, input, ctx, today);
    return r.ok ? { ok: true as const, patch: await productionOrderRepo.update(order.id, r.patch) } : r;
  });
}

/** Saves a new finish date. Re-read inside the queue, so a second click sees the date already changed. */
export function newFinishDate(
  orderId: string,
  input: { exFactory: string; reason: StageLateReason["reason"]; note?: string },
  ctx: Ctx,
  today: string,
): Promise<Result<ProductionOrder>> {
  return serial(async () => {
    const order = await productionOrderRepo.get(orderId);
    if (!order) return { ok: false as const, error: "That production order is no longer there." };
    const r = reviseFinish(order, input, ctx, today);
    return r.ok ? { ok: true as const, patch: await productionOrderRepo.update(order.id, r.patch) } : r;
  });
}

/** Ready stock at a factory place for one owner, roll by roll. */
export const factoryStock = (movements: readonly Movement[], locationId: string, ownerId: string): FactoryStock[] =>
  balances(movements, { state: "ready", locationId, ownerId }).map((b) => ({ materialId: b.skuId, lotId: b.lotId, qty: b.qty }));

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

/**
 * Closes an order once. Everything is re-read inside the queue, so a second click or tab sees the order already closed.
 * The consumption movements go into the ledger first; only when it accepts them is the order patched. A refusal writes nothing.
 * `consumed` holds the quantities the user typed; a material left out defaults as in `consumptionPlan`.
 */
export function closeOutOrder(orderId: string, consumed: Record<string, number>, ctx: Ctx): Promise<Result<ProductionOrder>> {
  return serial(async () => {
    const order = await productionOrderRepo.get(orderId);
    if (!order) return { ok: false as const, error: "That production order is no longer there." };
    const po = await poRepo.get(order.poId);
    const pack = await techPackRepo.get(order.techPackId);
    const factoryLocationId = po && (await supplierRepo.get(po.supplierId))?.locationId;
    if (!po || !pack || !factoryLocationId) return { ok: false as const, error: "The purchase order, tech pack or factory place of this order is missing." };
    const receivedGood = po.lines.find((l) => l.id === order.poLineId)?.receivedQty ?? 0;
    const materials = (await materialRepo.list(ALL)).items;
    const exploded = explodeBom(pack.bom, order.colourCode, materials, receivedGood);
    if (exploded.problem) return { ok: false as const, error: exploded.problem };
    const plan = consumptionPlan({
      order,
      techPack: pack,
      materials,
      receivedGood,
      issuedByMaterial: Object.fromEntries(po.components?.map((c) => [c.materialId, issuedQty(po, c.materialId)]) ?? []),
      fabricBy: order.fabricBy,
      fabricIds: materials.filter((x) => x.kind === "fabric").map((x) => x.id),
      consumedByMaterial: consumed,
    });
    const inspections = (await inspectionRepo.list(ALL)).items;
    const stock = factoryStock((await ledgerRepo.list(ALL)).items, factoryLocationId, po.companyId);
    // One figure per material: it is taken from the order's rolls first. More than they hold stays one row, so closeOut refuses it.
    const enzi = plan.filter((p) => p.supplier === "enzi").map((p) => {
      const held = orderStock(po, stock, p.materialId);
      const taken = p.consumed > 0 ? takeFrom(held, p.consumed) : undefined;
      return taken
        ? { held, rows: taken.map((t) => ({ materialId: t.materialId, lotId: t.lotId, consumed: t.qty })) }
        : { held: [{ materialId: p.materialId, qty: held.reduce((t, s) => t + s.qty, 0) }], rows: [{ materialId: p.materialId, consumed: p.consumed }] };
    });
    const r = closeOut({
      order,
      plan,
      rows: enzi.flatMap((e) => e.rows),
      finalPassedQty: finalPassedQty(order.id, inspections),
      receivedGood,
      onHandAtFactory: enzi.flatMap((e) => e.held),
      factoryLocationId,
      ownerId: po.companyId,
      ctx,
      materialName: (id) => materials.find((x) => x.id === id)?.name ?? id,
    });
    if (!r.ok) return r;
    try {
      if (r.patch.movements.length > 0) await ledgerRepo.append(r.patch.movements);
    } catch (e) {
      const why = e instanceof ValidationError ? Object.values(e.fieldErrors).flat()[0] : e instanceof Error ? e.message : undefined;
      return { ok: false as const, error: why ?? "The stock could not be written." };
    }
    return { ok: true as const, patch: await productionOrderRepo.update(order.id, r.patch.patch) };
  });
}

export const FABRIC_LABELS: Record<FabricBy, string> = { enzi: "ENZI supplies the fabric", factory: "The factory buys the fabric", mixed: "Mixed" };
