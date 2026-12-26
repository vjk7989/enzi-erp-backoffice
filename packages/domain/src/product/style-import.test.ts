import { describe, expect, it } from "vitest";
import type { CsvTable } from "../csv";
import { planStyleImport, styleColumns, styleRows, type StyleImportData, type StylePlan, type StyleTree } from "./style-import";
import type { Style } from "./style";

const stamp = { createdAt: "", updatedAt: "" };
const tree: StyleTree = {
  divisions: [{ id: "v", name: "Apparel", status: "active", ...stamp }],
  sections: [{ id: "s", name: "Men", status: "active", divisionId: "v", gender: "men", ...stamp }],
  departments: [
    { id: "d", name: "Tees", status: "active", sectionId: "s", category: "tops", hsn: "6109", itc: "inputs", unit: "pcs", sizes: ["S", "M"], requiredKeys: [], ...stamp },
  ],
  fields: [
    { id: "f", key: "cost-note", label: "Cost", type: "text", level: { kind: "all" }, appliesTo: "style", required: false, group: "g", status: "active", ...stamp },
  ],
};
const pace: Style = {
  id: "p", code: "pace", name: "Pace", category: "tops", gender: "men", season: "SS27", departmentId: "d",
  colours: [{ code: "emb", name: "Ember", swatch: "ember" }, { code: "bon", name: "Bone", swatch: "bone" }],
  sizes: ["S", "M"], mrp: 2499, cost: 900, hsn: "6109", status: "active",
  gtins: {}, skuAttributes: { "sku-pace-emb-s": { weightGrams: 100 } }, ...stamp,
};
const data: StyleImportData = { styles: [pace], tree, hsnCodes: [{ code: "6109" }], bundles: [] };

const table = (headings: string[], ...rows: string[][]): CsvTable => ({ headings, rows: rows.map((cells, i) => ({ line: i + 2, cells })) });
const plan = (t: CsvTable, d = data) => planStyleImport(t, d) as StylePlan;

describe("style file", () => {
  it("names a taken label by its key and reads its own export as no change", () => {
    const columns = styleColumns(tree);
    expect(columns.at(-1)!.heading).toBe("Cost (cost-note)");
    const result = plan(table(columns.map((c) => c.heading), ...styleRows(data.styles, columns, tree)));
    expect(result.lines.map((l) => l.action)).toEqual(["unchanged"]);
    expect(result.update).toEqual([]);
  });

  it("sends only what changed and creates with department defaults", () => {
    const result = plan(table(["code", " mrp "], ["pace", "2599"]));
    expect(result.lines[0]!.text).toBe("MRP 2499 → 2599");
    expect(result.update).toEqual([{ id: "p", patch: { mrp: 2599 } }]);
    const added = plan(
      table(["Code", "Name", "Department", "Season", "Colours", "MRP", "Cost", "Launch date"], ["new", "New", "apparel>men>tees", "SS27", "nav:Navy", "999", "400", "05/06/2026"]),
    );
    expect(added.create[0]).toMatchObject({
      sizes: ["S", "M"], hsn: "6109", status: "active", gender: "men", launchOn: "2026-06-05",
      colours: [{ code: "nav", name: "Navy", swatch: "stone" }],
    });
  });

  it("lists every problem of a line", () => {
    const [line] = plan(table(["Code", "Colours", "MRP"], ["pace", "emb:Ember", "2,499"])).lines;
    expect(line!.action).toBe("error");
    expect(line!.text).toContain("The file leaves out colour Bone. A file can add colours, not remove them.");
    expect(line!.text).toContain('MRP "2,499"');
  });

  it("refuses an unknown or missing column, and names both lines of a repeated code", () => {
    expect(planStyleImport(table(["Code", "Fit2"], ["pace", ""]), data)).toEqual({
      error: "Unknown column 'Fit2'. Remove it, or check the field list in Settings.",
    });
    expect(planStyleImport(table(["Name"], ["x"]), data)).toMatchObject({ error: expect.stringContaining("Code") });
    const lines = plan(table(["Code"], ["pace"], ["PACE"])).lines;
    expect(lines.map((l) => l.text)).toEqual(Array(2).fill("Code pace is used on lines 2 and 3."));
  });

  it("refuses a changed value in a field the department does not have", () => {
    const elsewhere = { ...tree.fields[0]!, id: "g", key: "drop", label: "Drop", level: { kind: "department" as const, id: "other" } };
    const d = { ...data, tree: { ...tree, fields: [elsewhere] } };
    expect(plan(table(["Code", "Drop"], ["pace", "x"]), d).lines[0]!.text).toBe("Drop does not apply to Tees.");
    expect(plan(table(["Code", "Drop"], ["pace", ""]), d).lines[0]!.action).toBe("unchanged");
    const kept = { ...d, styles: [{ ...pace, attributes: { drop: "x" } }] };
    expect(plan(table(["Code", "Drop", "MRP"], ["pace", "x", "2599"]), kept).lines[0]!.action).toBe("update");
  });

  it("refuses an MRP cut below an active bundle", () => {
    const bundle = { id: "b", code: "BND-A", name: "Pair", price: 4000, skuIds: ["sku-pace-emb-s", "sku-pace-bon-s"], status: "active" as const, ...stamp };
    const [line] = plan(table(["Code", "MRP"], ["pace", "1500"]), { ...data, bundles: [bundle] }).lines;
    expect(line!.text).toContain("BND-A");
  });

  it("applies every cut in the file at once and puts the sentence on each cut row", () => {
    const run = { ...pace, id: "r", code: "run", colours: [{ code: "sky", name: "Sky", swatch: "navy" }] };
    const bundle = { id: "b", code: "BND-A", name: "Pair", price: 4000, skuIds: ["sku-pace-emb-s", "sku-run-sky-s"], status: "active" as const, ...stamp };
    const { lines } = plan(table(["Code", "MRP"], ["pace", "1500"], ["run", "2000"]), { ...data, styles: [pace, run], bundles: [bundle] });
    const sentence = "This MRP leaves bundle BND-A (Pair) priced at ₹4,000.00, above the ₹3,500.00 MRP of its items.";
    expect(lines.map((l) => l.text)).toEqual([sentence, sentence]);
  });
});
