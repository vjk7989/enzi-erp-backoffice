import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/making/production-orders.json";

import { ValidationError } from "@enzi/domain";
import { issuedQty } from "@enzi/domain/procurement/work-order";
import { applyTransition } from "@enzi/domain/procurement/purchase-order";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import { explodeBom } from "@enzi/domain/production/bom";
import { closeOut, consumptionPlan } from "@enzi/domain/production/close-out";
import { finalPassedQty } from "@enzi/domain/production/inspection";
import { balances } from "@enzi/domain/stock/ledger";
import {
  ProductionOrderSchema,
  addStageReport,
  recordStageLateReason,
  type DueStage,
  type FabricBy,
  type ProductionOrder,
  type ProductionStatus,
  type StageLateReason,
  type StageReportInput,
} from "@enzi/domain/production/order";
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
    const onHand: Record<string, number> = {};
    for (const b of balances((await ledgerRepo.list(ALL)).items, { state: "ready", locationId: factoryLocationId, ownerId: po.companyId })) {
      onHand[b.skuId] = (onHand[b.skuId] ?? 0) + b.qty;
    }
    const r = closeOut({
      order,
      plan,
      rows: plan.filter((p) => p.supplier === "enzi").map((p) => ({ materialId: p.materialId, consumed: p.consumed })),
      finalPassedQty: finalPassedQty(order.id, inspections),
      receivedGood,
      onHandAtFactory: onHand,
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
