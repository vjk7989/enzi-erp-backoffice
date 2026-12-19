import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { averageCosts, type CostEvent } from "../finance/valuation";
import type { JobberBill } from "../procurement/jobber-bill";
import type { PurchaseOrder } from "../procurement/purchase-order";
import { defaultPlan, type ProductionOrder } from "./order";
import { idleDaysProblem, stuckOrders, wipOf } from "./wip";

const seed = <T>(f: string): T => JSON.parse(readFileSync(new URL(`../../../../apps/web/src/data/seed/${f}.json`, import.meta.url), "utf8"));
const orders = seed<ProductionOrder[]>("making/production-orders");
const pos = seed<PurchaseOrder[]>("buying/purchase-orders");
const receipts = seed<{ number: string; poId: string; status: string; receivedOn: string; lines: { materialId: string; qty: number }[] }[]>("buying/receipts");
const TODAY = "2026-12-19";

// GRN-000001 (posted) at the rate of its PO line gives the only seeded average.
const grn1 = receipts.find((r) => r.number === "GRN-000001")!;
const grnPo = pos.find((p) => p.id === grn1.poId)!;
const events: CostEvent[] = grn1.lines.map((l, seq) => ({
  kind: "receipt",
  companyId: grnPo.companyId,
  skuId: l.materialId,
  date: grn1.receivedOn,
  seq,
  qty: l.qty,
  valueMinor: Math.round(l.qty * grnPo.lines.find((x) => x.materialId === l.materialId)!.rate * 100),
}));
const avg = averageCosts(events, { companyId: "co-in", asOf: TODAY });
const averages = avg.ok ? avg.patch.costs : {};

const figures = (n: number) => {
  const order = orders[n - 1]!;
  const po = pos.find((p) => p.id === order.poId)!;
  return wipOf({
    order,
    po,
    receivedQty: po.lines.find((l) => l.id === order.poLineId)!.receivedQty,
    bills: [],
    averages,
    today: TODAY,
    receiptDays: receipts.filter((r) => r.poId === po.id && r.status === "posted").map((r) => r.receivedOn),
  });
};

describe("wipOf on the seed (today 2026-12-19)", () => {
  it("PRD-000001: material 18,720.00, no cost for the label, 482 pieces, at Stitch", () => {
    const w = figures(1);
    expect(w.materials).toEqual([
      { materialId: "mat-jer-ember", qty: 60, valueMinor: 1_872_000 },
      { materialId: "mat-lbl-wov-main", qty: 500, valueMinor: null },
    ]);
    expect(w).toMatchObject({ materialMinor: 1_872_000, labourMinor: 0, totalMinor: 1_872_000, unvalued: ["mat-lbl-wov-main"], piecesInWork: 482, atStage: "Stitch", lastActivity: "2026-12-11", daysIdle: 8 });
    expect(w.stages.map((s) => [s.name, s.in, s.good, s.rejected, s.inStage, s.waiting])).toEqual([
      ["cut", 500, 492, 8, 0, 192],
      ["stitch", 300, 250, 10, 40, 250],
      ["finish", 0, 0, 0, 0, 0],
      ["pack", 0, 0, 0, 0, 0],
    ]);
  });

  it("PRD-000002: nothing costed, 750 pieces, idle 8 days", () => {
    expect(figures(2)).toMatchObject({ materialMinor: 0, unvalued: ["mat-try-charcoal", "mat-drw-cot-140"], piecesInWork: 750, daysIdle: 8 });
  });

  it("PRD-000003: 270 pieces; the receipt of 8 Dec is its last activity, 11 days", () => {
    expect(figures(3)).toMatchObject({ piecesInWork: 270, lastActivity: "2026-12-08", daysIdle: 11 });
  });

  it("stuck at 10 days is only PRD-000003; at 30 nobody", () => {
    const rows = [1, 2, 3].map((n) => ({ n, daysIdle: figures(n).daysIdle }));
    expect(stuckOrders(rows, 10).map((r) => r.n)).toEqual([3]);
    expect(stuckOrders(rows, 30)).toEqual([]);
  });
});

describe("wipOf edge cases", () => {
  const order: ProductionOrder = {
    id: "o1", createdAt: "t", updatedAt: "t", number: "PRD-000009", poId: "p", poLineId: "l", styleId: "s", colourCode: "c", techPackId: "t", techPackVersion: 1,
    fabricBy: "enzi", sizeRatio: [{ size: "M", qty: 10 }], plan: defaultPlan("2026-12-30"), reports: [], lateReasons: {}, status: "in-production",
    history: [{ at: "2026-12-01T10:00:00.000Z", by: "a", text: "x" }],
  };
  const po = { components: [{ materialId: "m1", qtyPerUnit: 1, uom: "kg" as const }], issues: [] };
  const bill = (status: JobberBill["status"], qty = 10, orderId = "o1"): Pick<JobberBill, "status" | "lines"> => ({
    status,
    lines: [{ orderId, orderNumber: "PRD-000009", jobId: "j", challan: "JWC-000001", stage: "stitch", qty, rate: 6.5 }],
  });
  const run = (over: Partial<Parameters<typeof wipOf>[0]> = {}) => wipOf({ order, po, receivedQty: 0, bills: [], averages: {}, today: "2026-12-10", ...over });

  it("an order with no reports is Not started, idle from its first history day", () => {
    expect(run()).toMatchObject({ atStage: "Not started", lastActivity: "2026-12-01", daysIdle: 9, piecesInWork: 0, materials: [] });
  });

  it("counts only approved bills of this order, per stage", () => {
    expect(run({ bills: [bill("recorded")] }).labourMinor).toBe(0);
    expect(run({ bills: [bill("approved", 10, "other")] }).labourMinor).toBe(0);
    const w = run({ bills: [bill("approved"), bill("recorded")] });
    expect(w.labourMinor).toBe(6500);
    expect(w.totalMinor).toBe(6500);
    expect(w.stages.find((s) => s.name === "stitch")!.labourMinor).toBe(6500);
  });

  it("an unvalued material leaves the total alone", () => {
    const w = run({ po: { ...po, issues: [{ id: "i", lines: [{ materialId: "m1", qty: 5 }], by: "a", at: "2026-12-05T09:00:00.000Z" }] } });
    expect(w).toMatchObject({ unvalued: ["m1"], materialMinor: 0, totalMinor: 0, lastActivity: "2026-12-05" });
    expect(w.materials).toEqual([{ materialId: "m1", qty: 5, valueMinor: null }]);
  });

  it("a stage with nothing never shows -0", () => {
    const w = run({ receivedQty: 0 });
    for (const s of w.stages) for (const v of [s.inStage, s.waiting]) expect(Object.is(v, -0)).toBe(false);
    expect(Object.is(w.piecesInWork, -0)).toBe(false);
  });

  it("last stage waiting is good less received", () => {
    const reports = [{ stage: "pack", on: "2026-12-09", in: 10, good: 9, rejected: 1, note: "", by: "a", at: "t" }];
    const w = run({ order: { ...order, reports }, receivedQty: 4 });
    expect(w.stages[3]).toMatchObject({ inStage: 0, waiting: 5 });
    expect(w).toMatchObject({ atStage: "Pack", lastActivity: "2026-12-09" });
  });
});

describe("stuckOrders and idleDaysProblem", () => {
  it("sorts most idle first and keeps the limit itself", () => {
    expect(stuckOrders([{ daysIdle: 5 }, { daysIdle: 30 }, { daysIdle: 45 }], 30).map((r) => r.daysIdle)).toEqual([45, 30]);
  });

  it("accepts whole numbers of 1 or more, with spaces", () => {
    expect(idleDaysProblem(" 30 ")).toBeUndefined();
    expect(idleDaysProblem("1")).toBeUndefined();
  });

  it.each(["", "0", "-3", "2.5", "abc", "1e3"])("refuses %j", (t) => {
    expect(idleDaysProblem(t)).toBe("Enter the days as a whole number, 1 or more.");
  });
});
