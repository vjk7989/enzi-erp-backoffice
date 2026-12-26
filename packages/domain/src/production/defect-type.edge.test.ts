// E32.1 edges: every role's right, name clashes (own name, switched-off twin), schema limits (epic E32 R2, AC 1, 2, 4).
import { describe, expect, it } from "vitest";

import { USER_ROLES } from "../masters";
import { DEFECT_GROUPS, DefectTypeSchema, defectTypeProblem } from "./defect-type";

const qc = { role: "qc" as const };
const all = [
  { id: "d1", name: "Uneven hem", active: true },
  { id: "d2", name: "Old stain", active: false },
];
const NO_RIGHT = "Only quality control or the founder can change defect types.";
const row = { id: "d1", name: "Uneven hem", group: "stitching", class: "minor", active: true, createdAt: "2026-12-26T00:00:00.000Z", updatedAt: "2026-12-26T00:00:00.000Z" };

describe("defectTypeProblem edges", () => {
  it("lets exactly quality and the founder save; every other role and nobody get the sentence", () => {
    const allowed = USER_ROLES.filter((role) => defectTypeProblem({ name: "Hole" }, all, { role }) === undefined);
    expect([...allowed].sort()).toEqual(["founder", "qc"]);
    for (const role of USER_ROLES.filter((r) => !allowed.includes(r))) expect(defectTypeProblem({ name: "Hole" }, all, { role }), role).toBe(NO_RIGHT);
    expect(defectTypeProblem({ name: "Hole" }, all, null)).toBe(NO_RIGHT);
    expect(defectTypeProblem({ name: "Hole" }, all, undefined)).toBe(NO_RIGHT);
  });

  it("a record may keep or recase its own name but not take another's", () => {
    expect(defectTypeProblem({ name: " UNEVEN hem " }, all, qc, "d1")).toBeUndefined();
    expect(defectTypeProblem({ name: "uneven hem" }, all, qc, "d2")).toBe("There is already a defect type called Uneven hem.");
  });

  it("a switched-off type still holds its name", () => {
    expect(defectTypeProblem({ name: "\told STAIN\n" }, all, qc)).toBe("There is already a defect type called Old stain.");
  });

  it("finds the clash when the stored name is the untidy one, and allows a name that only contains another", () => {
    expect(defectTypeProblem({ name: "hole" }, [{ id: "x", name: " HOLE " }], qc)).toMatch(/^There is already a defect type called/);
    expect(defectTypeProblem({ name: "Uneven" }, all, qc)).toBeUndefined();
    expect(defectTypeProblem({ name: "Uneven hems" }, all, qc)).toBeUndefined();
  });
});

describe("DefectTypeSchema edges", () => {
  it("knows the eight groups of R2, trims the name and refuses a blank name, an unknown group or class", () => {
    expect([...DEFECT_GROUPS]).toEqual(["fabric", "stitching", "measurement", "appearance", "shade", "trims", "labels", "packing"]);
    expect(DefectTypeSchema.parse({ ...row, name: "  Hole " }).name).toBe("Hole");
    for (const bad of [{ name: "   " }, { group: "zips" }, { group: "" }, { class: "severe" }, { active: undefined }]) {
      expect(DefectTypeSchema.safeParse({ ...row, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });
});
