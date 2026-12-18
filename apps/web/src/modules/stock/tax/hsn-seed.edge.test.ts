import { HSN_CODE, HsnCodeSchema } from "@enzi/domain/product/hsn";
import { describe, expect, it } from "vitest";
import hierarchy from "@/src/data/seed/stock/hierarchy.json";
import seed from "@/src/data/seed/stock/hsn-codes.json";
import styles from "@/src/data/seed/stock/styles.json";
import materials from "@/src/data/seed/materials.json";

const BAND = ["6103", "6104", "6105", "6109", "6110", "6115", "6201", "6203", "6211", "6212", "6217"];
const FLAT_18 = ["3215", "3923", "4202", "4819", "6505", "9606", "9607"];
const FLAT_5 = ["5209", "5309", "5806", "5807", "5808", "6001", "6006"];

describe("hsn seed edges (§3.2)", () => {
  it("every row is {id: hsn-<code>, code, description, one 2017-07-01 rate} with no timestamps", () => {
    for (const r of seed) {
      expect(r.id, r.code).toBe(`hsn-${r.code}`);
      expect(HSN_CODE.test(r.code), r.code).toBe(true);
      expect(r.rates, r.code).toHaveLength(1);
      expect(r.rates[0].from, r.code).toBe("2017-07-01");
      expect("createdAt" in r || "updatedAt" in r, r.code).toBe(false);
    }
  });
  it("has exactly the 25 codes of §3.2 with the D3 rule for each group", () => {
    const rule = new Map(seed.map((r) => [r.code, r.rates[0].rule]));
    expect([...rule.keys()].sort()).toEqual([...BAND, ...FLAT_18, ...FLAT_5].sort());
    for (const c of BAND) expect(rule.get(c), c).toEqual({ kind: "band", low: 5, high: 18, upTo: 2500 });
    for (const c of FLAT_18) expect(rule.get(c), c).toEqual({ kind: "flat", rate: 18 });
    for (const c of FLAT_5) expect(rule.get(c), c).toEqual({ kind: "flat", rate: 5 });
  });
  it("covers every HSN in styles.json, hierarchy.json and materials.json by exact code", () => {
    const codes = new Set(seed.map((r) => r.code));
    const used = [
      ...styles.map((s) => s.hsn),
      ...hierarchy.departments.map((d) => d.hsn),
      ...materials.map((m) => (m as { hsn?: string }).hsn),
    ].filter((h): h is string => typeof h === "string" && h !== "");
    expect(used.length).toBeGreaterThan(0);
    const missing = [...new Set(used)].filter((h) => !codes.has(h));
    expect(missing).toEqual([]);
  });
  it("every row parses once stamped", () => {
    const stamp = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
    for (const r of seed) expect(HsnCodeSchema.safeParse({ ...r, ...stamp }).success, r.code).toBe(true);
  });
});
