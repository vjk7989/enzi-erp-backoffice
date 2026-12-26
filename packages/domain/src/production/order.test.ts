import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import {
  addStageReport,
  createProductionOrder,
  defaultPlan,
  exFactoryNow,
  lateStages,
  piecesFromRatio,
  planProblems,
  recordStageLateReason,
  reviseFinish,
  wipByStage,
  type NewProductionOrderInput,
  type ProductionOrder,
} from "./order";

const user = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: role, role });
const ctx = (role: Actor["role"] = "sourcing") => ({ user: user(role), at: "2026-12-10T10:00:00.000Z" });
const TODAY = "2026-12-13";

const po = (over: Partial<NewProductionOrderInput["po"]> = {}): NewProductionOrderInput["po"] => ({
  id: "po1",
  number: "PO-IN-000224",
  kind: "job-work",
  status: "confirmed",
  components: [{ materialId: "fab", qtyPerUnit: 1.2, uom: "m" }],
  lines: [{ id: "l1", materialId: "gar", qty: 100, uom: "pcs", rate: 10, taxPct: 5, tolerancePct: 0, dueDate: "2027-01-31", receivedQty: 0, invoicedQty: 0 }],
  ...over,
});

const input = (over: Partial<NewProductionOrderInput> = {}): NewProductionOrderInput => ({
  po: po(),
  poLineId: "l1",
  material: { kind: "garment", styleCode: "pace-tee", colourCode: "ember" },
  style: { id: "st1", code: "pace-tee", sizes: ["S", "M", "L"] },
  techPack: { id: "tp1", version: 2, status: "approved" },
  bulkSampleApproved: true,
  fabricBy: "enzi",
  sizeRatio: [
    { size: "S", qty: 30 },
    { size: "M", qty: 50 },
    { size: "L", qty: 20 },
  ],
  plan: defaultPlan("2027-01-31"),
  existing: [],
  ...over,
});

const refused = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);

const order = (over: Partial<ProductionOrder> = {}): ProductionOrder => ({
  id: "prd1",
  createdAt: "t",
  updatedAt: "t",
  number: "PRD-000001",
  poId: "po1",
  poLineId: "l1",
  styleId: "st1",
  colourCode: "ember",
  techPackId: "tp1",
  techPackVersion: 2,
  fabricBy: "enzi",
  sizeRatio: [{ size: "M", qty: 100 }],
  plan: defaultPlan("2026-12-20"),
  reports: [],
  lateReasons: {},
  status: "planned",
  history: [],
  ...over,
});

describe("createProductionOrder", () => {
  it("makes a planned order pinned to the tech pack version", () => {
    const r = createProductionOrder(input({ existing: [{ poId: "x", poLineId: "y", number: "PRD-000004" }] }), ctx());
    expect(r.ok && r.patch).toMatchObject({ number: "PRD-000005", status: "planned", techPackId: "tp1", techPackVersion: 2, colourCode: "ember", styleId: "st1" });
  });
  it.each([
    ["non-job-work", { po: po({ kind: "goods" }) }, "not a job-work"],
    ["draft", { po: po({ status: "draft" }) }, "draft"],
    ["pending", { po: po({ status: "pending-approval" }) }, "waiting for approval"],
    ["cancelled", { po: po({ status: "cancelled" }) }, "cancelled"],
    ["received", { po: po({ status: "received" }) }, "received"],
    ["closed", { po: po({ status: "closed" }) }, "closed"],
    ["not a garment", { material: { kind: "fabric" as const, styleCode: "pace-tee", colourCode: "ember" } }, "garment linked"],
    ["no style link", { material: { kind: "garment" as const } }, "garment linked"],
    ["tech pack draft", { techPack: { id: "tp1", version: 2, status: "draft" } }, "approved"],
    ["no bulk sample", { bulkSampleApproved: false }, "bulk sample"],
    ["second order", { existing: [{ poId: "po1", poLineId: "l1", number: "PRD-000001" }] }, "already has"],
    ["ratio off", { sizeRatio: [{ size: "M" as const, qty: 99 }] }, "add up to 99"],
    ["size outside style", { sizeRatio: [{ size: "XL" as const, qty: 100 }] }, "XL"],
    ["enzi without components", { po: po({ components: [] }) }, "at least one"],
    ["factory with components", { fabricBy: "factory" as const }, "factory buys"],
    ["bad plan", { plan: { ...defaultPlan("2027-01-31"), pack: "2027-02-20" } }, "cannot be after"],
  ])("refuses %s", (_n, over, text) => {
    expect(refused(createProductionOrder(input(over), ctx()))).toContain(text);
  });
  it("allows factory fabric without components and mixed with them", () => {
    expect(createProductionOrder(input({ fabricBy: "factory", po: po({ components: undefined }) }), ctx()).ok).toBe(true);
    expect(createProductionOrder(input({ fabricBy: "mixed" }), ctx()).ok).toBe(true);
  });
  it("needs production.manage", () => {
    expect(createProductionOrder(input(), ctx("designer")).ok).toBe(false);
  });
});

describe("piecesFromRatio", () => {
  const sum = (r: ReturnType<typeof piecesFromRatio>) => (r.ok ? r.patch.reduce((s, p) => s + p.qty, 0) : -1);
  it("uses largest remainder and sums exactly", () => {
    const r = piecesFromRatio([{ size: "S", parts: 1 }, { size: "M", parts: 1 }, { size: "L", parts: 1 }], 100);
    expect(r.ok && r.patch).toEqual([{ size: "S", qty: 34 }, { size: "M", qty: 33 }, { size: "L", qty: 33 }]);
    expect(sum(r)).toBe(100);
  });
  it("breaks ties toward the earlier size even when given out of order", () => {
    const r = piecesFromRatio([{ size: "L", parts: 1 }, { size: "S", parts: 1 }], 3);
    expect(r.ok && r.patch).toEqual([{ size: "S", qty: 2 }, { size: "L", qty: 1 }]);
  });
  it("allows zero parts, refuses all-zero and a foreign size", () => {
    const r = piecesFromRatio([{ size: "S", parts: 0 }, { size: "M", parts: 2 }], 10);
    expect(r.ok && r.patch).toEqual([{ size: "S", qty: 0 }, { size: "M", qty: 10 }]);
    expect(piecesFromRatio([{ size: "S", parts: 0 }], 10).ok).toBe(false);
    expect(piecesFromRatio([{ size: "XL", parts: 1 }], 10, ["S", "M"]).ok).toBe(false);
  });
});

describe("plan", () => {
  it("counts back from ex-factory across month and year ends", () => {
    expect(defaultPlan("2027-01-10")).toEqual({ cut: "2026-12-20", stitch: "2026-12-31", finish: "2027-01-03", pack: "2027-01-07", final: "2027-01-08", exFactory: "2027-01-10" });
  });
  it("lists unreal and out-of-order dates", () => {
    expect(planProblems(defaultPlan("2027-01-31"))).toEqual([]);
    expect(planProblems({ ...defaultPlan("2027-01-31"), cut: "2027-02-30" })).toHaveLength(1);
    expect(planProblems({ ...defaultPlan("2027-01-31"), stitch: "2026-01-01" })[0]).toContain("Cut cannot be after stitch");
    expect(planProblems({ ...defaultPlan("2027-01-31"), final: "2027-01-31" })).toEqual([]);
  });
});

describe("addStageReport", () => {
  const rep = (over = {}) => ({ stage: "cut" as const, on: "2026-12-12", in: 100, good: 95, rejected: 5, ...over });
  const apply = (o: ProductionOrder, r: ReturnType<typeof addStageReport>) => (r.ok ? { ...o, ...r.patch } : o);

  it("first report moves the order and the PO; later ones do not", () => {
    const o = order();
    const r1 = addStageReport(o, rep(), ctx(), TODAY);
    expect(r1.ok && r1.patch.movePoToInProduction).toBe(true);
    expect(r1.ok && r1.patch.status).toBe("in-production");
    const o2 = apply(o, r1);
    const r2 = addStageReport(o2, rep({ stage: "stitch", in: 50, good: 50, rejected: 0 }), ctx(), TODAY);
    expect(r2.ok && r2.patch.movePoToInProduction).toBe(false);
    expect(o2.reports).toHaveLength(1);
  });
  it("enforces quantities and dates", () => {
    expect(refused(addStageReport(order(), rep({ good: 96 }), ctx(), TODAY))).toContain("Good plus rejected");
    expect(addStageReport(order(), rep({ in: -1, good: 0, rejected: 0 }), ctx(), TODAY).ok).toBe(false);
    expect(addStageReport(order(), rep({ in: 1.5, good: 0, rejected: 0 }), ctx(), TODAY).ok).toBe(false);
    expect(addStageReport(order(), rep({ on: "2026-12-14" }), ctx(), TODAY).ok).toBe(false);
    expect(addStageReport(order(), rep({ on: "2026-02-30" }), ctx(), TODAY).ok).toBe(false);
    expect(addStageReport(order(), rep({ on: TODAY }), ctx(), TODAY).ok).toBe(true);
  });
  it("caps cutting at line qty with tolerance, summing reports", () => {
    expect(refused(addStageReport(order(), rep({ in: 101, good: 0, rejected: 0 }), ctx(), TODAY))).toContain("100 allowed");
    expect(addStageReport(order(), rep({ in: 102, good: 0, rejected: 0 }), ctx(), TODAY, 0.02).ok).toBe(true);
    const o = apply(order(), addStageReport(order(), rep({ in: 60, good: 60, rejected: 0 }), ctx(), TODAY));
    expect(addStageReport(o, rep({ in: 41, good: 0, rejected: 0 }), ctx(), TODAY).ok).toBe(false);
  });
  it("limits a stage to the previous stage's good pieces", () => {
    const o = apply(order(), addStageReport(order(), rep(), ctx(), TODAY));
    expect(addStageReport(o, rep({ stage: "stitch", in: 96, good: 0, rejected: 0 }), ctx(), TODAY).ok).toBe(false);
    expect(addStageReport(o, rep({ stage: "stitch", in: 95, good: 0, rejected: 0 }), ctx(), TODAY).ok).toBe(true);
    expect(addStageReport(order(), rep({ stage: "pack", in: 1, good: 0, rejected: 0 }), ctx(), TODAY).ok).toBe(false);
  });
  it("refuses after done and when closed, and needs the permission", () => {
    const o = apply(order(), addStageReport(order(), rep({ in: 50, good: 50, rejected: 0, done: true }), ctx(), TODAY));
    expect(refused(addStageReport(o, rep({ in: 1, good: 1, rejected: 0 }), ctx(), TODAY))).toContain("done");
    expect(addStageReport(order({ status: "closed" }), rep(), ctx(), TODAY).ok).toBe(false);
    expect(addStageReport(order(), rep(), ctx("designer"), TODAY).ok).toBe(false);
  });
  it("totals WIP by stage", () => {
    let o = order();
    o = apply(o, addStageReport(o, rep({ in: 60, good: 55, rejected: 5 }), ctx(), TODAY));
    o = apply(o, addStageReport(o, rep({ in: 40, good: 40, rejected: 0 }), ctx(), TODAY));
    expect(wipByStage(o).cut).toEqual({ in: 100, good: 95, rejected: 5 });
    expect(wipByStage(o).pack).toEqual({ in: 0, good: 0, rejected: 0 });
  });
});

describe("late stages", () => {
  const o = order({ plan: defaultPlan("2026-12-20") }); // cut 11-29, stitch 12-10, finish 12-13, pack 12-17
  it("lists stages past due and not done, plus ex-factory when open", () => {
    expect(lateStages(o, TODAY).map((l) => l.stage)).toEqual(["cut", "stitch"]);
    expect(lateStages(o, "2026-12-21").map((l) => l.stage)).toEqual(["cut", "stitch", "finish", "pack", "exFactory"]);
    expect(lateStages({ ...o, status: "closed" }, "2026-12-21")).toEqual([]);
    expect(recordStageLateReason({ ...o, status: "closed" }, "cut", { reason: "transport" }, ctx(), TODAY).ok).toBe(false);
    expect(lateStages(o, TODAY)[1]).toMatchObject({ due: "2026-12-10", daysLate: 3 });
  });
  it("skips a done stage", () => {
    const done = { ...o, reports: [{ stage: "cut" as const, on: "x", in: 1, good: 1, rejected: 0, done: true, note: "", by: "b", at: "a" }] };
    expect(lateStages(done, TODAY).map((l) => l.stage)).toEqual(["stitch"]);
  });
  it("records a reason only for a late stage", () => {
    expect(refused(recordStageLateReason(o, "pack", { reason: "transport" }, ctx(), TODAY))).toContain("not late");
    const r = recordStageLateReason(o, "stitch", { reason: "material-delay" }, ctx(), TODAY);
    expect(r.ok && r.patch.lateReasons.stitch).toMatchObject({ reason: "material-delay", by: "sourcing" });
  });
  it("needs a note for other and a listed reason", () => {
    expect(recordStageLateReason(o, "cut", { reason: "other" }, ctx(), TODAY).ok).toBe(false);
    expect(recordStageLateReason(o, "cut", { reason: "other", note: " rain " }, ctx(), TODAY).ok).toBe(true);
    expect(recordStageLateReason(o, "cut", { reason: "bogus" as never }, ctx(), TODAY).ok).toBe(false);
    expect(recordStageLateReason(o, "cut", { reason: "transport" }, ctx("designer"), TODAY).ok).toBe(false);
  });
});

describe("new finish date", () => {
  const o = order({ plan: defaultPlan("2026-12-28") });
  const revise = (exFactory: string, on = o) => reviseFinish(on, { exFactory, reason: "material-delay" }, ctx(), TODAY);
  const exLate = (on: ProductionOrder, day: string) => lateStages(on, day).find((l) => l.stage === "exFactory");

  it("decides ex-factory late by the date in force and leaves the plan alone", () => {
    const r = revise("2027-01-06");
    if (!r.ok) throw new Error(r.error);
    const next = { ...o, ...r.patch };
    expect(next.revisions).toEqual([{ exFactory: "2027-01-06", from: "2026-12-28", reason: "material-delay", by: "sourcing", at: ctx().at }]);
    expect([next.plan.exFactory, exFactoryNow(next), exFactoryNow(o)]).toEqual(["2026-12-28", "2027-01-06", "2026-12-28"]);
    expect(exLate(next, "2027-01-02")).toBeUndefined();
    expect(exLate(next, "2027-01-07")).toEqual({ stage: "exFactory", due: "2027-01-06", daysLate: 1 });
  });

  it("refuses yesterday, the same date, over 365 days, a missing reason and a closed order", () => {
    expect(refused(revise("2026-12-12"))).toContain("before today");
    expect(refused(revise("2026-12-28"))).toContain("already");
    expect(refused(revise("2027-12-29"))).toContain("365");
    expect(revise("2027-12-28").ok).toBe(true);
    expect(refused(reviseFinish(o, { exFactory: "2027-01-06", reason: undefined as never }, ctx(), TODAY))).toContain("reasons");
    expect(refused(revise("2027-01-06", { ...o, status: "closed" }))).toContain("closed");
  });
});
