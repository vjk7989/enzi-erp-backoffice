import { describe, expect, it } from "vitest";
import { supplierPerformance, type SupplierOrderLine } from "./supplier-performance";

const line = (o: Partial<SupplierOrderLine> = {}): SupplierOrderLine => ({
  dueDate: "2026-03-10", receivedAt: "2026-03-09", orderedQty: 100, receivedQty: 100, valueInr: 1000, ...o,
});

describe("supplierPerformance", () => {
  it("has no percentages and zero spend for an empty list", () => {
    expect(supplierPerformance([])).toEqual({ orders: 0, onTimePct: null, shortPct: null, spendInr: 0 });
  });
  it("gives 100% on time and 0% short when everything arrived early", () => {
    expect(supplierPerformance([line(), line({ receivedAt: "2026-03-10" })])).toMatchObject({ onTimePct: 100, shortPct: 0, spendInr: 2000 });
  });
  it("counts late, unreceived and short lines as not on time", () => {
    const r = supplierPerformance([line(), line({ receivedAt: "2026-03-11" }), line({ receivedAt: null, receivedQty: 0 }), line({ receivedQty: 90 })]);
    expect(r.onTimePct).toBe(25);
    expect(r.orders).toBe(4);
  });
  it("measures short as a share of ordered quantity", () => {
    expect(supplierPerformance([line({ receivedQty: 80 }), line()]).shortPct).toBe(10);
  });
  it("does not count over-receipt as negative short", () => {
    expect(supplierPerformance([line({ receivedQty: 120 })]).shortPct).toBe(0);
  });
  it("has null short when nothing was ordered", () => {
    expect(supplierPerformance([line({ orderedQty: 0, receivedQty: 0 })]).shortPct).toBeNull();
  });
});
