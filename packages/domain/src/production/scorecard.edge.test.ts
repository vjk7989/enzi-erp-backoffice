import { describe, expect, it } from "vitest";

import { factoryScorecard } from "./scorecard";
import type { Stage } from "./order";

type Input = Parameters<typeof factoryScorecard>[0];
type OrderIn = Input["productionOrders"][number];
type InspIn = Input["inspections"][number];
type Report = OrderIn["reports"][number];

const TODAY = "2026-12-13";

const rep = (stage: Stage, on: string, inn: number, rejected = 0, done = false): Report => ({
  stage, on, in: inn, good: inn - rejected, rejected, done, note: "", by: "u", at: "t",
});
const packed = (on: string): Report => rep("pack", on, 10, 0, true);
const order = (id: string, poId: string, exFactory: string, reports: Report[] = []): OrderIn => ({
  id,
  poId,
  plan: { cut: "2026-11-01", stitch: "2026-11-05", finish: "2026-11-10", pack: "2026-11-12", final: "2026-11-13", exFactory },
  reports,
  status: "in-production",
});
const insp = (id: string, productionOrderId: string | undefined, over: Partial<InspIn> = {}): InspIn => ({
  id, kind: "final", status: "passed", outcome: undefined, previousId: undefined, lotSize: 150, defects: [], productionOrderId, ...over,
});
const defect = (qty: number) => ({ class: "minor" as const, description: "", qty });

const base = {
  suppliers: [{ id: "s1", name: "Bravo" }, { id: "s2", name: "Alpha" }],
  purchaseOrders: [{ id: "p1", supplierId: "s1" }, { id: "p2", supplierId: "s2" }],
  today: TODAY,
};
const run = (productionOrders: OrderIn[], inspections: InspIn[] = [], over: Partial<Input> = {}) =>
  factoryScorecard({ ...base, productionOrders, inspections, ...over });
const rowOf = (rows: ReturnType<typeof factoryScorecard>, id: string) => rows.find((r) => r.supplierId === id);

describe("factoryScorecard edge: attribution", () => {
  it("returns no rows for empty inputs", () => {
    expect(factoryScorecard({ suppliers: [], purchaseOrders: [], productionOrders: [], inspections: [], today: TODAY })).toEqual([]);
  });

  it("gives a supplier with orders but no inspections or reports all-null metrics and 0 days late", () => {
    expect(run([order("o1", "p1", "2027-01-01")])).toEqual([
      { supplierId: "s1", orders: 1, onTimePct: null, firstPassPct: null, defectRate: null, reworkRate: null, rejectionPct: null, avgDaysLate: 0, lateActions: 0 },
    ]);
  });

  it("drops a production order whose PO is missing", () => {
    const rows = run([order("o1", "p-missing", "2026-12-01"), order("o2", "p1", "2026-12-01", [packed("2026-12-01")])]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ supplierId: "s1", orders: 1, onTimePct: 100 });
  });

  it("skips a PO supplier missing from the supplier list", () => {
    const rows = run([order("o1", "p9", "2026-12-01")], [], { purchaseOrders: [...base.purchaseOrders, { id: "p9", supplierId: "ghost" }] });
    expect(rows).toEqual([]);
  });

  it("counts several orders per supplier and keeps other suppliers' inspections out", () => {
    const rows = run(
      [order("o1", "p1", "2027-01-01"), order("o2", "p1", "2027-01-01"), order("o3", "p2", "2027-01-01")],
      [
        insp("a", "o3", { status: "failed", outcome: "rework", defects: [defect(4)] }),
        insp("b", "o1"),
        insp("x", undefined, { status: "failed", outcome: "rework", defects: [defect(9)] }),
        insp("y", "o-unknown", { status: "failed", outcome: "send-back" }),
      ],
    );
    expect(rowOf(rows, "s1")).toMatchObject({ orders: 2, firstPassPct: 100, defectRate: 0, reworkRate: 0 });
    expect(rowOf(rows, "s2")).toMatchObject({ orders: 1, firstPassPct: 0, defectRate: 20, reworkRate: 100 });
  });
});

describe("factoryScorecard edge: on time and days late", () => {
  it("counts pack done exactly on exFactory as on time", () => {
    expect(run([order("o1", "p1", "2026-12-01", [packed("2026-12-01")])])[0]).toMatchObject({ onTimePct: 100, avgDaysLate: 0 });
  });

  it("counts pack done 1 day after exFactory as late by 1", () => {
    expect(run([order("o1", "p1", "2026-12-01", [packed("2026-12-02")])])[0]).toMatchObject({ onTimePct: 0, avgDaysLate: 1 });
  });

  it("counts an early pack against a future exFactory as on time", () => {
    expect(run([order("o1", "p1", "2027-02-01", [packed("2026-12-10")])])[0]).toMatchObject({ onTimePct: 100 });
  });

  it("leaves out an unpacked order whose exFactory is today", () => {
    expect(run([order("o1", "p1", TODAY)])[0]).toMatchObject({ onTimePct: null, avgDaysLate: 0 });
  });

  it("counts an unpacked order whose exFactory was yesterday as late by 1 (today)", () => {
    expect(run([order("o1", "p1", "2026-12-12")])[0]).toMatchObject({ onTimePct: 0, avgDaysLate: 1 });
  });

  it("ignores pack reports not marked done", () => {
    const o = order("o1", "p1", "2026-12-01", [rep("pack", "2026-11-30", 10), rep("cut", "2026-11-01", 10, 0, true)]);
    expect(run([o])[0]).toMatchObject({ onTimePct: 0, avgDaysLate: 12 });
  });

  it("uses the latest done pack report when there are several", () => {
    const o = order("o1", "p1", "2026-12-02", [packed("2026-12-04"), packed("2026-12-01"), rep("pack", "2026-12-10", 5)]);
    expect(run([o])[0]).toMatchObject({ onTimePct: 0, avgDaysLate: 2 });
  });

  it("averages days late over late orders only, to 1 decimal", () => {
    const rows = run([
      order("o1", "p1", "2026-12-01", [packed("2026-12-02")]), // 1
      order("o2", "p1", "2026-12-01", [packed("2026-12-02")]), // 1
      order("o3", "p1", "2026-12-01", [packed("2026-12-03")]), // 2
      order("o4", "p1", "2026-12-01", [packed("2026-12-01")]), // on time
      order("o5", "p1", "2027-01-01"), // not due
    ]);
    expect(rows[0]).toMatchObject({ orders: 5, onTimePct: 25, avgDaysLate: 1.3 });
  });

  it("rounds 1/3 on time to 33.3 and 2/3 to 66.7", () => {
    const one = run([
      order("o1", "p1", "2026-12-01", [packed("2026-12-01")]),
      order("o2", "p1", "2026-12-01", [packed("2026-12-05")]),
      order("o3", "p1", "2026-12-01"),
    ]);
    expect(one[0]!.onTimePct).toBe(33.3);
    const two = run([
      order("o1", "p1", "2026-12-01", [packed("2026-12-01")]),
      order("o2", "p1", "2026-12-01", [packed("2026-11-20")]),
      order("o3", "p1", "2026-12-01"),
    ]);
    expect(two[0]!.onTimePct).toBe(66.7);
  });
});

describe("factoryScorecard edge: first pass and rework chains", () => {
  it("r1 failed then r2 passed is decided but not first pass", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [
      insp("a", "o1", { status: "failed", outcome: "rework" }),
      insp("b", "o1", { previousId: "a", status: "passed" }),
    ]);
    expect(rows[0]).toMatchObject({ firstPassPct: 0, reworkRate: 100 });
  });

  it("r1 failed send-back is decided, not first pass, and not rework", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [insp("a", "o1", { status: "failed", outcome: "send-back" })]);
    expect(rows[0]).toMatchObject({ firstPassPct: 0, reworkRate: 0 });
  });

  it("a chain whose latest round is planned is undecided for first pass but still a recorded rework chain", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [
      insp("a", "o1", { status: "failed", outcome: "rework" }),
      insp("b", "o1", { previousId: "a", status: "planned" }),
    ]);
    expect(rows[0]).toMatchObject({ firstPassPct: null, reworkRate: 100 });
  });

  it("a lone planned final is neither decided nor recorded", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [insp("a", "o1", { status: "planned", defects: [] })]);
    expect(rows[0]).toMatchObject({ firstPassPct: null, reworkRate: null, defectRate: null });
  });

  it("follows a three-round chain to its latest round", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [
      insp("c", "o1", { previousId: "b", status: "passed" }),
      insp("a", "o1", { status: "failed", outcome: "rework" }),
      insp("b", "o1", { previousId: "a", status: "failed", outcome: "rework" }),
      insp("d", "o1"),
    ]);
    // two chains: a->b->c (not first pass), d (first pass)
    expect(rows[0]).toMatchObject({ firstPassPct: 50, reworkRate: 50 });
  });

  it("counts only final inspections toward first pass, but every kind toward rework", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [
      insp("i1", "o1", { kind: "inline", status: "failed", outcome: "rework" }),
      insp("i2", "o1", { kind: "inline", previousId: "i1", status: "passed" }),
      insp("f1", "o1"),
      insp("f2", "o1", { status: "passed" }),
    ]);
    expect(rows[0]).toMatchObject({ firstPassPct: 100, reworkRate: 33.3 });
  });

  it("rounds first pass 1/3 to 33.3", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [
      insp("a", "o1"),
      insp("b", "o1", { status: "failed", outcome: "send-back" }),
      insp("c", "o1", { status: "failed", outcome: "send-back" }),
    ]);
    expect(rows[0]!.firstPassPct).toBe(33.3);
  });
});

describe("factoryScorecard edge: defect rate", () => {
  it("uses the lot as the sample when the lot is smaller than the AQL sample", () => {
    // lot 2 -> code A, n 3, capped at 2; 1 defect -> 50%
    const rows = run([order("o1", "p1", "2027-01-01")], [insp("a", "o1", { lotSize: 2, status: "failed", outcome: "rework", defects: [defect(1)] })]);
    expect(rows[0]!.defectRate).toBe(50);
  });

  it("sums defects and samples over recorded inspections of any kind, skipping planned ones", () => {
    const rows = run([order("o1", "p1", "2027-01-01")], [
      insp("a", "o1", { kind: "inline", lotSize: 150, defects: [defect(2), defect(1)] }), // n 20
      insp("b", "o1", { kind: "final", lotSize: 50, defects: [defect(1)] }), // n 13
      insp("c", "o1", { kind: "final", lotSize: 1200, status: "planned", defects: [defect(50)] }), // ignored
    ]);
    // 4 / 33 = 12.12 -> 12.1
    expect(rows[0]!.defectRate).toBe(12.1);
  });

  it("gives 0 (not null) when recorded inspections found no defects", () => {
    expect(run([order("o1", "p1", "2027-01-01")], [insp("a", "o1")])[0]!.defectRate).toBe(0);
  });
});

describe("factoryScorecard edge: rejection", () => {
  it("is null when nothing was cut in, even with later-stage rejections", () => {
    const o = order("o1", "p1", "2027-01-01", [rep("stitch", "2026-11-05", 10, 2)]);
    expect(run([o])[0]!.rejectionPct).toBeNull();
  });

  it("is null when the cut report has in 0", () => {
    const o = order("o1", "p1", "2027-01-01", [rep("cut", "2026-11-01", 0, 0)]);
    expect(run([o])[0]!.rejectionPct).toBeNull();
  });

  it("sums rejections over every stage and order against total cut in", () => {
    const rows = run([
      order("o1", "p1", "2027-01-01", [rep("cut", "2026-11-01", 100, 1), rep("finish", "2026-11-10", 99, 1), rep("pack", "2026-11-12", 98, 1)]),
      order("o2", "p1", "2027-01-01", [rep("cut", "2026-11-01", 200, 0), rep("stitch", "2026-11-05", 200, 1)]),
    ]);
    // 4 / 300 = 1.33 -> 1.3
    expect(rows[0]!.rejectionPct).toBe(1.3);
  });
});

describe("factoryScorecard edge: sorting and purity", () => {
  it("sorts by first pass ascending with 0 before 100 and nulls last", () => {
    const rows = run(
      [order("o1", "p1", "2027-01-01"), order("o2", "p2", "2027-01-01"), order("o3", "p3", "2027-01-01")],
      [insp("a", "o1"), insp("b", "o2", { status: "failed", outcome: "send-back" })],
      {
        suppliers: [{ id: "s3", name: "Aardvark" }, ...base.suppliers],
        purchaseOrders: [...base.purchaseOrders, { id: "p3", supplierId: "s3" }],
      },
    );
    expect(rows.map((r) => [r.supplierId, r.firstPassPct])).toEqual([["s2", 0], ["s1", 100], ["s3", null]]);
  });

  it("breaks ties by supplier name, regardless of input order, for equal values and for nulls", () => {
    const suppliers = [{ id: "z", name: "Zulu" }, { id: "m", name: "Mike" }, { id: "y", name: "Yankee" }, { id: "b", name: "Beta" }];
    const purchaseOrders = suppliers.map((s) => ({ id: `p-${s.id}`, supplierId: s.id }));
    const rows = run(
      suppliers.map((s) => order(`o-${s.id}`, `p-${s.id}`, "2027-01-01")),
      [insp("a", "o-z"), insp("b", "o-m")],
      { suppliers, purchaseOrders },
    );
    expect(rows.map((r) => r.supplierId)).toEqual(["m", "z", "b", "y"]);
  });

  it("does not mutate frozen inputs and returns the same result twice", () => {
    const freeze = <T>(x: T): T => {
      if (x && typeof x === "object") {
        for (const v of Object.values(x)) freeze(v);
        Object.freeze(x);
      }
      return x;
    };
    const input = freeze({
      ...base,
      productionOrders: [
        order("o1", "p1", "2026-12-01", [packed("2026-12-03"), rep("cut", "2026-11-01", 10, 1)]),
        order("o2", "p2", "2026-12-01", [packed("2026-12-01")]),
      ],
      inspections: [insp("a", "o1", { status: "failed", outcome: "rework", defects: [defect(1)] }), insp("b", "o1", { previousId: "a" }), insp("c", "o2")],
    });
    const copy = structuredClone(input);
    const first = factoryScorecard(input);
    expect(factoryScorecard(input)).toEqual(first);
    expect(input).toEqual(copy);
  });
});

describe("factoryScorecard edge: late actions (E32.7)", () => {
  it("counts open actions due before today for that supplier only, and changes no other figure", () => {
    const orders = [order("o1", "p1", "2026-12-01", [packed("2026-12-02")]), order("o2", "p2", "2027-01-01")];
    const inspections = [insp("i1", "o1", { status: "failed", outcome: "rework", defects: [defect(2)] })];
    const action = (supplierId: string, status: "open" | "done" | "closed", dueOn: string) => ({ supplierId, status, dueOn });
    const actions = [
      action("s1", "open", "2026-12-12"), // due yesterday
      action("s1", "open", "2026-11-30"),
      action("s1", "open", TODAY), // due today is not late
      action("s1", "done", "2026-12-01"),
      action("s1", "closed", "2026-12-01"),
      action("s2", "open", "2026-12-12"),
      action("s-unknown", "open", "2026-12-01"),
    ];
    const before = run(orders, inspections);
    const after = run(orders, inspections, { actions });
    expect(before.map((r) => r.lateActions)).toEqual([0, 0]);
    expect([rowOf(after, "s1")?.lateActions, rowOf(after, "s2")?.lateActions]).toEqual([2, 1]);
    expect(after.map((r) => ({ ...r, lateActions: 0 }))).toEqual(before);
  });
});
