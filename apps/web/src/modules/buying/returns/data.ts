import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import seed from "@/src/data/seed/buying/returns.json";
import { ReturnNoteSchema, type ReturnNote } from "@enzi/domain/procurement/return-note";

export const returnRepo = createLocalRepository<ReturnNote>({
  name: "returns",
  schema: ReturnNoteSchema,
  seed: seed as never,
  version: 1,
});
export const returnHooks = createEntityHooks("returns", returnRepo);

export const ALL_ROWS = { pageSize: 500 };
