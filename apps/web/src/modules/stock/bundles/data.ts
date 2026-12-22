"use client";

import { BundleSchema, bundleProblems, type Bundle, type BundleDraft } from "@enzi/domain/product/bundle";
import { useQueryClient } from "@tanstack/react-query";
import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import { ALL, styleRepo } from "../styles/data";

export const bundleRepo = createLocalRepository<Bundle>({
  name: "bundles",
  schema: BundleSchema,
  seed: [
    {
      id: "bnd-run-kit",
      code: "BND-RUN-KIT",
      name: "Run kit",
      price: 4999,
      skuIds: ["sku-pace-tee-ember-m", "sku-flex-jogger-sage-m"],
      status: "active",
    },
    {
      id: "bnd-tee-trio",
      code: "BND-TEE-TRIO",
      name: "Tee trio",
      price: 5999,
      skuIds: ["sku-pace-tee-ember-m", "sku-pace-tee-bone-m", "sku-pace-tee-charcoal-m"],
      status: "active",
    },
  ],
  version: 1,
  idPrefix: "bnd",
});

export const bundleHooks = createEntityHooks("bundles", bundleRepo);

export const bundleHref = (id: string) => `/stock/bundles/view?id=${encodeURIComponent(id)}`;

/** Saves a new bundle, or the one `draft.id` names. Problems mean nothing was written. */
export function useSaveBundle() {
  const qc = useQueryClient();
  return async (draft: BundleDraft): Promise<{ ok: true; bundle: Bundle } | { ok: false; problems: string[] }> => {
    const problems = bundleProblems(draft, {
      styles: (await styleRepo.list(ALL)).items,
      bundles: (await bundleRepo.list(ALL)).items,
    });
    if (problems.length > 0) return { ok: false, problems };
    const { id, ...rest } = draft;
    const row = { ...rest, code: draft.code.trim().toUpperCase(), name: draft.name.trim(), skuIds: draft.skuIds.map((s) => s.trim()) };
    const bundle = id ? await bundleRepo.update(id, row) : await bundleRepo.create(row);
    await qc.invalidateQueries({ queryKey: ["bundles"] });
    return { ok: true, bundle };
  };
}
