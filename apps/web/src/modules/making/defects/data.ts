import { DefectTypeSchema, defectTypeProblem, type DefectType } from "@enzi/domain/production/defect-type";
import type { Actor, Result } from "@enzi/domain/procurement/requisition";

import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/making/defect-types.json";

export const defectTypeRepo = createLocalRepository({
  name: "defect-types",
  schema: DefectTypeSchema,
  seed: seed as unknown as Omit<DefectType, "createdAt" | "updatedAt">[],
  version: 1,
  idPrefix: "def",
});

export const defectTypeHooks = createEntityHooks("defect-types", defectTypeRepo);

export const ALL = { pageSize: 10_000 } as const;

type Input = Pick<DefectType, "name" | "group" | "class" | "active">;

/** Adds a type, or changes the one with `id` (switching off and on included), judged against the stored list. */
export async function saveDefectType(input: Input, user: Pick<Actor, "role">, id?: string): Promise<Result<DefectType>> {
  const error = defectTypeProblem(input, (await defectTypeRepo.list(ALL)).items, user, id);
  if (error) return { ok: false, error };
  try {
    return { ok: true, patch: id ? await defectTypeRepo.update(id, input) : await defectTypeRepo.create(input) };
  } catch (e) {
    // full browser storage: say so instead of failing silently
    return { ok: false, error: (e as { message?: string }).message || "The defect type could not be saved." };
  }
}
