import { z } from "zod";
import { createEntityHooks } from "./entity-hooks";
import { createLocalRepository } from "./local-store";

const SavedListSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  userId: z.string().min(1),
  /** Which list screen it belongs to, e.g. "styles". */
  screen: z.string().min(1),
  name: z.string().trim().min(1, "Enter a name").max(40, "Use 40 characters or fewer"),
  /** Filter values only (ADR-221). */
  filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
});
export type SavedList = z.infer<typeof SavedListSchema>;
export type SavedFilters = SavedList["filters"];

export const savedListRepo = createLocalRepository<SavedList>({ name: "saved-lists", schema: SavedListSchema, seed: [], version: 1, idPrefix: "list" });
export const savedListHooks = createEntityHooks("saved-lists", savedListRepo);
