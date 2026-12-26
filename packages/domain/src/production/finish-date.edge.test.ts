// E34.4 edges: a new finish date for production (R6, R7, ADR-251). Plan 28 Dec 2026, today 13 Dec 2026.
import { describe, expect, it } from "vitest";

import type { Actor } from "../procurement/requisition";
import { ProductionOrderSchema, defaultPlan, exFactoryNow, lateStages, reviseFinish, type ProductionOrder } from "./order";
import { factoryScorecard } from "./scorecard";

const TODAY = "2026-12-13";
const FIRST = "2026-12-28";
const ctx = (role: Actor["role"] = "sourcing", at = "2026-12-13T10:00:00.000Z") => ({ user: { id: `u-${role}`, name: "Aditi Rao", role }, at });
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
  plan: defaultPlan(FIRST),
  reports: [],
  lateReasons: {},
  status: "in-production",
  history: [{ at: "2026-12-01T10:00:00.000Z", by: "Aditi Rao", text: "Planned." }],
  ...over,
});
type Input = Parameters<typeof reviseFinish>[1];
const revise = (o: ProductionOrder, exFactory: string, over: Partial<Input> = {}, today = TODAY, c = ctx()) =>
  reviseFinish(o, { exFactory, reason: "material-delay", ...over }, c, today);
const taken = (o: ProductionOrder, exFactory: string, over: Partial<Input> = {}, today = TODAY): ProductionOrder => {
  const r = revise(o, exFactory, over, today);
  if (!r.ok) throw new Error(r.error);
  return { ...o, ...r.patch };
};
const error = (r: ReturnType<typeof reviseFinish>) => (r.ok ? "accepted" : r.error);
const exLate = (o: ProductionOrder, day: string) => lateStages(o, day).find((l) => l.stage === "exFactory");
const revised = (...dates: string[]) => dates.reduce((o, d) => taken(o, d), order());

describe("edge: several revisions", () => {
  it("a second and third keep the first date, chain `from`, and add one history line each", () => {
    const start = order();
    const copy = structuredClone(start);
    const o = taken(taken(taken(start, "2027-01-06"), "2027-01-20", { reason: "transport" }), "2027-01-10", { reason: "other", note: "  Dye lot redone  " });
    expect(o.revisions!.map((r) => [r.from, r.exFactory, r.reason, r.note])).toEqual([
      [FIRST, "2027-01-06", "material-delay", undefined],
      ["2027-01-06", "2027-01-20", "transport", undefined],
      ["2027-01-20", "2027-01-10", "other", "Dye lot redone"],
    ]);
    expect(o.revisions![2]).toMatchObject({ by: "Aditi Rao", at: ctx().at });
    expect([exFactoryNow(o), o.plan]).toEqual(["2027-01-10", start.plan]);
    expect(o.history).toHaveLength(4);
    expect(o.history[0]).toEqual(start.history[0]);
    expect(o.history.at(-1)!.text).toContain("New finish date 2027-01-10, was 2027-01-20: Other (Dye lot redone)");
    expect(start).toEqual(copy);
    expect(ProductionOrderSchema.parse(o).revisions).toEqual(o.revisions);
  });

  it("compares with the date in force: that date is refused, the first date can be taken back", () => {
    const o = revised("2027-01-06");
    expect(error(revise(o, "2027-01-06"))).toBe("That is already the finish date.");
    const back = taken(o, FIRST);
    expect(exFactoryNow(back)).toBe(FIRST);
    expect(back.revisions).toHaveLength(2);
  });
});

describe("edge: which dates are taken (R6)", () => {
  it("can move earlier, down to today; yesterday is refused", () => {
    expect(exFactoryNow(taken(order(), "2026-12-20"))).toBe("2026-12-20");
    expect(exFactoryNow(taken(order(), TODAY))).toBe(TODAY);
    expect(error(revise(order(), "2026-12-12"))).toBe("The new finish date cannot be before today.");
  });

  it.each([
    ["28 Dec 2026", FIRST, "2027-12-28", "2027-12-29"],
    ["1 Mar 2027, over a leap day", "2027-03-01", "2028-02-29", "2028-03-01"],
  ])("365 days after the first date (%s) is taken and 366 refused, whatever is in force", (_n, first, last, over) => {
    const o = order({ plan: defaultPlan(first) });
    const later = taken(o, "2027-06-01");
    for (const x of [o, later]) {
      expect(exFactoryNow(taken(x, last))).toBe(last);
      expect(error(revise(x, over))).toContain("365 days after the first one");
    }
  });

  it.each(["2027-02-30", "2027-02-29", "2027-13-01", "2027-1-6", "06/01/2027", ""])("refuses %j, not a real date, without throwing", (bad) => {
    expect(error(revise(order(), bad))).toContain("real date");
  });
});

describe("edge: reason, status and right", () => {
  it.each([undefined, "", "   "])("Other with note %j is refused; a blank note on a listed reason is dropped", (note) => {
    expect(error(revise(order(), "2027-01-06", { reason: "other", note }))).toBe("Say what the reason is when you choose Other.");
    const r = taken(order(), "2027-01-06", { note }).revisions![0]!;
    expect("note" in r).toBe(false);
  });

  it("a closed order is refused, and so is anyone without production.manage", () => {
    expect(error(revise(order({ status: "closed" }), "2027-01-06"))).toContain("closed");
    for (const role of ["designer", "qc", "auditor"] as const) expect(revise(order(), "2027-01-06", {}, TODAY, ctx(role)).ok, role).toBe(false);
    expect(revise(order(), "2027-01-06", {}, TODAY, ctx("founder")).ok).toBe(true);
  });
});

describe("edge: late and the scorecard (R7)", () => {
  it("is late the day after the date in force, not on the day, whether moved later or earlier", () => {
    const later = revised("2027-01-20", "2027-01-06");
    expect(["2026-12-29", "2027-01-02", "2027-01-06"].map((d) => exLate(later, d))).toEqual([undefined, undefined, undefined]);
    expect(exLate(later, "2027-01-07")).toEqual({ stage: "exFactory", due: "2027-01-06", daysLate: 1 });
    const earlier = revised("2026-12-20");
    expect(exLate(earlier, "2026-12-20")).toBeUndefined();
    expect(exLate(earlier, "2026-12-21")).toEqual({ stage: "exFactory", due: "2026-12-20", daysLate: 1 });
  });

  it("leaves the other stages on their planned dates", () => {
    const stages = (o: ProductionOrder) => lateStages(o, "2027-01-02").filter((l) => l.stage !== "exFactory");
    expect(stages(order()).map((l) => l.stage)).toEqual(["cut", "stitch", "finish", "pack"]);
    expect(stages(revised("2027-06-01"))).toEqual(stages(order()));
  });

  it("the scorecard measures the first date: packed 5 Jan is 8 days late though 6 Jan was in force", () => {
    const pack = { stage: "pack", on: "2027-01-05", in: 100, good: 100, rejected: 0, done: true, note: "", by: "u", at: "t" } as ProductionOrder["reports"][number];
    const row = (o: ProductionOrder, today: string) =>
      factoryScorecard({ suppliers: [{ id: "s1", name: "Kavya" }], purchaseOrders: [{ id: "po1", supplierId: "s1" }], productionOrders: [o], inspections: [], today })[0];
    expect(row({ ...revised("2027-01-06"), reports: [pack] }, "2027-01-08")).toMatchObject({ onTimePct: 0, avgDaysLate: 8 });
    // Not packed yet: past the first date already counts late.
    expect(row(revised("2027-01-06"), "2027-01-02")).toMatchObject({ onTimePct: 0, avgDaysLate: 5 });
  });

  it("an order stored before this story still loads, gains no field and is late by its plan", () => {
    const old = ProductionOrderSchema.parse(JSON.parse(JSON.stringify(order())));
    expect("revisions" in old).toBe(false);
    for (const o of [old, { ...old, revisions: [] }]) {
      expect(exFactoryNow(o)).toBe(FIRST);
      expect(exLate(o, FIRST)).toBeUndefined();
      expect(exLate(o, "2026-12-29")).toEqual({ stage: "exFactory", due: FIRST, daysLate: 1 });
    }
  });
});
