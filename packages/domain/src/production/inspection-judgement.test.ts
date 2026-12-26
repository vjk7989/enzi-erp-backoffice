import { describe, expect, it } from "vitest";

import { defectCounts, missingForRecord, suggestResult, type Defect } from "./inspection";
import type { Pom } from "./tech-pack";

const att = { id: "a", name: "p.jpg", sizeBytes: 1, type: "image/jpeg", addedBy: "u", addedAt: "t" };
const poms: Pom[] = [
  { code: "CH", name: "Chest", tolerance: 1, values: { M: 50, L: 52 } },
  { code: "LN", name: "Length", tolerance: 1, values: { M: 70 } },
];
const lot150 = { lotSize: 150 }; // accept 2, reject 3
const d = (cls: Defect["class"], qty = 1, photo?: typeof att): Defect => ({ typeId: "def-x", class: cls, description: "x", qty, photo });
const m = (pomCode: string, measured: number, size = "M") => ({ pomCode, size, measured });

describe("defectCounts", () => {
  it("sums quantities per class", () => {
    expect(defectCounts([d("minor", 2), d("minor"), d("major", 4), d("critical")], [], poms)).toEqual({ critical: 1, major: 4, minor: 3 });
  });
  it("adds one major per out-of-tolerance measurement", () => {
    expect(defectCounts([d("major")], [m("CH", 50.5), m("CH", 52, "M"), m("LN", 72)], poms)).toEqual({ critical: 0, major: 3, minor: 0 });
  });
  it("ignores measurements of unknown POMs", () => {
    expect(defectCounts([], [m("ZZ", 1)], poms).major).toBe(0);
  });
  it("is all zero with nothing entered", () => {
    expect(defectCounts([], [], [])).toEqual({ critical: 0, major: 0, minor: 0 });
  });
});

describe("suggestResult", () => {
  it("passes at the accept limit and fails above it", () => {
    expect(suggestResult(lot150, { defects: [d("major", 2)], measurements: [] }, poms)).toBe("passed");
    expect(suggestResult(lot150, { defects: [d("major", 3)], measurements: [] }, poms)).toBe("failed");
    expect(suggestResult(lot150, { defects: [d("minor", 3)], measurements: [] }, poms)).toBe("failed");
  });
  it("fails on any critical defect", () => {
    expect(suggestResult(lot150, { defects: [d("critical")], measurements: [] }, poms)).toBe("failed");
  });
  it("counts out-of-tolerance measurements as major", () => {
    const out = [m("CH", 55), m("LN", 75)];
    expect(suggestResult(lot150, { defects: [d("major")], measurements: out }, poms)).toBe("failed");
    expect(suggestResult(lot150, { defects: [], measurements: out }, poms)).toBe("passed");
  });
  it("suggests failed when the lot has no plan", () => {
    expect(suggestResult({ lotSize: 0 }, { defects: [], measurements: [] }, poms)).toBe("failed");
  });
});

describe("missingForRecord", () => {
  it("names each defect that has no type", () => {
    const ready = { defects: [d("minor"), { ...d("minor"), typeId: undefined }], measurements: [], evidence: [att] };
    expect(missingForRecord(lot150, ready, [])).toEqual(["Pick the type of defect 2."]);
  });
  const ready = { defects: [], measurements: [m("CH", 50), m("LN", 70)], evidence: [att] };
  it("is empty when ready", () => {
    expect(missingForRecord(lot150, ready, poms)).toEqual([]);
  });
  it("asks for evidence", () => {
    expect(missingForRecord(lot150, { ...ready, evidence: [] }, poms)).toEqual(["Attach at least one photo or document as evidence."]);
  });
  it("asks for photos on major and critical defects only", () => {
    expect(missingForRecord(lot150, { ...ready, defects: [d("minor"), d("major")] }, poms)).toEqual(["A major or critical defect needs a photo."]);
    expect(missingForRecord(lot150, { ...ready, defects: [d("major"), d("critical")], outcome: "rework" as const }, poms)).toEqual(["2 major or critical defects need a photo."]);
    expect(missingForRecord(lot150, { ...ready, defects: [d("major", 1, att)] }, poms)).toEqual([]);
  });
  it("names each POM not measured, and asks nothing without POMs", () => {
    expect(missingForRecord(lot150, { ...ready, measurements: [m("CH", 50)] }, poms)).toEqual(["Measure Length (LN)."]);
    expect(missingForRecord(lot150, { ...ready, measurements: [] }, [])).toEqual([]);
  });
  it("asks for an outcome only when the suggestion is failed", () => {
    const failed = { ...ready, defects: [d("critical", 1, att)] };
    expect(missingForRecord(lot150, failed, poms)).toEqual(["Pick an outcome for the failed inspection: rework or send back."]);
    expect(missingForRecord(lot150, { ...failed, outcome: "rework" }, poms)).toEqual([]);
  });
  it("refuses an outcome on a passing result", () => {
    expect(missingForRecord(lot150, { ...ready, outcome: "rework" }, poms)).toEqual(["A passed inspection takes no outcome; clear it."]);
  });
  it("names a measurement of a POM that is not on the tech pack", () => {
    expect(missingForRecord(lot150, { ...ready, measurements: [...ready.measurements, m("ZZ", 1), m("ZZ", 2, "L")] }, poms)).toEqual(["Measurement ZZ is not on the tech pack."]);
  });
});
