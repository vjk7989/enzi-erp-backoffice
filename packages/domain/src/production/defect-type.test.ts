import { describe, expect, it } from "vitest";
import { defectTypeProblem } from "./defect-type";

const all = [{ id: "d1", name: "Uneven hem" }];
const qc = { role: "qc" as const };

describe("defectTypeProblem", () => {
  it("lets quality and the founder save a new name, and a record keep its own", () => {
    expect(defectTypeProblem({ name: "Loose thread" }, all, qc)).toBeUndefined();
    expect(defectTypeProblem({ name: "Uneven hem" }, all, { role: "founder" }, "d1")).toBeUndefined();
  });

  it("refuses a repeat ignoring case and outer spaces, an empty name and other roles", () => {
    expect(defectTypeProblem({ name: "  uneven HEM " }, all, qc)).toBe("There is already a defect type called Uneven hem.");
    expect(defectTypeProblem({ name: "  " }, all, qc)).toBe("Enter a name.");
    expect(defectTypeProblem({ name: "Hole" }, all, { role: "sourcing" })).toBe("Only quality control or the founder can change defect types.");
  });
});
