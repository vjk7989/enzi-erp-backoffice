import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import {
  aqlPlan,
  finalPassedQty,
  newReinspection,
  planInspection,
  recordResult,
  type Inspection,
} from "./inspection";
import type { Pom } from "./tech-pack";

const ctx = (role: Actor["role"]) => ({ user: { id: `u-${role}`, name: role, role } as Actor, at: "2026-12-10T10:00:00.000Z" });
const att = { id: "a", name: "p.jpg", sizeBytes: 1, type: "image/jpeg", addedBy: "u", addedAt: "t" };
const poms: Pom[] = [{ code: "CH", name: "Chest", tolerance: 1, values: { M: 50 } }];
const insp = (over: Partial<Inspection> = {}): Inspection => ({
  id: "i1", createdAt: "t", updatedAt: "t", number: "INS-000001", kind: "final", locationId: "l1",
  productionOrderId: "po1", plannedOn: "2026-12-11", lotSize: 150, round: 1, status: "planned",
  defects: [], measurements: [], evidence: [], history: [], ...over,
});
const okMeas = [{ pomCode: "CH", size: "M", measured: 50 }];
const input = { defects: [], measurements: okMeas, evidence: [att] };

describe("aqlPlan", () => {
  it("matches the pinned plans", () => {
    expect(aqlPlan(150)).toMatchObject({ sampleSize: 20, accept: 2, reject: 3 });
    expect(aqlPlan(500)).toMatchObject({ sampleSize: 50, accept: 5, reject: 6 });
    expect(aqlPlan(1000)).toMatchObject({ sampleSize: 80, accept: 7, reject: 8 });
    expect(aqlPlan(2000)).toMatchObject({ sampleSize: 125, accept: 10, reject: 11 });
  });
  it("follows the arrows and inspects a small lot in full", () => {
    expect(aqlPlan(20)).toMatchObject({ codeLetter: "C", sampleSize: 3, accept: 0, reject: 1 });
    expect(aqlPlan(10)).toMatchObject({ codeLetter: "B", sampleSize: 3, accept: 0, reject: 1 });
    expect(aqlPlan(2)).toMatchObject({ codeLetter: "A", sampleSize: 2, accept: 0, reject: 1 });
    expect(aqlPlan(40)).toMatchObject({ codeLetter: "D", sampleSize: 13, accept: 1, reject: 2 });
    expect(aqlPlan(60)).toMatchObject({ sampleSize: 13, accept: 1, reject: 2 });
    expect(aqlPlan(3)).toMatchObject({ sampleSize: 3, accept: 0, reject: 1 });
    expect(aqlPlan(600000)).toMatchObject({ codeLetter: "Q", sampleSize: 315, accept: 21 });
  });
  it("refuses bad lots", () => {
    expect(aqlPlan(0)).toBeNull();
    expect(aqlPlan(1.5)).toBeNull();
  });
});

describe("planInspection", () => {
  const base = { kind: "final" as const, locationId: "l1", productionOrderId: "po1", plannedOn: "2026-12-11", lotSize: 100 };
  it("needs permission and a target", () => {
    expect(planInspection(base, ctx("qc"), []).ok).toBe(true);
    expect(planInspection(base, ctx("designer"), []).ok).toBe(false);
    expect(planInspection({ ...base, productionOrderId: undefined }, ctx("qc"), []).ok).toBe(false);
  });
});

describe("recordResult", () => {
  it("passes within Ac and fails above it", () => {
    const minor = (qty: number) => [{ typeId: "def-x", class: "minor" as const, description: "x", qty }];
    expect(recordResult(insp(), { ...input, defects: minor(2) }, poms, ctx("qc"))).toMatchObject({ ok: true, patch: { status: "passed" } });
    expect(recordResult(insp(), { ...input, defects: minor(3), outcome: "rework" }, poms, ctx("qc"))).toMatchObject({ ok: true, patch: { status: "failed" } });
    expect(recordResult(insp(), { ...input, defects: minor(3) }, poms, ctx("qc")).ok).toBe(false);
    expect(recordResult(insp(), { ...input, defects: minor(2), outcome: "rework" }, poms, ctx("qc")).ok).toBe(false);
  });
  it("counts out-of-tolerance measurements as majors and refuses unknown POMs", () => {
    const m = (measured: number) => ({ pomCode: "CH", size: "M", measured });
    const bad = [m(53), m(53), m(53)];
    expect(recordResult(insp(), { ...input, measurements: bad, outcome: "send-back" }, poms, ctx("qc"))).toMatchObject({ ok: true, patch: { status: "failed" } });
    expect(recordResult(insp(), { ...input, measurements: [m(50.5)] }, poms, ctx("qc"))).toMatchObject({ ok: true, patch: { status: "passed" } });
    expect(recordResult(insp(), { ...input, measurements: [...okMeas, { pomCode: "ZZ", size: "M", measured: 1 }] }, poms, ctx("qc")).ok).toBe(false);
  });
  it("fails on any critical and wants a photo for major/critical", () => {
    const crit = { typeId: "def-x", class: "critical" as const, description: "x", qty: 1, photo: att };
    expect(recordResult(insp(), { ...input, defects: [crit], outcome: "rework" }, poms, ctx("qc"))).toMatchObject({ patch: { status: "failed" } });
    expect(recordResult(insp(), { ...input, defects: [{ ...crit, photo: undefined }], outcome: "rework" }, poms, ctx("qc")).ok).toBe(false);
  });
  it("needs evidence, permission, planned status and reinspect rights for round 2", () => {
    expect(recordResult(insp(), { ...input, evidence: [] }, poms, ctx("qc")).ok).toBe(false);
    expect(recordResult(insp(), input, poms, ctx("designer")).ok).toBe(false);
    expect(recordResult(insp({ status: "passed" }), input, poms, ctx("qc")).ok).toBe(false);
    expect(recordResult(insp({ round: 2 }), input, poms, ctx("founder")).ok).toBe(false);
    expect(recordResult(insp({ round: 2 }), input, poms, ctx("qc")).ok).toBe(true);
  });
});

describe("newReinspection and finalPassedQty", () => {
  const failed = insp({ status: "failed", outcome: "rework" });
  it("chains rounds once", () => {
    const r = newReinspection(failed, ctx("qc"), "2026-12-20", [failed]);
    expect(r).toMatchObject({ ok: true, patch: { round: 2, previousId: "i1", lotSize: 150, number: "INS-000002" } });
    expect(newReinspection(failed, ctx("founder"), "2026-12-20", [failed]).ok).toBe(false);
    expect(newReinspection(insp({ status: "failed", outcome: "send-back" }), ctx("qc"), "2026-12-20", []).ok).toBe(false);
    expect(newReinspection(failed, ctx("qc"), "2026-12-20", [failed, insp({ id: "i2", previousId: "i1" })]).ok).toBe(false);
  });
  it("sums passed final lots, one per chain", () => {
    const all = [failed, insp({ id: "i2", previousId: "i1", round: 2, status: "passed" }), insp({ id: "i3", lotSize: 40, status: "passed" }), insp({ id: "i4", kind: "inline", status: "passed" })];
    expect(finalPassedQty("po1", all)).toBe(190);
    expect(finalPassedQty("other", all)).toBe(0);
  });
});
