"use client";

import { ValidationError } from "@enzi/domain";
import { skusOf } from "@enzi/domain/product/style";
import { ConversionSchema, conversionMovements, conversionProblems, nextConversionNumber, type Conversion } from "@enzi/domain/stock/conversion";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { MOVEMENTS_KEY, ledgerRepo } from "../ledger/data";
import { locationRepo } from "../locations/data";
import { skuLabel, styleRepo } from "../styles/data";

export const ALL = { pageSize: 10_000 } as const;
const ALL_MOVEMENTS = { pageSize: Number.MAX_SAFE_INTEGER };

export const conversionRepo = createLocalRepository<Conversion>({
  name: "conversions",
  schema: ConversionSchema,
  seed: [],
  version: 1,
  idPrefix: "cnv",
});
export const conversionHooks = createEntityHooks("conversions", conversionRepo);

export type ConversionDraft = Pick<Conversion, "locationId" | "from" | "outputs" | "extraCost" | "note" | "by">;

let posting: Promise<unknown> = Promise.resolve(); // one post at a time, so numbers stay in order and a failed one leaves no gap

/**
 * Posts the record and its movements together. If the ledger refuses, the record is removed again.
 * Throws ValidationError with sentences for the screen.
 */
export function postConversion(draft: ConversionDraft): Promise<Conversion> {
  const run = async (): Promise<Conversion> => {
    const styles = (await styleRepo.list(ALL)).items;
    const skus = new Map(styles.flatMap(skusOf).map((k) => [k.id, skuLabel(k.id, styles)]));
    const places = (await locationRepo.list(ALL)).items;
    const ledger = (await ledgerRepo.list(ALL_MOVEMENTS)).items;
    const problems = conversionProblems(draft, { places, skus, ledger });
    if (problems.length > 0) throw new ValidationError({ _: problems });
    const existing = (await conversionRepo.list(ALL)).items;
    const saved = await conversionRepo.create({ ...draft, note: draft.note.trim(), at: new Date().toISOString(), number: nextConversionNumber(existing.map((c) => c.number)) });
    try {
      await ledgerRepo.append(conversionMovements(saved, ledger));
    } catch (e) {
      await conversionRepo.remove(saved.id);
      throw e;
    }
    return saved;
  };
  const result = posting.then(run);
  posting = result.catch(() => undefined);
  return result;
}

export function usePostConversion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: postConversion,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["conversions"] });
      qc.invalidateQueries({ queryKey: [MOVEMENTS_KEY] });
    },
  });
}

export const conversionHref = (id: string) => `/stock/conversions/view?id=${encodeURIComponent(id)}`;

const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Rupees with paise. */
export const rupees = (n: number) => inr2.format(n);
