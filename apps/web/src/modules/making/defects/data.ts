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

/** Adds a type, or changes only the given fields of the one with `id`. The rules are checked on the stored row with the change applied. */
export async function saveDefectType(change: Input, user: Pick<Actor, "role">): Promise<Result<DefectType>>;
export async function saveDefectType(change: Partial<Input>, user: Pick<Actor, "role">, id: string): Promise<Result<DefectType>>;
export async function saveDefectType(change: Partial<Input>, user: Pick<Actor, "role">, id?: string): Promise<Result<DefectType>> {
  const all = (await defectTypeRepo.list(ALL)).items;
  const stored = all.find((t) => t.id === id);
  if (id && !stored) return { ok: false, error: "That defect type no longer exists." };
  // Without an id the overloads guarantee a whole Input.
  const next = { ...stored, ...change } as Input;
  const error = defectTypeProblem(next, all, user, id);
  if (error) return { ok: false, error };
  try {
    return { ok: true, patch: id ? await defectTypeRepo.update(id, change) : await defectTypeRepo.create(next) };
  } catch (e) {
    // full browser storage: say so instead of failing silently
    return { ok: false, error: (e as { message?: string }).message || "The defect type could not be saved." };
  }
}
