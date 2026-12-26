import { describe, expect, it } from "vitest";
import type { CsvTable } from "../csv";
import type { Bundle } from "./bundle";
import type { Style } from "./style";
import { planStyleImport, styleColumns, styleRows, type StyleImportData, type StylePlan, type StyleTree } from "./style-import";

const stamp = { createdAt: "", updatedAt: "" };
const tree: StyleTree = {
  divisions: [{ id: "v", name: "Apparel", status: "active", ...stamp }],
  sections: [{ id: "s", name: "Men", status: "active", divisionId: "v", gender: "men", ...stamp }],
  departments: [
    { id: "d", name: "Tees", status: "active", sectionId: "s", category: "tops", hsn: "6109", itc: "inputs", unit: "pcs", sizes: ["S", "M"], requiredKeys: [], ...stamp },
    { id: "o", name: "Old", status: "retired", sectionId: "s", category: "tops", hsn: "6109", itc: "inputs", unit: "pcs", sizes: ["M"], requiredKeys: [], ...stamp },
  ],
  fields: [
    { id: "f", key: "cost-note", label: "Cost", type: "text", level: { kind: "all" }, appliesTo: "style", required: false, group: "g", status: "active", ...stamp },
  ],
};
const pace: Style = {
  id: "p", code: "pace", name: "Pace", category: "tops", gender: "men", season: "SS27", departmentId: "d",
  colours: [{ code: "emb", name: "Ember", swatch: "ember" }, { code: "bon", name: "Bone", swatch: "bone" }],
  sizes: ["S", "M"], mrp: 2499, memberPrice: 2299, cost: 900, hsn: "6109", status: "active",
  gtins: { "sku-pace-emb-s": "4006381333931" },
  skuAttributes: { "sku-pace-emb-s": { weightGrams: 100 } },
  stages: [{ name: "cut", mode: "in-house", minutes: 3 }],
  ...stamp,
};
const old: Style = { ...pace, id: "o1", code: "old", name: "Old one", departmentId: "o", sizes: ["M"], gtins: {}, skuAttributes: {}, stages: undefined, memberPrice: undefined };
const data: StyleImportData = { styles: [pace, old], tree, hsnCodes: [{ code: "6109" }, { code: "6110" }], bundles: [] };

const table = (headings: string[], ...rows: string[][]): CsvTable => ({ headings, rows: rows.map((cells, i) => ({ line: i + 2, cells })) });
const plan = (t: CsvTable, d = data) => planStyleImport(t, d) as StylePlan;
const one = (headings: string[], cells: string[], d = data) => plan(table(headings, cells), d);
const text = (headings: string[], cells: string[], d = data) => one(headings, cells, d).lines[0]!.text;

describe("style file edges", () => {
  // R1
  it("names both lines of a code used twice, trimmed and in any case, and refuses blank or bad codes", () => {
    const lines = plan(table(["Code", "MRP"], ["pace", "2599"], ["old", "2599"], [" PACE ", "2699"])).lines;
    expect(lines[0]!.text).toContain("Code pace is used on lines 2 and 4.");
    expect(lines[2]!.text).toContain("Code pace is used on lines 2 and 4.");
    expect(lines[1]!.action).toBe("update");
    expect(text(["Code", "MRP"], ["", "2599"])).toContain("Enter a code.");
    expect(text(["Code", "MRP"], ["pa ce", "2599"])).toContain("Code: use lower-case letters, digits and single hyphens.");
  });

  // R2
  it("clears a blank member price but refuses a blank required cell on a known style", () => {
    const cleared = one(["Code", "Member price"], ["pace", ""]);
    expect(cleared.lines[0]!.action).toBe("update");
    expect(cleared.update[0]!.patch).toHaveProperty("memberPrice", undefined);
    expect(text(["Code", "Name"], ["pace", " "])).toBe("Name cannot be blank.");
    expect(text(["Code", "Season"], ["pace", ""])).toBe("Season cannot be blank.");
    expect(text(["Code", "HSN"], ["pace", ""])).toBe("HSN cannot be blank.");
    expect(text(["Code", "MRP"], ["pace", ""])).toBe("MRP cannot be blank.");
    expect(text(["Code", "Cost"], ["pace", ""])).toBe("Cost cannot be blank.");
    expect(text(["Code", "Department"], ["pace", ""])).toBe("Pick a department.");
    expect(text(["Code", "Status"], ["pace", ""])).toBe("Status must be active or discontinued.");
  });

  // R3
  it("gives a new style the department's sizes, HSN, category and gender and makes it active", () => {
    const added = plan(
      table(["Code", "Name", "Department", "Season", "Colours", "MRP", "Cost"], ["new-tee", "New tee", " apparel > MEN > tees ", "SS27", "nav:Navy", "999", "400"]),
    );
    expect(added.lines[0]).toMatchObject({ action: "create", text: "New style: New tee" });
    expect(added.create[0]).toMatchObject({
      code: "new-tee", departmentId: "d", sizes: ["S", "M"], hsn: "6109", status: "active", category: "tops", gender: "men",
    });
  });

  it("asks a new style from a Code+MRP file for every required field except sizes and HSN", () => {
    const line = text(["Code", "MRP"], ["fresh", "999"]);
    for (const s of ["Enter a name.", "Pick a department.", "Enter a season.", "Add at least one colour.", "Enter the cost."]) expect(line).toContain(s);
    expect(line).not.toContain("Pick at least one size.");
    expect(line).not.toContain("Enter the HSN code.");
  });

  it("updates a known style from a Code+MRP file with nothing but the MRP", () => {
    const result = one(["Code", "MRP"], ["pace", "2599.5"]);
    expect(result.update).toEqual([{ id: "p", patch: { mrp: 2599.5 } }]);
    expect(result.create).toEqual([]);
  });

  // R4
  it("refuses a file that removes a size and allows one that adds a size", () => {
    expect(text(["Code", "Sizes"], ["pace", "S"])).toBe("The file leaves out size M. A file can add sizes, not remove them.");
    expect(one(["Code", "Sizes"], ["pace", "L S M"]).update[0]!.patch).toEqual({ sizes: ["S", "M", "L"] });
    expect(text(["Code", "Sizes"], ["pace", "S M M"])).toBe("Size M is written twice.");
    expect(text(["Code", "Sizes"], ["pace", "S M XXXL"])).toContain('"XXXL" is not a size.');
  });

  it("reads reordered or lower-case sizes and reordered colours as no change", () => {
    expect(one(["Code", "Sizes"], ["pace", "m s"]).lines[0]!.action).toBe("unchanged");
    expect(one(["Code", "Colours"], ["pace", "bon:Bone:bone; emb:Ember:ember"]).lines[0]!.action).toBe("unchanged");
  });

  it("refuses a removed colour or a colour code written twice, and adds a new colour with a stone swatch", () => {
    expect(text(["Code", "Colours"], ["pace", "emb:Ember:ember"])).toContain("The file leaves out colour Bone.");
    expect(text(["Code", "Colours"], ["pace", "emb:Ember; emb:Ember two; bon:Bone"])).toBe("Colour code emb is written twice.");
    expect(text(["Code", "Colours"], ["pace", "emb:Ember; bon:Bone; nav:Na:vy:x"])).toContain('Colour "nav:Na:vy:x" must be written code:Name:swatch');
    const added = one(["Code", "Colours"], ["pace", "emb:Ember:ember; bon:Bone:bone; nav:Navy"]);
    expect(added.update[0]!.patch.colours).toEqual([...pace.colours, { code: "nav", name: "Navy", swatch: "stone" }]);
  });

  it("refuses a changed Colours cell of a style whose colour has ; or : and leaves its exported cell alone", () => {
    const odd: Style = { ...pace, colours: [{ code: "x", name: "Red;Blue", swatch: "ember" }] };
    const d = { ...data, styles: [odd] };
    expect(text(["Code", "Colours"], ["pace", "x:Red;Blue:ember; y:Yellow"], d)).toContain("Colour Red;Blue has ; or : in it");
    expect(one(["Code", "Colours", "MRP"], ["pace", "x:Red;Blue:ember", "2599"], d).lines[0]!.action).toBe("update");
  });

  // R5
  it("refuses a member price equal to the MRP and takes one below it", () => {
    expect(text(["Code", "Member price"], ["pace", "2499"])).toBe("The member price must stay below the MRP.");
    expect(text(["Code", "MRP"], ["pace", "2299"])).toBe("The member price must stay below the MRP.");
    expect(one(["Code", "Member price"], ["pace", "2498.99"]).update[0]!.patch).toEqual({ memberPrice: 2498.99 });
  });

  it.each(["2,499", "24.999", "0", "-5", "1e3", "₹2499", "abc"])("refuses the money text %s", (money) => {
    expect(text(["Code", "MRP"], ["pace", money])).toContain(`MRP "${money}": write rupees above 0 with at most 2 decimals`);
  });

  it("reads a launch date written three ways, day first, and refuses an impossible one", () => {
    for (const date of ["2026-12-20", "20-12-2026", "20/12/2026"]) {
      expect(one(["Code", "Launch date"], ["pace", date]).update[0]!.patch, date).toEqual({ launchOn: "2026-12-20" });
    }
    for (const date of ["31/02/2026", "2026-02-31", "12/20/2026", "20.12.2026"]) {
      expect(text(["Code", "Launch date"], ["pace", date]), date).toContain("Launch date: use a real date");
    }
  });

  it("refuses an HSN missing from the tax master on a changed or new style", () => {
    expect(text(["Code", "HSN"], ["pace", "9999"])).toBe("HSN 9999 is not in the tax master. Add it in Tax master first.");
    expect(one(["Code", "HSN"], ["pace", "6110"]).update[0]!.patch).toEqual({ hsn: "6110" });
    const added = text(
      ["Code", "Name", "Department", "Season", "Colours", "MRP", "Cost", "HSN"],
      ["fresh", "Fresh", "Apparel > Men > Tees", "SS27", "nav:Navy", "999", "400", "9999"],
    );
    expect(added).toContain("HSN 9999 is not in the tax master.");
  });

  it("does not re-check an unchanged line: retired department or HSN outside the master stays no change", () => {
    const d = { ...data, styles: [{ ...old, hsn: "0000" }] };
    const columns = styleColumns(tree);
    expect(plan(table(columns.map((c) => c.heading), ...styleRows(d.styles, columns, tree)), d).lines[0]!.action).toBe("unchanged");
    expect(one(["Code", "MRP"], ["old", "2599"]).lines[0]!.action).toBe("update");
  });

  it("refuses moving a style into a retired department", () => {
    expect(text(["Code", "Department"], ["pace", "Apparel > Men > Old"])).toBe("Apparel > Men > Old is retired. Pick an active department.");
    expect(text(["Code", "Department"], ["pace", "Apparel > Men"])).toContain('There is no department "Apparel > Men".');
  });

  it("checks pick lists and number fields of a changed line", () => {
    expect(text(["Code", "Fit"], ["pace", "Baggy"])).toContain("Fit: Pick one of the listed values.");
    expect(text(["Code", "Pockets"], ["pace", "two"])).toBe("Pockets: write a plain number.");
    expect(one(["Code", "Pockets"], ["pace", "2"]).update[0]!.patch.attributes).toEqual({ pockets: 2 });
    expect(one(["Code", "Status"], ["pace", "Discontinued"]).update[0]!.patch).toEqual({ status: "discontinued" });
  });

  // R6
  it("names an active bundle an MRP cut leaves above its items, and ignores an inactive one", () => {
    const bundle: Bundle = { id: "b", code: "BND-A", name: "Pair", price: 4000, skuIds: ["sku-pace-emb-s", "sku-pace-bon-s"], status: "active", ...stamp };
    const cut = text(["Code", "MRP", "Member price"], ["pace", "1999", ""], { ...data, bundles: [bundle] });
    expect(cut).toContain("bundle BND-A (Pair)");
    expect(cut).not.toContain("member price");
    expect(one(["Code", "MRP", "Member price"], ["pace", "2000", ""], { ...data, bundles: [bundle] }).lines[0]!.action).toBe("update");
    const resting = { ...data, bundles: [{ ...bundle, status: "discontinued" as const }] };
    expect(one(["Code", "MRP", "Member price"], ["pace", "1999", ""], resting).lines[0]!.action).toBe("update");
  });

  // E38.5 AC4: the bundle check moved to bundle.ts; text, order and rows stay as they were.
  describe("bundle sentences after the move", () => {
    const run: Style = { ...pace, id: "r", code: "run", name: "Run", memberPrice: undefined, gtins: {}, skuAttributes: {} };
    const cap: Style = { ...run, id: "c", code: "cap", name: "Cap" };
    const base: Bundle = { id: "b", code: "BND-A", name: "Pair", price: 4000, skuIds: ["sku-pace-emb-s", "sku-run-emb-s"], status: "active", ...stamp };
    const twins: Bundle = { ...base, id: "t", code: "BND-B", name: "Twins", price: 3500, skuIds: ["sku-pace-emb-s", "sku-pace-bon-s"] };
    const styles = [pace, run, cap];

    it("puts the sentences in bundle order on each cut row, after the row's own problems, and updates only the clean row", () => {
      const file = table(["Code", "MRP"], ["cap", "10"], ["run", "2000"], ["pace", "1500"]);
      const pair = "This MRP leaves bundle BND-A (Pair) priced at ₹4,000.00, above the ₹3,500.00 MRP of its items.";
      const twin = "This MRP leaves bundle BND-B (Twins) priced at ₹3,500.00, above the ₹3,000.00 MRP of its items.";
      const result = plan(file, { ...data, styles, bundles: [base, twins] });
      expect(result.lines.map((l) => [l.line, l.code, l.action])).toEqual([[2, "cap", "update"], [3, "run", "error"], [4, "pace", "error"]]);
      expect(result.lines[1]!.text).toBe(pair);
      expect(result.lines[2]!.text).toBe(`The member price must stay below the MRP. ${pair} ${twin}`);
      expect(result.update).toEqual([{ id: "c", patch: { mrp: 10 } }]);
      const swapped = plan(file, { ...data, styles, bundles: [twins, base] });
      expect(swapped.lines[2]!.text).toBe(`The member price must stay below the MRP. ${twin} ${pair}`);
    });

    it("accepts two cuts that together land exactly on the price, and refuses one paisa less on both rows", () => {
      const cuts = (mrp: string) => plan(table(["Code", "MRP", "Member price"], ["pace", "2000", ""], ["run", mrp, ""]), { ...data, styles, bundles: [base] });
      expect(cuts("2000").lines.map((l) => l.action)).toEqual(["update", "update"]);
      const refused = cuts("1999.99");
      expect(refused.lines.map((l) => l.action)).toEqual(["error", "error"]);
      expect(refused.update).toEqual([]);
    });

    it("does not blame a raise, a new MRP elsewhere or an unchanged row for a bundle already broken", () => {
      const broken = { ...base, price: 9000 };
      const result = plan(table(["Code", "MRP"], ["pace", "2599"], ["run", "2499"], ["cap", "10"]), { ...data, styles, bundles: [broken] });
      expect(result.lines.map((l) => l.action)).toEqual(["update", "unchanged", "update"]);
    });
  });

  // R8
  it("leaves barcodes, per-SKU values and stage lists out of the patch of an MRP update", () => {
    const { patch } = one(["Code", "Name", "MRP"], ["pace", "Pace", "2599"]).update[0]!;
    expect(patch).toEqual({ mrp: 2599 });
    for (const key of ["gtins", "skuAttributes", "stages", "altStages"]) expect(patch).not.toHaveProperty(key);
  });

  it("matches headings trimmed, in any case and order, and tells Cost from Cost (key)", () => {
    expect(one([" mrp ", "CODE"], ["2599", "pace"]).update[0]!.patch).toEqual({ mrp: 2599 });
    expect(one(["Code", "Cost"], ["pace", "950"]).update[0]!.patch).toEqual({ cost: 950 });
    expect(one(["Code", "cost (COST-NOTE)"], ["pace", "dear"]).update[0]!.patch).toEqual({ attributes: { "cost-note": "dear" } });
    expect(planStyleImport(table(["Code", "Colour"], ["pace", "x"]), data)).toEqual({
      error: "Unknown column 'Colour'. Remove it, or check the field list in Settings.",
    });
  });

  it("turns a line with extra cells into a bad line and reads nothing else from it", () => {
    const t: CsvTable = { headings: ["Code", "MRP"], rows: [{ line: 2, cells: ["pace", "2599"], problem: "Line 2 has more cells than there are headings." }] };
    const result = plan(t);
    expect(result.lines).toEqual([{ line: 2, code: "pace", action: "error", text: "Line 2 has more cells than there are headings." }]);
    expect(result.update).toEqual([]);
  });
});
