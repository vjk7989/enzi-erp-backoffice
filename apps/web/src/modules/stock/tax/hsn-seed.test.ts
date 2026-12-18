import { HsnCodeSchema } from "@enzi/domain/product/hsn";
import { hsnMovePlan } from "@enzi/domain/product/hsn";
import { legacyRule } from "@enzi/domain/sales/gst";
import { beforeEach, describe, expect, it } from "vitest";
import hierarchy from "@/src/data/seed/stock/hierarchy.json";
import seed from "@/src/data/seed/stock/hsn-codes.json";
import styles from "@/src/data/seed/stock/styles.json";
import materials from "@/src/data/seed/materials.json";
import { hsnRepo, loadHsnCodes } from "./data";

const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
const rows = seed.map((r) => HsnCodeSchema.parse({ ...r, ...stamp }));
const byCode = new Map(rows.map((r) => [r.code, r]));

describe("hsn seed", () => {
  beforeEach(() => localStorage.clear());

  it("has 25 rows that parse with unique codes", () => {
    expect(rows).toHaveLength(25);
    expect(byCode.size).toBe(25);
  });
  it("covers every style, department and material HSN", () => {
    const used = new Set([...styles.map((s) => s.hsn), ...hierarchy.departments.map((d) => d.hsn), ...materials.map((m) => (m as { hsn?: string }).hsn).filter(Boolean)] as string[]);
    for (const code of used) expect(byCode.has(code), code).toBe(true);
    for (const code of ["6105", "6203", "6211"]) expect(byCode.has(code)).toBe(true);
  });
  it("legacyRule equals the seeded rule for style and department codes", () => {
    for (const code of new Set([...styles.map((s) => s.hsn), ...hierarchy.departments.map((d) => d.hsn)])) {
      expect(byCode.get(code)?.rates[0].rule, code).toEqual(legacyRule(code));
    }
  });
  it("loads 25 rows from enzi:v1:hsn-codes", async () => {
    expect(await loadHsnCodes()).toHaveLength(25);
    await hsnRepo.update("hsn-6109", { description: "T-shirts" });
    expect(localStorage.getItem("enzi:v1:hsn-codes")).toContain("T-shirts");
  });
  it("moves styles as in the worked examples", () => {
    const names = (p: unknown) => (p as { styles: Array<{ code: string }> }).styles.map((s) => s.code).sort();
    const men = hsnMovePlan({ from: "6109", to: "6105", departmentId: "dep-men-tops" }, styles, hierarchy.departments);
    expect(names(men)).toEqual(["classic-tee", "pulse-tank", "stride-long-sleeve"]);
    expect((men as { departments: unknown[] }).departments).toHaveLength(1);
    const all = hsnMovePlan({ from: "6109", to: "6105" }, styles, hierarchy.departments);
    expect(names(all)).toHaveLength(7);
    expect((all as { departments: unknown[] }).departments).toHaveLength(4);
    expect(hsnMovePlan({ from: "6109", to: "6109" }, styles, hierarchy.departments)).toEqual({ problem: "Pick a different HSN code to move to." });
    expect(hsnMovePlan({ from: "9999", to: "6109" }, styles, hierarchy.departments)).toEqual({ problem: "Nothing uses HSN 9999 in this choice." });
  });
});
