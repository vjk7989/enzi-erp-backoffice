"use client";

import { ValidationError } from "@enzi/domain";
import { lineQcFromStock, receiptStock, type DecisionReason, type ReleaseTo } from "@enzi/domain/stock/receipt-stock";
import { rollDecision, rollRows, type RollRow } from "@enzi/domain/stock/roll";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSession } from "@/src/data/session";
import { poHooks } from "../../buying/purchase-orders/data";
import { receiptHooks, receiptRepo } from "../../buying/receipts/data";
import { ledgerRepo, MOVEMENTS_KEY, useMovements } from "../ledger/data";

const ALL = { pageSize: Number.MAX_SAFE_INTEGER };

export const rollHref = (code: string) => `/stock/rolls/view?id=${encodeURIComponent(code)}`;

/** Every roll of every posted receipt, with its state and what is left, plus the ledger it was read from. */
export function useRolls() {
  const receipts = receiptHooks.useList(ALL);
  const pos = poHooks.useList(ALL);
  const moves = useMovements();
  const loading = receipts.isPending || pos.isPending || moves.isPending;
  const rows = useMemo(
    () => (loading ? [] : rollRows({ receipts: receipts.data?.items ?? [], pos: pos.data?.items ?? [], ledger: moves.data ?? [] })),
    [loading, receipts.data, pos.data, moves.data],
  );
  return { rows, ledger: moves.data ?? [], pos: pos.data?.items ?? [], loading };
}

const VERB: Record<ReleaseTo, string> = { ready: "passed", held: "put on hold", rejected: "rejected" };
export const rollsText = (n: number, to: ReleaseTo) => `${n} ${n === 1 ? "roll" : "rolls"} ${VERB[to]}`;

/**
 * Passes, holds or rejects whole rolls (all or none): each ticked roll goes through `rollDecision`, everything is written in one batch,
 * then each touched receipt line's check state is read again from the ledger. Returns a sentence when it was refused.
 */
export function useRollDecision() {
  const qc = useQueryClient();
  const { user } = useSession();
  return async (rolls: readonly Pick<RollRow, "code" | "materialId" | "receiptId" | "locationId">[], to: ReleaseTo, why?: DecisionReason): Promise<string | undefined> => {
    const at = new Date().toISOString();
    try {
      const ledger = (await ledgerRepo.list(ALL)).items;
      await ledgerRepo.append(rolls.flatMap((r) => rollDecision(r, to, user, at, ledger, why)));
    } catch (e) {
      if (e instanceof ValidationError) return Object.values(e.fieldErrors).flat()[0] ?? "The rolls could not be updated.";
      return e instanceof Error ? e.message : "The rolls could not be updated.";
    }
    const stock = (await ledgerRepo.list(ALL)).items;
    for (const id of new Set(rolls.map((r) => r.receiptId))) {
      const receipt = await receiptRepo.get(id);
      if (!receipt) continue;
      const rows = receiptStock(stock, id);
      const lines = receipt.lines.map((l) => {
        const next = l.rolls?.length ? lineQcFromStock(rows, [l.materialId]) : null;
        return next ? { ...l, qc: next } : l;
      });
      const text = `Inspection · ${rollsText(rolls.filter((r) => r.receiptId === id).length, to)}`;
      await receiptRepo.update(id, { lines, history: [{ at, by: user.name, text }, ...receipt.history] });
    }
    await Promise.all([qc.invalidateQueries({ queryKey: ["receipts"] }), qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] })]);
    return undefined;
  };
}
