// E19.1 edges for wipOf, stuckOrders and idleDaysProblem (spec §2.1 R1-R3, §2.3 R10-R11, E19.1 AC 1, 2, 4, 6).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { SkuCost } from "../finance/valuation";
import type { JobberBill } from "../procurement/jobber-bill";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { defaultPlan, type ProductionOrder } from "./order";
import { idleDaysProblem, stuckOrders, wipOf, type Wip } from "./wip";

const SENTENCE = "Enter the days as a whole number, 1 or more.";
const cost = (avgMinor: number, qty = 10): SkuCost => ({ qty, valueMinor: avgMinor * qty, avgMinor, standard: false });

const base: ProductionOrder = {
  id: "o1", createdAt: "t", updatedAt: "t", number: "PRD-000009", poId: "p", poLineId: "l", styleId: "s", colourCode: "c", techPackId: "t", techPackVersion: 1,
  fabricBy: "enzi", sizeRatio: [{ size: "M", qty: 100 }], plan: defaultPlan("2026-12-30"), reports: [], lateReasons: {}, status: "in-production",
  history: [{ at: "2026-12-01T10:00:00.000Z", by: "a", text: "raised" }, { at: "2026-12-03T10:00:00.000Z", by: "a", text: "moved" }],
};
const report = (stage: string, on: string, inQty: number, good: number, rejected: number) => ({ stage, on, in: inQty, good, rejected, note: "", by: "a", at: "t" });
const issue = (id: string, at: string, lines: { materialId: string; qty: number }[]) => ({ id, lines, by: "a", at });
const po2 = {
  components: [
    { materialId: "fab", qtyPerUnit: 1, uom: "kg" as const },
    { materialId: "lbl", qtyPerUnit: 1, uom: "pcs" as const },
  ],
  issues: [issue("i1", "2026-12-02T09:00:00.000Z", [{ materialId: "fab", qty: 10 }, { materialId: "lbl", qty: 100 }])],
};
const line = (stage: string, qty: number, rate: number, orderId = "o1") => ({ orderId, orderNumber: "PRD-000009", jobId: "j", challan: "JWC-000001", stage, qty, rate });
const bill = (status: JobberBill["status"], lines: ReturnType<typeof line>[]): Pick<JobberBill, "status" | "lines"> => ({ status, lines });
const run = (over: Partial<Parameters<typeof wipOf>[0]> = {}) => wipOf({ order: base, po: po2, receivedQty: 0, bills: [], averages: {}, today: "2026-12-10", ...over });

const numbersOf = (w: Wip): number[] => [
  w.materialMinor, w.labourMinor, w.totalMinor, w.piecesInWork, w.daysIdle,
  ...w.materials.flatMap((m) => [m.qty, m.valueMinor ?? 1]),
  ...w.stages.flatMap((s) => [s.in, s.good, s.rejected, s.inStage, s.waiting, s.labourMinor]),
];

describe("R1 material WIP: issued qty at the moving average", () => {
  it("no average: the material is listed unvalued and the total keeps only the valued one", () => {
    const w = run({ averages: { fab: cost(31_200) } });
    expect(w.materials).toEqual([
      { materialId: "fab", qty: 10, valueMinor: 312_000 },
      { materialId: "lbl", qty: 100, valueMinor: null },
    ]);
    expect(w).toMatchObject({ unvalued: ["lbl"], materialMinor: 312_000, totalMinor: 312_000 });
  });

  it("an average entry with nothing in it (qty 0, avg 0, not standard) counts as no cost", () => {
    const w = run({ averages: { fab: { qty: 0, valueMinor: 0, avgMinor: 0, standard: false } } });
    expect(w.unvalued).toEqual(["fab", "lbl"]);
    expect(w.materialMinor).toBe(0);
  });

  it("issues across several hand-overs add up per material", () => {
    const po = { ...po2, issues: [...po2.issues, issue("i2", "2026-12-04T09:00:00.000Z", [{ materialId: "fab", qty: 2.5 }])] };
    const w = run({ po, averages: { fab: cost(10_000), lbl: cost(150) } });
    expect(w.materials).toEqual([
      { materialId: "fab", qty: 12.5, valueMinor: 125_000 },
      { materialId: "lbl", qty: 100, valueMinor: 15_000 },
    ]);
    expect(w).toMatchObject({ unvalued: [], materialMinor: 140_000, totalMinor: 140_000 });
  });
});

describe("R2 labour WIP: approved bills only, this order only, per stage", () => {
  it("a recorded bill is ignored even when it is the only one", () => {
    const w = run({ bills: [bill("recorded", [line("cut", 100, 5)])] });
    expect(w.labourMinor).toBe(0);
    expect(w.stages.every((s) => s.labourMinor === 0)).toBe(true);
  });

  it("one approved bill with lines for two orders and two stages: only this order's lines, split by stage", () => {
    const w = run({ bills: [bill("approved", [line("cut", 100, 2), line("stitch", 90, 6.5), line("stitch", 500, 9, "o2")])], averages: { fab: cost(1_000) } });
    expect(w.stages.map((s) => [s.name, s.labourMinor])).toEqual([["cut", 20_000], ["stitch", 58_500], ["finish", 0], ["pack", 0]]);
    expect(w.labourMinor).toBe(78_500);
    expect(w.totalMinor).toBe(w.materialMinor + w.labourMinor);
    expect(w.totalMinor).toBe(10_000 + 78_500);
  });
});

describe("R3 pieces and stages", () => {
  it("no reports: Not started, every stage zero", () => {
    const w = run();
    expect(w.atStage).toBe("Not started");
    expect(w.piecesInWork).toBe(0);
    expect(w.stages.map((s) => s.label)).toEqual(["Cut", "Stitch", "Finish", "Pack"]);
  });

  it("At stage follows the stage list, not the report date: a late cut report keeps it at Stitch", () => {
    const reports = [report("stitch", "2026-12-05", 50, 50, 0), report("cut", "2026-12-09", 20, 20, 0)];
    expect(run({ order: { ...base, reports } }).atStage).toBe("Stitch");
  });

  it("pieces in work = first-stage in - all rejected (lost included) - received; waiting = good - next in", () => {
    const reports = [
      report("cut", "2026-12-04", 100, 95, 5),
      report("stitch", "2026-12-05", 60, 50, 3),
      report("stitch", "2026-12-06", 7, 0, 7), // pieces lost at a jobber are a rejected report
      report("finish", "2026-12-07", 40, 40, 0),
      report("pack", "2026-12-08", 30, 30, 0),
    ];
    const w = run({ order: { ...base, reports }, receivedQty: 12 });
    expect(w.piecesInWork).toBe(100 - 15 - 12);
    expect(w.stages.map((s) => [s.name, s.in, s.good, s.rejected, s.inStage, s.waiting])).toEqual([
      ["cut", 100, 95, 5, 0, 95 - 67],
      ["stitch", 67, 50, 10, 7, 10],
      ["finish", 40, 40, 0, 0, 10],
      ["pack", 30, 30, 0, 0, 18],
    ]);
    expect(w.atStage).toBe("Pack");
  });

  it("a custom stage list on the order is used for the stages and the first-stage in", () => {
    const order = { ...base, stages: [{ name: "knit", mode: "in-house" as const }, { name: "wash", mode: "in-house" as const }], reports: [report("knit", "2026-12-05", 40, 38, 2)] };
    const w = run({ order });
    expect(w.stages.map((s) => [s.name, s.label, s.waiting])).toEqual([["knit", "Knit", 38], ["wash", "Wash", 0]]);
    expect(w).toMatchObject({ piecesInWork: 38, atStage: "Knit" });
  });

  it("-0 never shows: a fully received order has only plain zeros", () => {
    const reports = [report("cut", "2026-12-04", 10, 10, 0), report("stitch", "2026-12-04", 10, 10, 0), report("finish", "2026-12-04", 10, 10, 0), report("pack", "2026-12-04", 10, 10, 0)];
    const w = run({ order: { ...base, reports }, receivedQty: 10, po: { components: [], issues: [] } });
    expect(w.piecesInWork).toBe(0);
    for (const v of numbersOf(w)) expect(Object.is(v, -0)).toBe(false);
    for (const v of numbersOf(run())) expect(Object.is(v, -0)).toBe(false);
  });
});

describe("R10 last activity and days idle", () => {
  it("the latest of report, job sent, job receipt, PO issue day and posted receipt wins", () => {
    const job = { id: "j", challan: "JWC-000001", stage: "stitch", jobberId: "x", sentOn: "2026-12-05", qty: 5, rate: 6, receipts: [{ on: "2026-12-07", good: 5, rejected: 0, by: "a", at: "t" }], by: "a", at: "t" };
    const order = { ...base, reports: [report("cut", "2026-12-04", 5, 5, 0)], jobs: [job] };
    expect(run({ order })).toMatchObject({ lastActivity: "2026-12-07", daysIdle: 3 });
    expect(run({ order: { ...order, jobs: [{ ...job, receipts: [] }] } }).lastActivity).toBe("2026-12-05");
    expect(run({ order, receiptDays: ["2026-12-08"] }).lastActivity).toBe("2026-12-08");
    const po = { ...po2, issues: [issue("i9", "2026-12-09T23:30:00.000Z", [{ materialId: "fab", qty: 1 }])] };
    expect(run({ order, po })).toMatchObject({ lastActivity: "2026-12-09", daysIdle: 1 });
  });

  it("with no activity at all, the first history day counts (not the latest)", () => {
    expect(run({ po: { components: [], issues: [] } })).toMatchObject({ lastActivity: "2026-12-01", daysIdle: 9 });
  });

  it("activity today is 0 days idle", () => {
    expect(run({ receiptDays: ["2026-12-10"] }).daysIdle).toBe(0);
  });
});

describe("R11 stuckOrders", () => {
  const rows = [{ id: "a", daysIdle: 29 }, { id: "b", daysIdle: 30 }, { id: "c", daysIdle: 31 }, { id: "d", daysIdle: 0 }];

  it("both sides of the limit: 29 out, 30 and 31 in, most idle first", () => {
    expect(stuckOrders(rows, 30).map((r) => r.id)).toEqual(["c", "b"]);
  });

  it("does not reorder or change the rows it was given; an empty list gives an empty list", () => {
    const copy = rows.map((r) => ({ ...r }));
    stuckOrders(rows, 1);
    expect(rows).toEqual(copy);
    expect(stuckOrders([], 30)).toEqual([]);
  });
});

describe("R11 idleDaysProblem", () => {
  it.each(["0", "abc", "1.5", " ", "-1", "1,000", "3 days"])("refuses %j with the R11 sentence", (t) => {
    expect(idleDaysProblem(t)).toBe(SENTENCE);
  });

  it.each(["1", "2", "30", " 10\t"])("accepts %j", (t) => {
    expect(idleDaysProblem(t)).toBeUndefined();
  });
});

// §2.1 / §2.3 seed figures the developer's own test does not pin (AC 4).
describe("seed figures for PRD-000002 and PRD-000003 (today 2026-12-19)", () => {
  const seed = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../../../apps/web/src/data/seed/${f}.json`, import.meta.url), "utf8"));
  const orders = seed<ProductionOrder[]>("making/production-orders");
  const pos = seed<PurchaseOrder[]>("buying/purchase-orders");
  const receipts = seed<{ poId: string; status: string; receivedOn: string }[]>("buying/receipts");
  const figures = (number: string) => {
    const order = orders.find((o) => o.number === number)!;
    const po = pos.find((p) => p.id === order.poId)!;
    return wipOf({
      order, po, receivedQty: po.lines.find((l) => l.id === order.poLineId)!.receivedQty, bills: [], averages: {}, today: "2026-12-19",
      receiptDays: receipts.filter((r) => r.poId === po.id && r.status === "posted").map((r) => r.receivedOn),
    });
  };

  it("PRD-000002: 200 kg try-charcoal and 800 drawcord, no cost; last activity 11 Dec", () => {
    const w = figures("PRD-000002");
    expect(w.materials).toEqual([
      { materialId: "mat-try-charcoal", qty: 200, valueMinor: null },
      { materialId: "mat-drw-cot-140", qty: 800, valueMinor: null },
    ]);
    expect(w).toMatchObject({ materialMinor: 0, labourMinor: 0, totalMinor: 0, lastActivity: "2026-12-11" });
  });

  it("PRD-000003: 270 kg try-charcoal and 600 drawcord, both No cost yet, material 0", () => {
    const w = figures("PRD-000003");
    expect(w.materials.map((m) => [m.materialId, m.qty, m.valueMinor])).toEqual([
      ["mat-try-charcoal", 270, null],
      ["mat-drw-cot-140", 600, null],
    ]);
    expect(w).toMatchObject({ materialMinor: 0, totalMinor: 0, unvalued: ["mat-try-charcoal", "mat-drw-cot-140"] });
  });
});
