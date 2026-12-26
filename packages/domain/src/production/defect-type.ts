import { z } from "zod";

import { can } from "../access";
import { recordFields, type Actor } from "../procurement/requisition";
import { DEFECT_CLASSES } from "./inspection";

export const DEFECT_GROUPS = ["fabric", "stitching", "measurement", "appearance", "shade", "trims", "labels", "packing"] as const;

/** One kind of fault quality control can find. A used type is switched off, never deleted. */
export const DefectTypeSchema = z.object({
  ...recordFields,
  name: z.string().trim().min(1, "Enter a name"),
  group: z.enum(DEFECT_GROUPS, "Pick a group"),
  /** The usual class; an inspection may change it. */
  class: z.enum(DEFECT_CLASSES, "Pick a class"),
  active: z.boolean(),
});
export type DefectType = z.infer<typeof DefectTypeSchema>;

/** One sentence when the type cannot be saved: no right, no name, or the name exists (ignoring case and outer spaces). */
export function defectTypeProblem(
  input: Pick<DefectType, "name">,
  all: readonly Pick<DefectType, "id" | "name">[],
  user: Pick<Actor, "role"> | null | undefined,
  selfId?: string,
): string | undefined {
  if (!can(user, "inspection.record")) return "Only quality control or the founder can change defect types.";
  const key = input.name.trim().toLowerCase();
  if (!key) return "Enter a name.";
  const twin = all.find((t) => t.id !== selfId && t.name.trim().toLowerCase() === key);
  if (twin) return `There is already a defect type called ${twin.name}.`;
}
