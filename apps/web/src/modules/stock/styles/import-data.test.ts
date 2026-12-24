import { readCsv, type CsvTable } from "@enzi/domain/csv";
import { styleColumns, styleRows } from "@enzi/domain/product/style-import";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activityRepo } from "@/src/data/activity";
import { resetAll } from "@/src/data/local-store";
import { toCsv } from "../../buying/reports/csv";
import { departmentRepo, divisionRepo, fieldRepo, sectionRepo } from "../product-setup/data";
import { ALL, styleRepo } from "./data";
import { applyStyleImport, checkStyleImport } from "./import-data";

const table = (text: string) => readCsv(text) as CsvTable;
const styles = async () => (await styleRepo.list(ALL)).items;

beforeEach(() => resetAll());
afterEach(() => vi.restoreAllMocks());

describe("style import", () => {
  it("reads the export of every seed style as no change", async () => {
    const tree = {
      divisions: (await divisionRepo.list(ALL)).items,
      sections: (await sectionRepo.list(ALL)).items,
      departments: (await departmentRepo.list(ALL)).items,
      fields: (await fieldRepo.list(ALL)).items,
    };
    const columns = styleColumns(tree);
    const csv = toCsv(columns.map((c) => c.heading), styleRows(await styles(), columns, tree));
    const plan = await checkStyleImport(table(csv));
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.lines.filter((l) => l.action !== "unchanged")).toEqual([]);
    expect(plan.lines).toHaveLength(24);
  });

  it("saves the changes and writes the history", async () => {
    const [before] = await styles();
    const result = await applyStyleImport(table(`Code,MRP\n${before!.code},${before!.mrp + 100}`), "Asha");
    expect(result).toEqual({ ok: true, created: 0, updated: 1 });
    const after = (await styleRepo.get(before!.id))!;
    expect(after).toEqual({ ...before, mrp: before!.mrp + 100, updatedAt: after.updatedAt });
    expect((await activityRepo.list(ALL)).items).toMatchObject([{ recordId: before!.id, by: "Asha", text: "Edited the style" }]);
  });

  it("saves nothing when a line is bad or the storage is full", async () => {
    const all = await styles();
    const good = `${all[0]!.code},${all[0]!.mrp + 100}`;
    const bad = await applyStyleImport(table(`Code,MRP\n${good}\n${all[1]!.code},x`), "Asha");
    expect(bad).toMatchObject({ ok: false, lines: [{ action: "update" }, { action: "error" }] });

    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(await applyStyleImport(table(`Code,MRP\n${good}`), "Asha")).toEqual({
      ok: false,
      error: "Nothing was saved: this browser's storage is full.",
    });
    expect(await styles()).toEqual(all);
  });
});
