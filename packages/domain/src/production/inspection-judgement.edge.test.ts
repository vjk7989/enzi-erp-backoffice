import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import {
  aqlPlan,
  defectCounts,
  missingForRecord,
  recordResult,
  suggestResult,
  type Defect,
  type Inspection,
  type InspectionResultInput,
  type Measurement,
} from "./inspection";
import type { Pom } from "./tech-pack";

const ctx = { user: { id: "u-qc", name: "qc", role: "qc" } as Actor, at: "2026-12-10T10:00:00.000Z" };
const att = { id: "a", name: "p.jpg", sizeBytes: 1, type: "image/jpeg", addedBy: "u", addedAt: "t" };
const poms: Pom[] = [
  { code: "CH", name: "Chest", tolerance: 1, values: { M: 50, L: 52 } },
  { code: "LN", name: "Length", tolerance: 0.5, values: { M: 70 } },
];
const insp = (lotSize: number): Inspection => ({
  id: "i1", createdAt: "t", updatedAt: "t", number: "INS-000001", kind: "final", locationId: "l1",
  productionOrderId: "prd1", plannedOn: "2026-12-11", lotSize, round: 1, status: "planned",
  defects: [], measurements: [], evidence: [], history: [],
});
const d = (cls: Defect["class"], qty = 1, photo = true): Defect =>
  ({ typeId: "def-loose-thread", class: cls, description: "x", qty, ...(photo ? { photo: att } : {}) });
const m = (pomCode: string, measured: number, size = "M"): Measurement => ({ pomCode, size, measured });
const okMeas = [m("CH", 50), m("LN", 70)];
const none = { defects: [], measurements: [] };
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

const EVIDENCE = "Attach at least one photo or document as evidence.";
const PHOTO1 = "A major or critical defect needs a photo.";
const OUTCOME = "Pick an outcome for the failed inspection: rework or send back.";
const CLEAR_OUTCOME = "A passed inspection takes no outcome; clear it.";

// ---------------- AC1 defectCounts ----------------
describe("defectCounts edges", () => {
  it("measurement exactly at tolerance is in, just past it is out", () => {
    expect(defectCounts([], [m("CH", 51), m("CH", 49), m("LN", 70.5), m("LN", 69.5)], poms).major).toBe(0);
    expect(defectCounts([], [m("CH", 51.01)], poms).major).toBe(1);
    expect(defectCounts([], [m("LN", 69.49)], poms).major).toBe(1);
  });
  it("a size not in the POM values counts as out of tolerance", () => {
    expect(defectCounts([], [m("LN", 70, "L")], poms).major).toBe(1);
  });
  it("each out-of-tolerance measurement adds exactly 1, regardless of how far off", () => {
    expect(defectCounts([], [m("CH", 999), m("CH", -999, "L")], poms)).toEqual({ critical: 0, major: 2, minor: 0 });
  });
  it("ignores every measurement when poms is empty", () => {
    expect(defectCounts([d("minor", 2)], [m("CH", 999)], [])).toEqual({ critical: 0, major: 0, minor: 2 });
  });
  it("out-of-tolerance never touches critical or minor", () => {
    expect(defectCounts([d("critical", 2), d("minor", 3)], [m("CH", 0)], poms)).toEqual({ critical: 2, major: 1, minor: 3 });
  });
  it("does not mutate frozen input", () => {
    const defs = deepFreeze([d("major", 2)]);
    const ms = deepFreeze([m("CH", 60)]);
    expect(() => defectCounts(defs, ms, deepFreeze(poms.map((p) => ({ ...p }))))).not.toThrow();
    expect(defectCounts(defs, ms, poms).major).toBe(3);
  });
});

// ---------------- AC1 suggestResult boundaries ----------------
describe("suggestResult Ac vs Ac+1 boundaries", () => {
  // lot 3 -> A (Ac 0), lot 40 -> D (Ac 1), lot 500 -> H (Ac 5)
  const cases: [number, number][] = [[3, 0], [40, 1], [500, 5], [2, 0], [25, 0], [26, 1], [90, 1]];
  it.each(cases)("lot %i has accept %i", (lot, ac) => {
    expect(aqlPlan(lot)!.accept).toBe(ac);
  });
  it.each(cases)("lot %i: major Ac passes, Ac+1 fails", (lot, ac) => {
    if (ac > 0) expect(suggestResult({ lotSize: lot }, { defects: [d("major", ac)], measurements: [] }, poms)).toBe("passed");
    expect(suggestResult({ lotSize: lot }, { defects: [d("major", ac + 1)], measurements: [] }, poms)).toBe("failed");
  });
  it.each(cases)("lot %i: minor Ac passes, Ac+1 fails", (lot, ac) => {
    if (ac > 0) expect(suggestResult({ lotSize: lot }, { defects: [d("minor", ac)], measurements: [] }, poms)).toBe("passed");
    expect(suggestResult({ lotSize: lot }, { defects: [d("minor", ac + 1)], measurements: [] }, poms)).toBe("failed");
  });
  it("lot 500: Ac majors plus Ac minors still passes (classes are judged separately)", () => {
    expect(suggestResult({ lotSize: 500 }, { defects: [d("major", 5), d("minor", 5)], measurements: [] }, poms)).toBe("passed");
  });
  it("lot 40: one out-of-tolerance measurement pushes Ac majors to Ac+1", () => {
    expect(suggestResult({ lotSize: 40 }, { defects: [d("major")], measurements: [m("CH", 50)] }, poms)).toBe("passed");
    expect(suggestResult({ lotSize: 40 }, { defects: [d("major")], measurements: [m("CH", 52)] }, poms)).toBe("failed");
  });
  it("lot 3: a single out-of-tolerance measurement fails; at tolerance passes", () => {
    expect(suggestResult({ lotSize: 3 }, { defects: [], measurements: [m("CH", 51)] }, poms)).toBe("passed");
    expect(suggestResult({ lotSize: 3 }, { defects: [], measurements: [m("CH", 51.1)] }, poms)).toBe("failed");
  });
  it("lot 500: one critical fails even with nothing else", () => {
    expect(suggestResult({ lotSize: 500 }, { defects: [d("critical")], measurements: [] }, poms)).toBe("failed");
  });
  it("lot 1 has a plan; empty input passes", () => {
    expect(suggestResult({ lotSize: 1 }, none, poms)).toBe("passed");
  });
  it.each([0, -1, 1.5, NaN, Infinity])("bad lot %s is failed even with no defects", (lot) => {
    expect(suggestResult({ lotSize: lot }, none, poms)).toBe("failed");
    expect(suggestResult({ lotSize: lot }, none, [])).toBe("failed");
  });
  it("does not mutate frozen input", () => {
    const input = deepFreeze({ defects: [d("major", 9)], measurements: [m("CH", 0)] });
    expect(suggestResult(deepFreeze({ lotSize: 40 }), input, deepFreeze(poms.map((p) => ({ ...p })))))
      .toBe("failed");
  });
});

// ---------------- AC2 missingForRecord ----------------
describe("missingForRecord edges", () => {
  const ready = { defects: [], measurements: okMeas, evidence: [att] };
  it("lists all four kinds in order: evidence, photos, measures, outcome", () => {
    const out = missingForRecord({ lotSize: 40 }, { defects: [d("critical", 1, false), d("major", 1, false)], measurements: [], evidence: [] }, poms);
    expect(out).toEqual([
      EVIDENCE,
      "2 major or critical defects need a photo.",
      "Measure Chest (CH).",
      "Measure Length (LN).",
      OUTCOME,
    ]);
  });
  it("Measure lines follow the tech pack POM order, not measurement order", () => {
    const reversed: Pom[] = [poms[1]!, poms[0]!];
    expect(missingForRecord({ lotSize: 40 }, { ...ready, measurements: [] }, reversed))
      .toEqual(["Measure Length (LN).", "Measure Chest (CH)."]);
  });
  it("singular at 1 photo missing, plural at 2", () => {
    expect(missingForRecord({ lotSize: 500 }, { ...ready, defects: [d("major", 1, false)] }, poms)).toEqual([PHOTO1]);
    expect(missingForRecord({ lotSize: 500 }, { ...ready, defects: [d("major", 1, false), d("major", 1, false)] }, poms))
      .toEqual(["2 major or critical defects need a photo."]);
  });
  it("counts defect lines, not quantity: one line of qty 3 without photo is singular", () => {
    expect(missingForRecord({ lotSize: 500 }, { ...ready, defects: [d("major", 3, false)] }, poms)).toEqual([PHOTO1]);
  });
  it("a critical without photo is counted; a minor without photo is not", () => {
    expect(missingForRecord({ lotSize: 500 }, { ...ready, defects: [d("minor", 1, false), d("critical", 1, false)], outcome: "rework" }, poms))
      .toEqual([PHOTO1]);
  });
  it("empty poms gives no Measure lines", () => {
    expect(missingForRecord({ lotSize: 40 }, { ...ready, measurements: [] }, [])).toEqual([]);
  });
  it("a POM measured for one size only counts as measured", () => {
    expect(missingForRecord({ lotSize: 40 }, { ...ready, measurements: [m("CH", 52, "L"), m("LN", 70)] }, poms)).toEqual([]);
  });
  it("an out-of-tolerance measurement still counts as measured", () => {
    expect(missingForRecord({ lotSize: 3 }, { ...ready, measurements: [m("CH", 60), m("LN", 70)], outcome: "rework" }, poms)).toEqual([]);
  });
  it("outcome is asked only when the suggestion is failed and none is given", () => {
    expect(missingForRecord({ lotSize: 40 }, { ...ready, defects: [d("major", 2)] }, poms)).toEqual([OUTCOME]);
    expect(missingForRecord({ lotSize: 40 }, { ...ready, defects: [d("major", 2)], outcome: "send-back" }, poms)).toEqual([]);
    expect(missingForRecord({ lotSize: 40 }, { ...ready, defects: [d("major", 1)] }, poms)).toEqual([]);
  });
  it("bad lot asks for an outcome (suggested failed)", () => {
    expect(missingForRecord({ lotSize: 0 }, ready, poms)).toEqual([OUTCOME]);
  });
  it("does not mutate frozen input", () => {
    const input = deepFreeze({ defects: [d("major", 1, false)], measurements: [m("CH", 50)], evidence: [] });
    expect(() => missingForRecord(deepFreeze({ lotSize: 40 }), input, deepFreeze(poms.map((p) => ({ ...p }))))).not.toThrow();
  });
});

// ---------------- consistency: missingForRecord [] => recordResult ok with suggestResult status ----------------
describe("missingForRecord [] agrees with recordResult and suggestResult", () => {
  const mixes: [string, Defect[], Measurement[]][] = [
    ["clean", [], okMeas],
    ["one major", [d("major")], okMeas],
    ["two major", [d("major", 2)], okMeas],
    ["five major five minor", [d("major", 5), d("minor", 5)], okMeas],
    ["six minor", [d("minor", 6)], okMeas],
    ["critical", [d("critical")], okMeas],
    ["oot measurement", [], [m("CH", 55), m("LN", 70)]],
    ["oot plus major", [d("major")], [m("CH", 55), m("LN", 70)]],
    ["at tolerance", [d("minor")], [m("CH", 51), m("LN", 69.5)]],
  ];
  const lots = [2, 3, 25, 26, 40, 90, 150, 500, 501];
  const table = lots.flatMap((lot) => mixes.map(([name, defects, measurements]) => [lot, name, defects, measurements] as const));

  it.each(table)("lot %i, %s", (lot, _name, defects, measurements) => {
    const suggested = suggestResult({ lotSize: lot }, { defects, measurements }, poms);
    const input: InspectionResultInput = {
      defects, measurements, evidence: [att], ...(suggested === "failed" ? { outcome: "rework" as const } : {}),
    };
    expect(missingForRecord({ lotSize: lot }, input, poms)).toEqual([]);
    const r = recordResult(insp(lot), input, poms, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.patch.status).toBe(suggested);
  });

  it("when only the outcome is missing, recordResult refuses for the same reason", () => {
    const input: InspectionResultInput = { defects: [d("critical")], measurements: okMeas, evidence: [att] };
    expect(missingForRecord({ lotSize: 40 }, input, poms)).toEqual([OUTCOME]);
    expect(recordResult(insp(40), input, poms, ctx)).toEqual({ ok: false, error: "A failed inspection needs an outcome: rework or send back." });
  });
  it("when evidence or photo is missing, recordResult refuses too", () => {
    expect(recordResult(insp(40), { defects: [], measurements: okMeas, evidence: [] }, poms, ctx).ok).toBe(false);
    expect(recordResult(insp(40), { defects: [d("major", 1, false)], measurements: okMeas, evidence: [att] }, poms, ctx).ok).toBe(false);
  });

  it("outcome given on a passing suggestion is listed, after the existing sentences, and recordResult refuses", () => {
    const input: InspectionResultInput = { defects: [], measurements: [m("CH", 50)], evidence: [], outcome: "rework" };
    expect(missingForRecord({ lotSize: 40 }, input, poms)).toEqual([EVIDENCE, "Measure Length (LN).", CLEAR_OUTCOME]);
    const full = { ...input, measurements: okMeas, evidence: [att] };
    expect(missingForRecord({ lotSize: 40 }, full, poms)).toEqual([CLEAR_OUTCOME]);
    expect(recordResult(insp(40), full, poms, ctx)).toEqual({ ok: false, error: "A passed inspection has no outcome." });
  });
  it("measurement of a POM not on the tech pack is listed last, and recordResult refuses", () => {
    const input: InspectionResultInput = { defects: [], measurements: [m("CH", 50), m("ZZ", 1)], evidence: [], outcome: "rework" };
    expect(missingForRecord({ lotSize: 40 }, input, poms))
      .toEqual([EVIDENCE, "Measure Length (LN).", CLEAR_OUTCOME, "Measurement ZZ is not on the tech pack."]);
    const full: InspectionResultInput = { defects: [], measurements: [...okMeas, m("ZZ", 1)], evidence: [att] };
    expect(missingForRecord({ lotSize: 40 }, full, poms)).toEqual(["Measurement ZZ is not on the tech pack."]);
    expect(recordResult(insp(40), full, poms, ctx)).toEqual({ ok: false, error: "Measurement ZZ is not on the tech pack." });
  });
  it("unknown POM with empty poms is listed even though no Measure lines appear", () => {
    const input: InspectionResultInput = { defects: [], measurements: [m("CH", 50)], evidence: [att] };
    expect(missingForRecord({ lotSize: 40 }, input, [])).toEqual(["Measurement CH is not on the tech pack."]);
    expect(recordResult(insp(40), input, [], ctx).ok).toBe(false);
  });
  it("an unknown POM does not change the suggestion, so a failing lot still asks for an outcome first", () => {
    const input: InspectionResultInput = { defects: [d("critical")], measurements: [...okMeas, m("ZZ", 1)], evidence: [att] };
    expect(missingForRecord({ lotSize: 40 }, input, poms)).toEqual([OUTCOME, "Measurement ZZ is not on the tech pack."]);
  });

  // Exhaustive grid incl. bad inputs: [] from missingForRecord must always mean recordResult succeeds with the suggested status.
  const evidences = [[], [att]];
  const defectSets: Defect[][] = [[], [d("major")], [d("major", 2)], [d("major", 1, false)], [d("critical")], [d("minor", 6)]];
  const measSets: Measurement[][] = [[], okMeas, [m("CH", 55), m("LN", 70)], [...okMeas, m("ZZ", 1)], [m("CH", 52, "L")]];
  const outcomes = [undefined, "rework", "send-back"] as const;
  const grid = [1, 3, 40, 500].flatMap((lot) => evidences.flatMap((evidence) => defectSets.flatMap((defects) =>
    measSets.flatMap((measurements) => outcomes.map((outcome) => ({ lot, input: { defects, measurements, evidence, ...(outcome ? { outcome } : {}) } as InspectionResultInput }))))));
  it(`grid of ${grid.length} inputs: missingForRecord [] implies recordResult ok with suggested status`, () => {
    let ready = 0;
    for (const { lot, input } of grid) {
      if (missingForRecord({ lotSize: lot }, input, poms).length > 0) continue;
      ready += 1;
      const r = recordResult(insp(lot), input, poms, ctx);
      expect(r, JSON.stringify({ lot, input })).toMatchObject({ ok: true });
      if (r.ok) expect(r.patch.status).toBe(suggestResult({ lotSize: lot }, input, poms));
    }
    expect(ready).toBeGreaterThan(10);
  });
});

// ---------------- E32.3 defect types ----------------
describe("defect types on a result (E32.3)", () => {
  const untyped = (x: Defect): Defect => ({ ...x, typeId: undefined });
  const input = (defects: Defect[], outcome?: "rework"): InspectionResultInput => ({ defects, measurements: okMeas, evidence: [att], outcome });

  it("refuses one defect without a type and gives no patch", () => {
    expect(recordResult(insp(150), input([untyped(d("minor"))]), poms, ctx)).toEqual({ ok: false, error: "Pick the type of defect 1." });
  });
  it("an empty type counts as no type, and the first such line is named", () => {
    const lines = [d("minor"), { ...d("minor"), typeId: "" }, untyped(d("minor"))];
    expect(recordResult(insp(500), input(lines), poms, ctx)).toEqual({ ok: false, error: "Pick the type of defect 2." });
    expect(missingForRecord(insp(500), input(lines), poms)).toEqual(["Pick the type of defect 2.", "Pick the type of defect 3."]);
  });
  it("a failing result without a type is refused too, even with an outcome", () => {
    expect(recordResult(insp(150), input([untyped(d("critical"))], "rework"), poms, ctx)).toEqual({ ok: false, error: "Pick the type of defect 1." });
  });
  it.each<[string, Defect[], "passed" | "failed"]>([
    ["2 minor (at Ac)", [d("minor", 2)], "passed"],
    ["3 minor (over Ac)", [d("minor", 3)], "failed"],
    ["2 major and 2 minor", [d("major", 2), d("minor", 2)], "passed"],
    ["3 major over two lines", [d("major", 2), d("major", 1)], "failed"],
    ["1 critical", [d("critical")], "failed"],
  ])("lot 150, %s: the same result with and without types", (_, defects, want) => {
    expect(suggestResult(insp(150), { defects: defects.map(untyped), measurements: okMeas }, poms)).toBe(want);
    expect(suggestResult(insp(150), { defects, measurements: okMeas }, poms)).toBe(want);
    expect(recordResult(insp(150), input(defects, want === "failed" ? "rework" : undefined), poms, ctx)).toMatchObject({ ok: true, patch: { status: want } });
  });
  it("judges by the class on the line, and keeps the type and the empty note in the patch", () => {
    // a needle fragment is usually critical; the user made it minor
    const line: Defect = { typeId: "def-needle-fragment", class: "minor", description: "", qty: 1 };
    expect(recordResult(insp(150), input([line]), poms, ctx)).toMatchObject({ ok: true, patch: { status: "passed", defects: [line] } });
  });
});
