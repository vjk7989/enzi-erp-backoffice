import { z } from "zod";
import { UOMS } from "../masters";
import { ITC_ELIGIBILITY } from "./hsn";
import { STYLE_CATEGORIES, STYLE_GENDERS, STYLE_SIZES, type Style, type StyleSize } from "./style";

export { ITC_ELIGIBILITY, ITC_LABELS, type ItcEligibility } from "./hsn";
export const LEVEL_STATUSES = ["active", "retired"] as const;

const record = {
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
};
const name = z.string().trim().min(1, "Enter a name").max(60, "Use 60 characters or fewer");
const status = z.enum(LEVEL_STATUSES);

export const DivisionSchema = z.object({ ...record, name, status });
export type Division = z.infer<typeof DivisionSchema>;

export const SectionSchema = z.object({
  ...record,
  name,
  status,
  divisionId: z.string().min(1),
  gender: z.enum(STYLE_GENDERS),
});
export type Section = z.infer<typeof SectionSchema>;

export const DepartmentSchema = z.object({
  ...record,
  name,
  status,
  sectionId: z.string().min(1),
  category: z.enum(STYLE_CATEGORIES),
  hsn: z.string().min(1),
  itc: z.enum(ITC_ELIGIBILITY),
  unit: z.enum(UOMS),
  sizes: z
    .array(z.enum(STYLE_SIZES))
    .min(1, "Pick at least one size")
    .refine((s) => new Set(s).size === s.length, "Sizes must be different"),
  requiredKeys: z.array(z.string()).default([]),
});
export type Department = z.infer<typeof DepartmentSchema>;

export type HierarchyTree = { divisions: Division[]; sections: Section[]; departments: Department[] };
export type LevelKind = "division" | "section" | "department";
export type Level = { kind: LevelKind; id: string };
export type LevelPath = { division: Division; section: Section; department: Department };
type StyleRef = Pick<Style, "departmentId" | "status">;

/** Division, section and department of a department id; null when the id or a parent link is unknown. */
export function levelPath(departmentId: string, tree: HierarchyTree): LevelPath | null {
  const department = tree.departments.find((d) => d.id === departmentId);
  const section = department && tree.sections.find((s) => s.id === department.sectionId);
  const division = section && tree.divisions.find((d) => d.id === section.divisionId);
  return department && section && division ? { division, section, department } : null;
}

/** The statuses from the level up to its division, or null when a link is broken. */
function chain(level: Level, tree: HierarchyTree): { status: string }[] | null {
  if (level.kind === "division") {
    const d = tree.divisions.find((x) => x.id === level.id);
    return d ? [d] : null;
  }
  if (level.kind === "section") {
    const s = tree.sections.find((x) => x.id === level.id);
    const d = s && tree.divisions.find((x) => x.id === s.divisionId);
    return s && d ? [s, d] : null;
  }
  const p = levelPath(level.id, tree);
  return p ? [p.department, p.section, p.division] : null;
}

/** False when the level or any ancestor is retired (or the level is unknown). */
export function isPickable(level: Level, tree: HierarchyTree): boolean {
  const c = chain(level, tree);
  return c !== null && c.every((x) => x.status === "active");
}

/** Whether a sibling under the same parent already has this name (trimmed, case-insensitive). */
export function siblingNameTaken(
  kind: LevelKind,
  nameToCheck: string,
  parentId: string | undefined,
  tree: HierarchyTree,
  exceptId?: string,
): boolean {
  const wanted = nameToCheck.trim().toLowerCase();
  const siblings: { id: string; name: string }[] =
    kind === "division"
      ? tree.divisions
      : kind === "section"
        ? tree.sections.filter((s) => s.divisionId === parentId)
        : tree.departments.filter((d) => d.sectionId === parentId);
  return siblings.some((s) => s.id !== exceptId && s.name.trim().toLowerCase() === wanted);
}

/** Active styles whose department is the level or sits below it. */
export function activeStylesUnder(level: Level, tree: HierarchyTree, styles: StyleRef[]): number {
  const ids = new Set<string>();
  if (level.kind === "department") ids.add(level.id);
  else {
    const sections =
      level.kind === "division" ? tree.sections.filter((s) => s.divisionId === level.id) : tree.sections.filter((s) => s.id === level.id);
    const sectionIds = new Set(sections.map((s) => s.id));
    for (const d of tree.departments) if (sectionIds.has(d.sectionId)) ids.add(d.id);
  }
  return styles.filter((s) => s.status === "active" && s.departmentId !== undefined && ids.has(s.departmentId)).length;
}

/** Why the level cannot be retired, or null when it can. */
export function retireBlocker(level: Level, tree: HierarchyTree, styles: StyleRef[]): string | null {
  const n = activeStylesUnder(level, tree, styles);
  if (n === 0) return null;
  return `Move or discontinue its ${n} active ${n === 1 ? "style" : "styles"} first.`;
}

/** What a new style takes from its department; sizes in the order XS to XXL. */
export function departmentDefaults(department: Department, section: Section) {
  return {
    hsn: department.hsn,
    sizes: STYLE_SIZES.filter((s) => department.sizes.includes(s)) as StyleSize[],
    category: department.category,
    gender: section.gender,
    unit: department.unit,
    itc: department.itc,
  };
}
