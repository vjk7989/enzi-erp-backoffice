import { supplierPerformance, type SupplierOrderLine } from "./supplier-performance";

const line = (over: Partial<SupplierOrderLine> = {}): SupplierOrderLine => ({
  dueDate: "2026-04-10",
  receivedAt: "2026-04-08",
  orderedQty: 100,
  receivedQty: 100,
  valueInr: 1000,
  ...over,
});

describe("supplierPerformance edges", () => {
  it("empty input: no orders, no percentages, no spend", () => {
    expect(supplierPerformance([])).toEqual({ orders: 0, onTimePct: null, shortPct: null, spendInr: 0 });
  });

  it("all late: on time is 0, not null", () => {
    const r = supplierPerformance([line({ receivedAt: "2026-04-11" }), line({ receivedAt: "2026-05-01" })]);
    expect(r.onTimePct).toBe(0);
    expect(r.shortPct).toBe(0);
  });

  it("received exactly on the due date is on time; one day after is late", () => {
    expect(supplierPerformance([line({ receivedAt: "2026-04-10" })]).onTimePct).toBe(100);
    expect(supplierPerformance([line({ receivedAt: "2026-04-11" })]).onTimePct).toBe(0);
  });

  it("a partial receipt before the due date is not on time and counts as short", () => {
    const r = supplierPerformance([line({ receivedQty: 90 })]);
    expect(r.onTimePct).toBe(0);
    expect(r.shortPct).toBe(10);
  });

  it("receiving more than ordered is on time and never makes short negative", () => {
    const r = supplierPerformance([line({ receivedQty: 130 }), line({ orderedQty: 100, receivedQty: 50 })]);
    expect(r.onTimePct).toBe(50);
    // 50 short of 200 ordered; the 30 extra on the first line must not offset it.
    expect(r.shortPct).toBe(25);
  });

  it("nothing received yet (receivedAt null) is not on time and fully short", () => {
    const r = supplierPerformance([line({ receivedAt: null, receivedQty: 0 })]);
    expect(r).toMatchObject({ orders: 1, onTimePct: 0, shortPct: 100 });
  });

  it("receivedAt null with a full quantity is still not on time", () => {
    expect(supplierPerformance([line({ receivedAt: null })]).onTimePct).toBe(0);
  });

  it("zero value lines add no spend; zero ordered quantity gives a null short share", () => {
    const r = supplierPerformance([line({ valueInr: 0, orderedQty: 0, receivedQty: 0 })]);
    expect(r.spendInr).toBe(0);
    expect(r.shortPct).toBeNull();
    expect(r.orders).toBe(1);
  });

  it("rounds percentages to one decimal place", () => {
    const thirds = supplierPerformance([line(), line({ receivedAt: "2026-05-01" }), line({ receivedAt: "2026-05-01" })]);
    expect(thirds.onTimePct).toBe(33.3);
    const twoThirds = supplierPerformance([line(), line(), line({ receivedAt: null })]);
    expect(twoThirds.onTimePct).toBe(66.7);
    const sixth = supplierPerformance([line({ orderedQty: 6, receivedQty: 5 })]);
    expect(sixth.shortPct).toBe(16.7);
  });

  it("percentages stay within 0 to 100", () => {
    const r = supplierPerformance([line({ receivedQty: 1000 }), line({ receivedQty: 0, receivedAt: null })]);
    for (const v of [r.onTimePct, r.shortPct]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
  });

  it("sums spend across lines with fractional rupees", () => {
    expect(supplierPerformance([line({ valueInr: 0.1 }), line({ valueInr: 0.2 })]).spendInr).toBeCloseTo(0.3, 10);
  });

  it("does not mutate the input", () => {
    const input = Object.freeze([Object.freeze(line())]);
    expect(() => supplierPerformance(input)).not.toThrow();
  });
});
