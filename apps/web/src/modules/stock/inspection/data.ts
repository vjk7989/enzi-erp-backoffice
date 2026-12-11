"use client";

import { ValidationError } from "@enzi/domain";
import { balances, type BalanceRow, type Movement, type NewMovement } from "@enzi/domain/stock/ledger";
import { customsOwnerChange, lineQcFromStock, lineSkuIds, receiptStock, releaseStock, type ReleaseInput, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/src/data/session";
import { materialRepo } from "../../buying/materials/data";
import { receiptRepo } from "../../buying/receipts/data";
import { ledgerRepo, MOVEMENTS_KEY } from "../ledger/data";

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

export type ReleaseItem = Omit<ReleaseInput, "at" | "by">;

/**
 * Pieces that putaway has put in a bin come back to the receiving area (a paired bin move) before the decision is written
 * on the receipt, so the receipt's own movements stay balanced; they are put away again to their new state's bin.
 */
function backToReceiving(i: ReleaseItem, ledger: readonly Movement[], at: string, by: string): NewMovement[] {
  const spots = balances(ledger, { skuId: i.skuId, locationId: i.locationId, ownerId: i.ownerId, state: i.from })
    .filter((r) => r.binId && r.qty > 0)
    .sort((a, b) => (a.binId ?? "").localeCompare(b.binId ?? ""));
  const unbinned = balances(ledger, { skuId: i.skuId, locationId: i.locationId, ownerId: i.ownerId, state: i.from })
    .filter((r) => !r.binId && r.qty > 0)
    .reduce((n, r) => n + r.qty, 0);
  let need = Math.max(0, i.qty - unbinned);
  const moves: NewMovement[] = [];
  for (const r of spots) {
    const take = Math.min(need, r.qty);
    if (take <= 0) continue;
    const common = { at, by, skuId: i.skuId, locationId: i.locationId, ownerId: i.ownerId, state: i.from, kind: "bin-move" as const, refType: "bin-move", refId: `rel-${i.receiptId}` };
    moves.push({ ...common, binId: r.binId, qty: -take } as NewMovement, { ...common, qty: take } as NewMovement);
    need -= take;
  }
  return moves;
}

const problem = (e: unknown) => {
  if (e instanceof ValidationError) return Object.values(e.fieldErrors).flat()[0] ?? "The stock could not be moved.";
  return e instanceof Error ? e.message : "The stock could not be moved.";
};

/** What a whole-line decision releases: pass and reject take everything not decided yet, hold takes only what still waits. */
export function releaseItemsFor(rows: readonly BalanceRow[], skuIds: readonly string[], receiptId: string, to: ReleaseTo): ReleaseItem[] {
  return rows
    .filter((r) => skuIds.includes(r.skuId) && (r.state === "awaiting-inspection" || (r.state === "held" && to !== "held")))
    .map((r) => ({ receiptId, skuId: r.skuId, locationId: r.locationId, ownerId: r.ownerId, from: r.state as "awaiting-inspection" | "held", to, qty: r.qty }));
}

/**
 * Runs QC decisions through `releaseStock`, writes them to the ledger in one batch (all or none), then brings each receipt
 * line's check state in line with the ledger. Both the Buying receipt and the Stock inspection queue use it. Returns a sentence when it failed.
 */
export function useRelease() {
  const qc = useQueryClient();
  const { user } = useSession();
  return async (items: ReleaseItem[]): Promise<string | undefined> => {
    if (items.length === 0) return "There is nothing waiting to release.";
    const at = new Date().toISOString();
    try {
      const ledger = (await ledgerRepo.list(ALL)).items;
      const back = items.map((i) => backToReceiving(i, ledger, at, user.name));
      await ledgerRepo.append([...back.flat(), ...items.flatMap((i) => releaseStock({ ...i, at, by: user }))]);
    } catch (e) {
      return problem(e);
    }
    const stock = (await ledgerRepo.list(ALL)).items;
    const materials = (await materialRepo.list({ pageSize: 10_000 })).items;
    for (const id of new Set(items.map((i) => i.receiptId))) {
      const receipt = await receiptRepo.get(id);
      if (!receipt) continue;
      const rows = receiptStock(stock, id);
      const lines = receipt.lines.map((l) => {
        const next = lineQcFromStock(rows, lineSkuIds(l, materials.find((m) => m.id === l.materialId)));
        return next ? { ...l, qc: next } : l;
      });
      const text = (["ready", "held", "rejected"] as const)
        .map((to) => [to, items.filter((i) => i.receiptId === id && i.to === to).reduce((s, i) => s + i.qty, 0)] as const)
        .filter(([, n]) => n > 0)
        .map(([to, n]) => `${n} to ${to}`)
        .join(" · ");
      await receiptRepo.update(id, { lines, history: [{ at, by: user.name, text: `Inspection · ${text}` }, ...receipt.history] });
    }
    await Promise.all([qc.invalidateQueries({ queryKey: ["receipts"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
    return undefined;
  };
}

/** Changes the owner of stock at an Indian place from ENZI Singapore to ENZI India. Returns a sentence when it failed. */
export function useCustomsChange() {
  const qc = useQueryClient();
  const { user } = useSession();
  return async (i: { skuId: string; locationId: string; country: string; state: BalanceRow["state"]; qty: number; receiptId?: string }): Promise<string | undefined> => {
    try {
      const stock = (await ledgerRepo.list(ALL)).items;
      await ledgerRepo.append(customsOwnerChange({ ...i, stock, at: new Date().toISOString(), by: user }));
    } catch (e) {
      return problem(e);
    }
    await qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    return undefined;
  };
}
