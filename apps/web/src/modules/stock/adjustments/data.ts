"use client";

import { ValidationError } from "@enzi/domain";
import {
  AdjustmentSchema,
  adjustmentMovements,
  adjustmentProblems,
  catalogueProblems,
  nextAdjustmentNumber,
  type Adjustment,
  type AdjustmentLine,
  type AdjustmentReason,
} from "@enzi/domain/stock/adjustment";
import { skusOf } from "@enzi/domain/product/style";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/stock/adjustments.json";
import { MOVEMENTS_KEY, ledgerRepo } from "../ledger/data";
import { locationRepo } from "../locations/data";
import { styleRepo } from "../styles/data";

export const ALL = { pageSize: 10_000 } as const;

export const adjustmentRepo = createLocalRepository<Adjustment>({
  name: "stock-adjustments",
  schema: AdjustmentSchema,
  seed: seed as never,
  version: 1,
  idPrefix: "adj",
});
export const adjustmentHooks = createEntityHooks("stock-adjustments", adjustmentRepo);

export interface AdjustmentDraft {
  reason: AdjustmentReason;
  note: string;
  lines: AdjustmentLine[];
  by: string;
}

let posting: Promise<unknown> = Promise.resolve(); // one post at a time, so numbers stay in order and a failed one leaves no gap

/**
 * Posts the movements and the record together. The ledger append checks the schema and the negative guard in its own
 * queue; if it refuses, the record is removed again, so a refused or losing batch leaves nothing behind.
 * Throws ValidationError with sentences for the screen.
 */
export function postAdjustment(draft: AdjustmentDraft): Promise<Adjustment> {
  const run = async (): Promise<Adjustment> => {
    const problems = adjustmentProblems(draft);
    if (problems.length > 0) throw new ValidationError({ _: problems });
    const skuIds = new Set((await styleRepo.list(ALL)).items.flatMap(skusOf).map((k) => k.id));
    const places = (await locationRepo.list(ALL)).items;
    const unknown = catalogueProblems(draft.lines, { places, skuIds });
    if (unknown.length > 0) throw new ValidationError({ _: unknown });
    const existing = (await adjustmentRepo.list(ALL)).items;
    const saved = await adjustmentRepo.create({ ...draft, note: draft.note.trim(), at: new Date().toISOString(), number: nextAdjustmentNumber(existing.map((a) => a.number)) });
    try {
      await ledgerRepo.append(adjustmentMovements(saved));
    } catch (e) {
      await adjustmentRepo.remove(saved.id);
      throw e;
    }
    return saved;
  };
  const result = posting.then(run);
  posting = result.catch(() => undefined);
  return result;
}

export function usePostAdjustment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: postAdjustment,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["stock-adjustments"] });
      qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    },
  });
}

export const adjustmentHref = (id: string) => `/stock/adjustments/view?id=${encodeURIComponent(id)}`;
