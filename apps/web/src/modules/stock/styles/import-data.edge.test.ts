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
const byCode = async (code: string) => (await styles()).find((s) => s.code === code)!;
const history = async () => (await activityRepo.list(ALL)).items;
const exportCsv = async () => {
  const tree = {
    divisions: (await divisionRepo.list(ALL)).items,
    sections: (await sectionRepo.list(ALL)).items,
    departments: (await departmentRepo.list(ALL)).items,
    fields: (await fieldRepo.list(ALL)).items,
  };
  const columns = styleColumns(tree);
  return toCsv(columns.map((c) => c.heading), styleRows(await styles(), columns, tree));
};

beforeEach(() => resetAll());
afterEach(() => vi.restoreAllMocks());

describe("style import edges", () => {
  it("applies its own all-seed export as 24 no-change lines, saving nothing and writing no history", async () => {
    const all = await styles();
    const csv = await exportCsv();
    const plan = await checkStyleImport(table(csv));
    if ("error" in plan) throw new Error(plan.error);
    expect(plan.lines.map((l) => l.text)).toEqual(Array(24).fill("No change"));
    expect(await applyStyleImport(table(csv), "Asha")).toEqual({ ok: true, created: 0, updated: 0 });
    expect(await styles()).toEqual(all);
    expect(await history()).toEqual([]);
  });

  it("writes one history line per changed or new style and none for an unchanged one", async () => {
    const narrow = table(`Code,MRP\ndrift-crew,3899\nbase-layer,2899\npace-tee,2499`);
    const result = await applyStyleImport(narrow, "Asha");
    expect(result).toEqual({ ok: true, created: 0, updated: 2 });
    const lines = await history();
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.recordId).sort()).toEqual([(await byCode("base-layer")).id, (await byCode("drift-crew")).id].sort());
    expect(lines.every((l) => l.by === "Asha" && l.text === "Edited the style")).toBe(true);
  });

  it("adds a new style with history 'Added <name>' and the department's sizes and HSN", async () => {
    const dept = (await departmentRepo.list(ALL)).items.find((d) => d.id === "dep-unisex-accessories")!;
    const path = `Accessories > Unisex > ${dept.name}`;
    const csv = `Code,Name,Department,Season,Colours,MRP,Cost,Fabric\nnew-cap,New cap,${path},SS27,nav:Navy,999,300,Cotton`;
    expect(await applyStyleImport(table(csv), "Asha")).toEqual({ ok: true, created: 1, updated: 0 });
    const added = await byCode("new-cap");
    expect(added).toMatchObject({ departmentId: dept.id, sizes: dept.sizes, hsn: dept.hsn, status: "active" });
    expect(await history()).toMatchObject([{ recordId: added.id, by: "Asha", text: "Added New cap" }]);
  });

  it("keeps barcodes and stage lists and clears the member price on an MRP update", async () => {
    const before = await byCode("pace-tee");
    const sku = "sku-pace-tee-ember-m";
    await styleRepo.update(before.id, { gtins: { [sku]: "4006381333931" } });
    const result = await applyStyleImport(table(`Code,MRP,Member price\npace-tee,2599,`), "Asha");
    expect(result).toEqual({ ok: true, created: 0, updated: 1 });
    const after = await byCode("pace-tee");
    expect(after.mrp).toBe(2599);
    expect(after.memberPrice).toBeUndefined();
    expect(after.gtins).toEqual({ [sku]: "4006381333931" });
    expect(after.altStages).toEqual(before.altStages);
    expect(after.stages).toEqual(before.stages);
    expect(after.skuAttributes).toEqual(before.skuAttributes);
    expect(after.colours).toEqual(before.colours);
    expect(after.sizes).toEqual(before.sizes);
  });

  it("checks again on apply: another style edited since the check makes a line bad and nothing is saved", async () => {
    const all = await styles();
    // 2000 + 3299 is above the Run kit's 4999 at check time.
    const file = table(`Code,MRP,Member price\npace-tee,2000,`);
    const checked = await checkStyleImport(file);
    expect(checked).toMatchObject({ lines: [{ action: "update" }] });

    const jogger = all.find((s) => s.code === "flex-jogger")!;
    await styleRepo.update(jogger.id, { mrp: 2900, memberPrice: 2500 });
    const result = await applyStyleImport(file, "Asha");
    expect(result).toMatchObject({ ok: false, error: "Nothing was saved: some lines need fixing.", lines: [{ action: "error" }] });
    expect((result as { lines: { text: string }[] }).lines[0]!.text).toContain("BND-RUN-KIT");
    expect((await byCode("pace-tee")).mrp).toBe(2499);
    expect((await byCode("pace-tee")).memberPrice).toBe(2299);
    expect(await history()).toEqual([]);
  });

  it("refuses an MRP cut that leaves the Tee trio above its items", async () => {
    const plan = await checkStyleImport(table(`Code,MRP,Member price\npace-tee,1999,`));
    expect(plan).toMatchObject({ lines: [{ action: "error" }] });
    const text = (plan as { lines: { text: string }[] }).lines[0]!.text;
    expect(text).toContain("BND-TEE-TRIO");
    // 1999 + 3299 still covers the Run kit's 4999, so only the trio is named.
    expect(text).not.toContain("BND-RUN-KIT");
  });

  it("saves no style, new or changed, when the storage is full", async () => {
    const all = await styles();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const full = { ok: false, error: "Nothing was saved: this browser's storage is full." };
    expect(await applyStyleImport(table(`Code,MRP\nbase-layer,2899\ndrift-crew,3899`), "Asha")).toEqual(full);
    const added = `Code,Name,Department,Season,Colours,MRP,Cost,Fabric\nnew-cap,New cap,Accessories > Unisex > Unisex accessories,SS27,nav:Navy,999,300,Cotton`;
    expect(await applyStyleImport(table(added), "Asha")).toEqual(full);
    vi.restoreAllMocks();
    expect(await styles()).toEqual(all);
    expect(await history()).toEqual([]);
  });

  it("keeps the saved styles and reports success when only the history no longer fits", async () => {
    vi.spyOn(activityRepo, "create").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    expect(await applyStyleImport(table(`Code,MRP\nbase-layer,2899`), "Asha")).toEqual({ ok: true, created: 0, updated: 1 });
    expect((await byCode("base-layer")).mrp).toBe(2899);
  });

  it("surfaces a save fault that is not a storage refusal", async () => {
    vi.spyOn(styleRepo, "saveAll").mockRejectedValue(new Error("boom"));
    await expect(applyStyleImport(table(`Code,MRP\nbase-layer,2899`), "Asha")).rejects.toThrow("boom");
  });

  it("refuses an unknown column or an extra cell on apply and saves nothing", async () => {
    const all = await styles();
    expect(await applyStyleImport(table(`Code,Colour\nbase-layer,x`), "Asha")).toEqual({
      ok: false,
      error: "Unknown column 'Colour'. Remove it, or check the field list in Settings.",
    });
    const extra = await applyStyleImport(table(`Code,MRP\nbase-layer,2899,oops`), "Asha");
    expect(extra).toMatchObject({ ok: false, lines: [{ action: "error", text: "Line 2 has more cells than there are headings." }] });
    expect(await styles()).toEqual(all);
  });

  it("refuses a file that removes a size of a seed style", async () => {
    const plan = await checkStyleImport(table(`Code,Sizes\nheadband,S`));
    expect(plan).toMatchObject({ lines: [{ action: "error", text: expect.stringContaining("leaves out size M") }] });
  });
});
