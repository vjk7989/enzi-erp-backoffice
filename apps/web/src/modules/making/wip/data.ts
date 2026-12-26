import { ValidationError } from "@enzi/domain";
import { localToday } from "@enzi/domain/dates";
import { averageCosts, type SkuCost } from "@enzi/domain/finance/valuation";
import type { Ctx, Result } from "@enzi/domain/procurement/requisition";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { orderStock } from "@enzi/domain/production/close-out";
import type { ProductionOrder } from "@enzi/domain/production/order";
import { isReversed } from "@enzi/domain/finance/journal";
import { wipOf, type Wip } from "@enzi/domain/production/wip";
import { writeOffOrder, type WriteOffInput } from "@enzi/domain/production/write-off";
import { useMemo } from "react";

import { jobberBillHooks } from "../../buying/jobber-bills/data";
import { locationRepo, useMasters } from "../../buying/masters";
import { materialHooks, materialRepo } from "../../buying/materials/data";
import { ALL_ROWS, poHooks, poRepo } from "../../buying/purchase-orders/data";
import { receiptHooks } from "../../buying/receipts/data";
import { supplierRepo } from "../../buying/suppliers/data";
import { bookHooks, journalHooks } from "../../money/data";
import { costEvents, landedCostHooks } from "../../money/landed-costs/data";
import { ledgerRepo, useMovements } from "../../stock/ledger/data";
import { ALL, stylesHooks } from "../../stock/styles/data";
import { factoryStock, productionOrderHooks, productionOrderRepo } from "../production-orders/data";
import { serial } from "../tech-packs/data";

/** Only the India book is valued (R4). */
export const WIP_BOOK = "co-in";
const WIP_ACCOUNT = "1330";
const ALL_PAGES = { pageSize: Number.MAX_SAFE_INTEGER };
const PLACE_KINDS = ["warehouse", "store", "office"];

export type WipRow = {
  order: ProductionOrder;
  po: PurchaseOrder;
  /** Null when the order is not in the India book. */
  wip: Wip | null;
  factoryLocationId: string | undefined;
  /** Ready stock at the factory place this order can draw on, by material. */
  onHand: Record<string, number>;
};

/** Every open order with what it holds at cost, the job-work total, and the 1330 balance of the India book. */
export function useWip(today = localToday()) {
  const orders = productionOrderHooks.useList(ALL);
  const pos = poHooks.useList(ALL_ROWS);
  const receipts = receiptHooks.useList(ALL_ROWS);
  const bills = jobberBillHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const books = bookHooks.useList(ALL);
  const materials = materialHooks.useList(ALL);
  const lcs = landedCostHooks.useList(ALL);
  const styles = stylesHooks.useList(ALL);
  const movements = useMovements();
  const m = useMasters();
  const loading = [orders, pos, receipts, bills, journals, books, materials, lcs, styles, movements].some((q) => q.isPending) || m.loading;
  const failed = orders.isError;

  return useMemo(() => {
    if (loading) return { loading: true as const, failed, rows: [] as WipRow[], materialMinor: 0, labourMinor: 0, conversionMinor: 0, glMinor: 0, today };
    const { events } = costEvents({
      receipts: receipts.data!.items,
      pos: pos.data!.items,
      materials: materials.data!.items,
      landedCosts: lcs.data!.items,
      rates: m.fx,
      books: books.data!.items,
      styles: styles.data!.items,
      movements: movements.data!,
      journals: journals.data!.items,
    });
    const avg = averageCosts(events, { companyId: WIP_BOOK, asOf: today, styles: styles.data!.items });
    const averages: Record<string, SkuCost> = avg.ok ? avg.patch.costs : {};
    const rows = orders
      .data!.items.filter((o) => o.status !== "closed")
      .sort((a, b) => a.number.localeCompare(b.number))
      .flatMap((order): WipRow[] => {
        const po = pos.data!.items.find((p) => p.id === order.poId);
        if (!po) return [];
        const factoryLocationId = m.supplier(po.supplierId)?.locationId;
        const onHand: Record<string, number> = {};
        if (factoryLocationId) {
          const stock = factoryStock(movements.data!, factoryLocationId, po.companyId);
          for (const c of po.components ?? []) onHand[c.materialId] = orderStock(po, stock, c.materialId).reduce((s, r) => s + r.qty, 0);
        }
        const wip =
          po.companyId === WIP_BOOK
            ? wipOf({
                order,
                po,
                receivedQty: po.lines.find((l) => l.id === order.poLineId)?.receivedQty ?? 0,
                bills: bills.data!.items,
                averages,
                today,
                receiptDays: receipts.data!.items.filter((r) => r.poId === po.id && r.status === "posted").map((r) => r.receivedOn),
              })
            : null;
        return [{ order, po, wip, factoryLocationId, onHand }];
      });
    const valued = rows.flatMap((r) => (r.wip ? [r.wip] : []));
    const glMinor = journals
      .data!.items.filter((j) => j.companyId === WIP_BOOK)
      .flatMap((j) => j.lines)
      .filter((l) => l.account === WIP_ACCOUNT)
      .reduce((s, l) => s + l.debit - l.credit, 0);
    // conversion extra cost clears 1330 with no production order; a reversed journal cleared nothing
    const conversionMinor = journals
      .data!.items.filter((j) => j.companyId === WIP_BOOK && j.source !== "manual" && j.source.type === "stock-conversion" && !isReversed(j, journals.data!.items))
      .flatMap((j) => j.lines)
      .filter((l) => l.account === WIP_ACCOUNT)
      .reduce((s, l) => s + l.credit, 0);
    return {
      loading: false as const,
      failed,
      rows,
      materialMinor: valued.reduce((s, w) => s + w.materialMinor, 0),
      labourMinor: valued.reduce((s, w) => s + w.labourMinor, 0),
      conversionMinor,
      glMinor,
      today,
    };
  }, [loading, failed, today, orders.data, pos.data, receipts.data, bills.data, journals.data, books.data, materials.data, lcs.data, styles.data, movements.data, m]);
}

/** ENZI's own places: where written-off materials can go back to. */
export const isEnziPlace = (l: { kind: string; status?: string }) => PLACE_KINDS.includes(l.kind) && (l.status ?? "active") === "active";

/**
 * Writes an order off once. Everything is re-read inside the queue, so a second click or tab sees the order already closed.
 * The movements go into the ledger first; only when it accepts them is the order patched. A refusal writes nothing.
 */
export function writeOff(orderId: string, input: WriteOffInput, ctx: Ctx): Promise<Result<ProductionOrder>> {
  return serial(async () => {
    const order = await productionOrderRepo.get(orderId);
    if (!order) return { ok: false as const, error: "That production order is no longer there." };
    const po = await poRepo.get(order.poId);
    const factoryLocationId = po && (await supplierRepo.get(po.supplierId))?.locationId;
    if (!po || !factoryLocationId) return { ok: false as const, error: "The purchase order or factory place of this order is missing." };
    const materials = (await materialRepo.list(ALL_PAGES)).items;
    const stock = factoryStock((await ledgerRepo.list(ALL_PAGES)).items, factoryLocationId, po.companyId);
    const r = writeOffOrder(order, input, {
      po,
      onHandAtFactory: (po.components ?? []).flatMap((c) => orderStock(po, stock, c.materialId)),
      factoryLocationId,
      placeIds: (await locationRepo.list(ALL_PAGES)).items.filter(isEnziPlace).map((l) => l.id),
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
