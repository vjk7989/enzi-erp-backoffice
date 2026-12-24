import type { CsvTable, PlanLine } from "@enzi/domain/csv";
import { planStyleImport, type StylePlan } from "@enzi/domain/product/style-import";
import { logActivity } from "@/src/data/activity";
import { serial } from "../../making/tech-packs/data";
import { bundleRepo } from "../bundles/data";
import { departmentRepo, divisionRepo, fieldRepo, sectionRepo } from "../product-setup/data";
import { loadHsnCodes } from "../tax/data";
import { ALL, styleRepo } from "./data";

/** The dry run against what is saved now. Nothing is written. */
export async function checkStyleImport(table: CsvTable): Promise<StylePlan | { error: string }> {
  const [styles, divisions, sections, departments, fields, hsnCodes, bundles] = await Promise.all([
    styleRepo.list(ALL),
    divisionRepo.list(ALL),
    sectionRepo.list(ALL),
    departmentRepo.list(ALL),
    fieldRepo.list(ALL),
    loadHsnCodes(),
    bundleRepo.list(ALL),
  ]);
  return planStyleImport(table, {
    styles: styles.items,
    tree: { divisions: divisions.items, sections: sections.items, departments: departments.items, fields: fields.items },
    hsnCodes,
    bundles: bundles.items,
  });
}

export type StyleImportResult =
  | { ok: true; created: number; updated: number }
  /** `lines` is the fresh check when a line is now bad. */
  | { ok: false; error: string; lines?: PlanLine[] };

/** Checks the file again, then saves all of it or none of it. `by` is the user's name for the history. */
export function applyStyleImport(table: CsvTable, by: string): Promise<StyleImportResult> {
  return serial(async (): Promise<StyleImportResult> => {
    const plan = await checkStyleImport(table);
    if ("error" in plan) return { ok: false, error: plan.error };
    if (plan.lines.some((l) => l.action === "error")) {
      return { ok: false, error: "Nothing was saved: some lines need fixing.", lines: plan.lines };
    }
    let saved;
    try {
      saved = await styleRepo.saveAll({ create: plan.create, update: plan.update });
    } catch (err) {
      // Storage refuses a write with a DOMException; anything else is a fault to surface.
      if (!(err instanceof DOMException)) throw err;
      return { ok: false, error: "Nothing was saved: this browser's storage is full." };
    }
    try {
      for (const s of saved.created) await logActivity({ recordType: "style", recordId: s.id, by, text: `Added ${s.name}` });
      for (const s of saved.updated) await logActivity({ recordType: "style", recordId: s.id, by, text: "Edited the style" });
    } catch (err) {
      // The styles are saved; a history that no longer fits must not report them as lost.
      if (!(err instanceof DOMException)) throw err;
    }
    return { ok: true, created: saved.created.length, updated: saved.updated.length };
  });
}
