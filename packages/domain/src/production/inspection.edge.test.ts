import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import {
  aqlPlan,
  finalPassedQty,
  newReinspection,
  planInspection,
  recordResult,
  type Defect,
  type InspectionResultInput,
  type Inspection,
} from "./inspection";
import type { Pom } from "./tech-pack";

type Role = Actor["role"];
const ROLES: Role[] = ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "auditor"];
const ctx = (role: Role, status?: "active" | "inactive") => ({
  user: { id: `u-${role}`, name: role, role, ...(status ? { status } : {}) } as Actor,
  at: "2026-12-10T10:00:00.000Z",
});
const att = { id: "a", name: "p.jpg", sizeBytes: 1, type: "image/jpeg", addedBy: "u", addedAt: "t" };
const poms: Pom[] = [
  { code: "CH", name: "Chest", tolerance: 1, values: { M: 50 } },
  { code: "LN", name: "Length", tolerance: 0.5, values: { M: 70, L: 72 } },
];
const insp = (over: Partial<Inspection> = {}): Inspection => ({
  id: "i1", createdAt: "t", updatedAt: "t", number: "INS-000001", kind: "final", locationId: "l1",
  productionOrderId: "prd1", plannedOn: "2026-12-11", lotSize: 150, round: 1, status: "planned",
  defects: [], measurements: [], evidence: [], history: [], ...over,
});
/** One in-tolerance measurement per POM: the tech pack is fully measured. */
const okMeas = [
  { pomCode: "CH", size: "M", measured: 50 },
  { pomCode: "LN", size: "M", measured: 70 },
];
const input: InspectionResultInput = { defects: [], measurements: okMeas, evidence: [att] };
type SamplePlan = { sampleSize: number; accept: number; reject: number };
const d = (cls: Defect["class"], qty: number, photo = true): Defect =>
  ({ typeId: "def-loose-thread", class: cls, description: "x", qty, ...(photo ? { photo: att } : {}) });
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

// ---------------- AC1 aqlPlan ----------------
describe("aqlPlan edges", () => {
  const plan = (n: number, ac: number) => ({ sampleSize: n, accept: ac, reject: ac + 1 });
  const C = plan(3, 0);
  const E = plan(13, 1);
  const M = plan(315, 21);
  // [lastOfLower, lowerLetter, lowerPlan, firstOfUpper, upperLetter, upperPlan]
  const boundaries: [number, string, SamplePlan, string, SamplePlan][] = [
    [8, "A", C, "B", C],
    [15, "B", C, "C", C],
    [25, "C", C, "D", E],
    [50, "D", E, "E", E],
    [90, "E", E, "F", plan(20, 2)],
    [150, "F", plan(20, 2), "G", plan(32, 3)],
    [280, "G", plan(32, 3), "H", plan(50, 5)],
    [500, "H", plan(50, 5), "J", plan(80, 7)],
    [1200, "J", plan(80, 7), "K", plan(125, 10)],
    [3200, "K", plan(125, 10), "L", plan(200, 14)],
    [10000, "L", plan(200, 14), "M", M],
    [35000, "M", M, "N", M],
    [150000, "N", M, "P", M],
    [500000, "P", M, "Q", M],
  ];
  it.each(boundaries)("lot %i is %s, lot +1 is next letter", (lot, lo, loPlan, hi, hiPlan) => {
    // Small lots inspect all: clamp n to the lot.
    const clamp = (p: SamplePlan, l: number) => ({ ...p, sampleSize: Math.min(p.sampleSize, l) });
    expect(aqlPlan(lot)).toEqual({ codeLetter: lo, ...clamp(loPlan, lot) });
    expect(aqlPlan(lot + 1)).toEqual({ codeLetter: hi, ...clamp(hiPlan, lot + 1) });
  });

  it("lot 1 and 2 are A, inspected in full", () => {
    expect(aqlPlan(1)).toEqual({ codeLetter: "A", sampleSize: 1, accept: 0, reject: 1 });
    expect(aqlPlan(2)).toEqual({ codeLetter: "A", sampleSize: 2, accept: 0, reject: 1 });
  });
  it("A-C use n 3: lot 3 inspects 3, lot 4+ inspects 3", () => {
    expect(aqlPlan(3)).toEqual({ codeLetter: "A", sampleSize: 3, accept: 0, reject: 1 });
    expect(aqlPlan(4)!.sampleSize).toBe(3);
    expect(aqlPlan(5)!.sampleSize).toBe(3);
    expect(aqlPlan(16)).toEqual({ codeLetter: "C", sampleSize: 3, accept: 0, reject: 1 });
  });
  it("D (26-50) uses n 13 1/2, same as E", () => {
    expect(aqlPlan(26)).toEqual({ codeLetter: "D", sampleSize: 13, accept: 1, reject: 2 });
    expect(aqlPlan(50)).toEqual({ codeLetter: "D", sampleSize: 13, accept: 1, reject: 2 });
  });
  it("very large lots stay on the M plan", () => {
    expect(aqlPlan(10_000_000)).toEqual({ codeLetter: "Q", ...M });
  });
  it.each([0, -1, -100, 0.5, 1.5, 8.0001, NaN, Infinity, -Infinity])("refuses lot %s", (lot) => {
    expect(aqlPlan(lot)).toBeNull();
  });
  it("accepts integral floats like 9.0", () => {
    expect(aqlPlan(9.0)!.codeLetter).toBe("B");
  });
});

// ---------------- AC2 planInspection ----------------
describe("planInspection edges", () => {
  const base = { kind: "final" as const, locationId: "l1", productionOrderId: "prd1", plannedOn: "2026-12-11", lotSize: 100 };
  it.each(ROLES)("role %s: allowed only for qc, sourcing, founder", (role) => {
    expect(planInspection(base, ctx(role), []).ok).toBe(["qc", "sourcing", "founder"].includes(role));
  });
  it("inactive qc / founder are refused", () => {
    expect(planInspection(base, ctx("qc", "inactive"), []).ok).toBe(false);
    expect(planInspection(base, ctx("founder", "inactive"), []).ok).toBe(false);
  });
  it.each(["mill", "incoming", "inline", "final", "warehouse"] as const)("kind %s planned as round 1, status planned, empty arrays", (kind) => {
    const r = planInspection({ ...base, kind }, ctx("qc"), []);
    expect(r).toMatchObject({ ok: true, patch: { kind, round: 1, status: "planned", defects: [], measurements: [], evidence: [] } });
    if (r.ok) {
      expect(r.patch.previousId).toBeUndefined();
      expect(r.patch.outcome).toBeUndefined();
      expect(r.patch.history).toHaveLength(1);
    }
  });
  it("poId alone is enough; both is fine; neither (or empty strings) refused", () => {
    expect(planInspection({ ...base, productionOrderId: undefined, poId: "po9" }, ctx("qc"), []).ok).toBe(true);
    expect(planInspection({ ...base, poId: "po9" }, ctx("qc"), []).ok).toBe(true);
    expect(planInspection({ ...base, productionOrderId: undefined, poId: undefined }, ctx("qc"), []).ok).toBe(false);
    expect(planInspection({ ...base, productionOrderId: "", poId: "" }, ctx("qc"), []).ok).toBe(false);
  });
  it("number is INS- and follows the highest existing", () => {
    const r = planInspection(base, ctx("qc"), [{ number: "INS-000007" }, { number: "PO-000099" }, { number: "INS-000002" }]);
    expect(r.ok && r.patch.number).toMatch(/^INS-0*8$/);
    const first = planInspection(base, ctx("qc"), []);
    expect(first.ok && first.patch.number).toMatch(/^INS-0*1$/);
  });
  it.each(["", "2026-12", "11-12-2026", "2026/12/11", "not a date"])("refuses plannedOn %j", (plannedOn) => {
    expect(planInspection({ ...base, plannedOn }, ctx("qc"), []).ok).toBe(false);
  });
  it.each(["2026-02-30", "2026-13-01", "2026-00-10", "2025-02-29"])("refuses impossible calendar date %s (AC: real date)", (plannedOn) => {
    expect(planInspection({ ...base, plannedOn }, ctx("qc"), []).ok).toBe(false);
  });
  it("accepts a leap day", () => {
    expect(planInspection({ ...base, plannedOn: "2028-02-29" }, ctx("qc"), []).ok).toBe(true);
  });
  it.each([0, -5, 2.5, NaN])("refuses lotSize %s", (lotSize) => {
    expect(planInspection({ ...base, lotSize }, ctx("qc"), []).ok).toBe(false);
  });
  it("lot 1 is accepted", () => {
    expect(planInspection({ ...base, lotSize: 1 }, ctx("qc"), []).ok).toBe(true);
  });
  it("refuses blank / whitespace location", () => {
    expect(planInspection({ ...base, locationId: "" }, ctx("qc"), []).ok).toBe(false);
    expect(planInspection({ ...base, locationId: "   " }, ctx("qc"), []).ok).toBe(false);
  });
});

// ---------------- AC3 recordResult ----------------
describe("recordResult edges", () => {
  // lot 150 -> F, Ac 2 / Re 3
  const rec = (defects: Defect[], extra: Partial<InspectionResultInput> = {}, i = insp()) =>
    recordResult(i, { ...input, defects, ...extra, measurements: [...okMeas, ...(extra.measurements ?? [])] }, poms, ctx("qc"));

  it("empty defects with every POM in tolerance pass with no outcome", () => {
    const r = rec([]);
    expect(r).toMatchObject({ ok: true, patch: { status: "passed" } });
    expect(r.ok && r.patch.outcome).toBeUndefined();
  });
  it("major exactly Ac passes, Ac+1 fails", () => {
    expect(rec([d("major", 2)])).toMatchObject({ ok: true, patch: { status: "passed" } });
    expect(rec([d("major", 3)], { outcome: "rework" })).toMatchObject({ ok: true, patch: { status: "failed", outcome: "rework" } });
  });
  it("majors are summed across lines", () => {
    expect(rec([d("major", 1), d("major", 1)])).toMatchObject({ patch: { status: "passed" } });
    expect(rec([d("major", 1), d("major", 2)], { outcome: "send-back" })).toMatchObject({ patch: { status: "failed", outcome: "send-back" } });
  });
  it("minor exactly Ac passes, Ac+1 fails (separately from majors)", () => {
    expect(rec([d("minor", 2, false)])).toMatchObject({ patch: { status: "passed" } });
    expect(rec([d("minor", 3, false)], { outcome: "rework" })).toMatchObject({ patch: { status: "failed" } });
  });
  it("major Ac and minor Ac together still pass (not pooled)", () => {
    expect(rec([d("major", 2), d("minor", 2, false)])).toMatchObject({ patch: { status: "passed" } });
  });
  it("majors at Ac plus one out-of-tolerance measurement fail", () => {
    const r = rec([d("major", 2)], { measurements: [{ pomCode: "CH", size: "M", measured: 52 }], outcome: "rework" });
    expect(r).toMatchObject({ ok: true, patch: { status: "failed" } });
  });
  it("tolerance boundary is inclusive: exactly spec±tol is ok", () => {
    const r = rec([d("major", 2)], { measurements: [{ pomCode: "CH", size: "M", measured: 51 }, { pomCode: "CH", size: "M", measured: 49 }] });
    expect(r).toMatchObject({ ok: true, patch: { status: "passed" } });
  });
  it("out-of-tolerance never adds to minors: minors at Ac + bad measurements below Ac still pass", () => {
    const r = rec([d("minor", 2, false)], { measurements: [{ pomCode: "CH", size: "M", measured: 55 }] });
    expect(r).toMatchObject({ ok: true, patch: { status: "passed" } });
  });
  it("minors are never promoted to majors", () => {
    // 2 minor + 1 major = 3 > Ac only if pooled
    expect(rec([d("minor", 2, false), d("major", 1)])).toMatchObject({ patch: { status: "passed" } });
  });
  it("measurement on a size the POM lacks counts as out of tolerance (not refused)", () => {
    const ms = [1, 2, 3].map(() => ({ pomCode: "CH", size: "XL", measured: 50 }));
    expect(rec([], { measurements: ms, outcome: "rework" })).toMatchObject({ ok: true, patch: { status: "failed" } });
    const two = [1, 2].map(() => ({ pomCode: "CH", size: "XL", measured: 50 }));
    expect(rec([], { measurements: two })).toMatchObject({ ok: true, patch: { status: "passed" } });
  });
  it("measurement for an unknown POM code is refused even among good ones; code match is exact", () => {
    expect(rec([], { measurements: [{ pomCode: "CH", size: "M", measured: 50 }, { pomCode: "XX", size: "M", measured: 1 }] }).ok).toBe(false);
    expect(rec([], { measurements: [{ pomCode: "ch", size: "M", measured: 50 }] }).ok).toBe(false);
  });
  it("one critical with qty 1 fails even with no other defects", () => {
    expect(rec([d("critical", 1)], { outcome: "rework" })).toMatchObject({ ok: true, patch: { status: "failed" } });
    expect(rec([d("critical", 1)]).ok).toBe(false); // no outcome
  });
  it("critical fails on lot with the largest Ac too", () => {
    expect(recordResult(insp({ lotSize: 600000 }), { ...input, defects: [d("critical", 1)], outcome: "send-back" }, poms, ctx("qc")))
      .toMatchObject({ patch: { status: "failed" } });
  });
  it("small lot (Ac 0): one minor fails", () => {
    expect(recordResult(insp({ lotSize: 3 }), { ...input, defects: [d("minor", 1, false)], outcome: "rework" }, poms, ctx("qc")))
      .toMatchObject({ patch: { status: "failed" } });
    expect(recordResult(insp({ lotSize: 3 }), input, poms, ctx("qc"))).toMatchObject({ patch: { status: "passed" } });
  });
  it("small lot C (Ac 0): one major fails", () => {
    expect(recordResult(insp({ lotSize: 20 }), { ...input, defects: [d("major", 1)], outcome: "rework" }, poms, ctx("qc")))
      .toMatchObject({ patch: { status: "failed" } });
  });
  it("lot 26-50 (D, Ac 1): one major passes, two fail", () => {
    expect(recordResult(insp({ lotSize: 40 }), { ...input, defects: [d("major", 1)] }, poms, ctx("qc")))
      .toMatchObject({ patch: { status: "passed" } });
    expect(recordResult(insp({ lotSize: 40 }), { ...input, defects: [d("major", 2)], outcome: "rework" }, poms, ctx("qc")))
      .toMatchObject({ patch: { status: "failed" } });
  });
  it("one POM unmeasured is refused with the Measure sentence", () => {
    const r = recordResult(insp(), { ...input, measurements: [okMeas[0]!] }, poms, ctx("qc"));
    expect(r).toEqual({ ok: false, error: "Measure Length (LN)." });
    expect(recordResult(insp(), { ...input, measurements: [] }, poms, ctx("qc"))).toEqual({ ok: false, error: "Measure Chest (CH)." });
  });
  it("a POM measured only on a size it lacks still counts as measured", () => {
    const ms = [{ pomCode: "CH", size: "XL", measured: 50 }, okMeas[1]!];
    expect(recordResult(insp(), { ...input, measurements: ms }, poms, ctx("qc"))).toMatchObject({ ok: true, patch: { status: "passed" } });
  });
  it("all POMs measured is accepted", () => {
    expect(recordResult(insp(), input, poms, ctx("qc"))).toMatchObject({ ok: true, patch: { status: "passed" } });
  });
  it("poms [] (mill/incoming) with no measurements is accepted", () => {
    expect(recordResult(insp({ kind: "mill" }), { ...input, measurements: [] }, [], ctx("qc"))).toMatchObject({ ok: true, patch: { status: "passed" } });
    expect(recordResult(insp({ kind: "incoming" }), { ...input, measurements: [], defects: [d("major", 3)], outcome: "send-back" }, [], ctx("qc")))
      .toMatchObject({ ok: true, patch: { status: "failed" } });
  });
  it("missing-measurement check sits after evidence and photo checks", () => {
    expect(recordResult(insp(), { ...input, measurements: [], evidence: [] }, poms, ctx("qc"))).toMatchObject({ error: expect.stringMatching(/evidence/) });
    expect(recordResult(insp(), { ...input, measurements: [], defects: [d("major", 1, false)] }, poms, ctx("qc"))).toMatchObject({ error: expect.stringMatching(/photo/) });
  });
  it("missing-measurement check sits before the unknown-POM check", () => {
    expect(recordResult(insp(), { ...input, measurements: [{ pomCode: "ZZ", size: "M", measured: 1 }] }, poms, ctx("qc")))
      .toEqual({ ok: false, error: "Measure Chest (CH)." });
  });
  it("outcome on a pass is refused for both values", () => {
    expect(rec([], { outcome: "rework" }).ok).toBe(false);
    expect(rec([], { outcome: "send-back" }).ok).toBe(false);
  });
  it("minor defect without photo is fine; major without photo refused even if it would pass", () => {
    expect(rec([d("minor", 1, false)]).ok).toBe(true);
    expect(rec([d("major", 1, false)]).ok).toBe(false);
  });
  it("defect qty 0 is refused (schema min 1)", () => {
    expect(rec([d("critical", 0)], { outcome: "rework" }).ok).toBe(false);
  });
  it("negative defect qty is refused and cannot mask a failure", () => {
    const r = rec([d("minor", 5, false), d("minor", -4, false)]);
    expect(r.ok).toBe(false);
  });
  it("fractional defect qty is refused", () => {
    expect(rec([d("minor", 1.5, false)]).ok).toBe(false);
  });
  it.each(ROLES)("record as %s: only qc and founder", (role) => {
    expect(recordResult(insp(), input, poms, ctx(role)).ok).toBe(["qc", "founder"].includes(role));
  });
  it("inactive qc / founder cannot record", () => {
    expect(recordResult(insp(), input, poms, ctx("qc", "inactive")).ok).toBe(false);
    expect(recordResult(insp(), input, poms, ctx("founder", "inactive")).ok).toBe(false);
  });
  it("round 1 founder ok; round 2 and 3 founder refused, qc ok", () => {
    expect(recordResult(insp({ round: 1 }), input, poms, ctx("founder")).ok).toBe(true);
    for (const round of [2, 3]) {
      expect(recordResult(insp({ round }), input, poms, ctx("founder")).ok).toBe(false);
      expect(recordResult(insp({ round }), input, poms, ctx("qc")).ok).toBe(true);
    }
  });
  it("already failed / passed inspections cannot take another result", () => {
    expect(recordResult(insp({ status: "failed", outcome: "rework" }), input, poms, ctx("qc")).ok).toBe(false);
    expect(recordResult(insp({ status: "passed" }), input, poms, ctx("qc")).ok).toBe(false);
  });
  it("no evidence refused even when failing", () => {
    expect(rec([d("critical", 1)], { evidence: [], outcome: "rework" }).ok).toBe(false);
  });
  it("appends history and does not mutate the inspection", () => {
    const prior = { at: "t0", by: "u", text: "planned" };
    const i = deepFreeze(insp({ history: [prior] }));
    const r = recordResult(i, { ...input, defects: [d("major", 3)], outcome: "rework" }, poms, ctx("qc"));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.patch.history).toHaveLength(2);
      expect(r.patch.history[0]).toEqual(prior);
    }
    expect(i.status).toBe("planned");
    expect(i.history).toHaveLength(1);
  });
});

// ---------------- AC4 newReinspection ----------------
describe("newReinspection edges", () => {
  const failed = insp({ id: "f1", status: "failed", outcome: "rework", round: 1, lotSize: 321, kind: "inline", locationId: "L9", poId: "po7" });
  it("copies kind/place/order/lot, round+1, previousId", () => {
    const r = newReinspection(failed, ctx("qc"), "2026-12-20", [{ number: "INS-000004" }]);
    expect(r).toMatchObject({
      ok: true,
      patch: { kind: "inline", locationId: "L9", productionOrderId: "prd1", poId: "po7", lotSize: 321, round: 2, previousId: "f1", status: "planned", plannedOn: "2026-12-20", defects: [], measurements: [], evidence: [] },
    });
    expect(r.ok && r.patch.number).toMatch(/^INS-0*5$/);
    expect(r.ok && r.patch.outcome).toBeUndefined();
  });
  it("round 2 failed -> round 3", () => {
    const r = newReinspection({ ...failed, id: "f2", round: 2, previousId: "f1" }, ctx("qc"), "2026-12-20", [{ number: "INS-1", previousId: "f1" }]);
    expect(r).toMatchObject({ ok: true, patch: { round: 3, previousId: "f2" } });
  });
  it("refused after send-back, after pass, while planned", () => {
    expect(newReinspection({ ...failed, outcome: "send-back" }, ctx("qc"), "2026-12-20", []).ok).toBe(false);
    expect(newReinspection({ ...failed, status: "passed", outcome: undefined }, ctx("qc"), "2026-12-20", []).ok).toBe(false);
    expect(newReinspection({ ...failed, status: "planned", outcome: undefined }, ctx("qc"), "2026-12-20", []).ok).toBe(false);
  });
  it("refused when a later round exists", () => {
    expect(newReinspection(failed, ctx("qc"), "2026-12-20", [{ number: "INS-000002", previousId: "f1" }]).ok).toBe(false);
  });
  it("a later round of some other inspection does not block", () => {
    expect(newReinspection(failed, ctx("qc"), "2026-12-20", [{ number: "INS-000002", previousId: "other" }]).ok).toBe(true);
  });
  it.each(ROLES)("reinspect as %s: qc only", (role) => {
    expect(newReinspection(failed, ctx(role), "2026-12-20", []).ok).toBe(role === "qc");
  });
  it("inactive qc refused", () => {
    expect(newReinspection(failed, ctx("qc", "inactive"), "2026-12-20", []).ok).toBe(false);
  });
  it("bad / impossible dates refused", () => {
    expect(newReinspection(failed, ctx("qc"), "", []).ok).toBe(false);
    expect(newReinspection(failed, ctx("qc"), "2026-02-30", []).ok).toBe(false);
  });
  it("does not mutate the failed inspection", () => {
    const f = deepFreeze({ ...failed });
    expect(newReinspection(f, ctx("qc"), "2026-12-20", []).ok).toBe(true);
    expect(f.round).toBe(1);
  });
});

// ---------------- AC5 finalPassedQty ----------------
describe("finalPassedQty edges", () => {
  type Row = Parameters<typeof finalPassedQty>[1][number];
  const row = (o: Partial<Row> & { id: string }): Row => ({ kind: "final", productionOrderId: "prd1", status: "passed", lotSize: 100, ...o });

  it("empty list -> 0", () => {
    expect(finalPassedQty("prd1", [])).toBe(0);
  });
  it("sums independent passed finals", () => {
    expect(finalPassedQty("prd1", [row({ id: "a", lotSize: 100 }), row({ id: "b", lotSize: 50 })])).toBe(150);
  });
  it("r1 failed -> r2 failed -> r3 passed counts once", () => {
    const chain = [
      row({ id: "r1", status: "failed", lotSize: 80 }),
      row({ id: "r2", status: "failed", previousId: "r1", lotSize: 80 }),
      row({ id: "r3", status: "passed", previousId: "r2", lotSize: 80 }),
    ];
    expect(finalPassedQty("prd1", chain)).toBe(80);
    expect(finalPassedQty("prd1", [...chain].reverse())).toBe(80);
  });
  it("chain whose latest round is still planned contributes 0", () => {
    expect(finalPassedQty("prd1", [row({ id: "r1", status: "failed" }), row({ id: "r2", status: "planned", previousId: "r1" })])).toBe(0);
  });
  it("send-back chain contributes 0", () => {
    expect(finalPassedQty("prd1", [row({ id: "s", status: "failed" })])).toBe(0);
  });
  it.each(["mill", "incoming", "inline", "warehouse"] as const)("%s passed inspections are excluded", (kind) => {
    expect(finalPassedQty("prd1", [row({ id: "x", kind })])).toBe(0);
  });
  it("other orders and PO-only inspections are excluded", () => {
    expect(finalPassedQty("prd1", [row({ id: "x", productionOrderId: "prd2" }), row({ id: "y", productionOrderId: undefined })])).toBe(0);
  });
  it("planned finals contribute 0", () => {
    expect(finalPassedQty("prd1", [row({ id: "p", status: "planned" })])).toBe(0);
  });
  it("mixed: chain + standalone + noise", () => {
    expect(finalPassedQty("prd1", [
      row({ id: "r1", status: "failed", lotSize: 60 }),
      row({ id: "r2", previousId: "r1", lotSize: 60 }),
      row({ id: "s1", lotSize: 40 }),
      row({ id: "n1", kind: "inline", lotSize: 999 }),
      row({ id: "n2", productionOrderId: "prd2", lotSize: 999 }),
    ])).toBe(100);
  });
  it("does not mutate input", () => {
    const list = deepFreeze([row({ id: "a" })]);
    expect(finalPassedQty("prd1", list)).toBe(100);
  });
});
