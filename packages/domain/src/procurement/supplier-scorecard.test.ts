import { describe, expect, it } from "vitest";
import { claimPct, leadTimeLabel, leadTimeVarianceDays, qcPassPct, standing, type SupplierOrderLine } from "./supplier-performance";

const line = (dueDate: string, receivedAt: string | null, orderedQty = 10, receivedQty = 10): SupplierOrderLine => ({
  dueDate,
  receivedAt,
  orderedQty,
  receivedQty,
  valueInr: 100,
});

describe("qcPassPct", () => {
  it("leaves awaiting inspection out: 1000 / 1080 = 92.6", () => {
    expect(
      qcPassPct([
        { qc: "passed", qty: 1000 },
        { qc: "held", qty: 30 },
        { qc: "rejected", qty: 50 },
        { qc: "awaiting-inspection", qty: 200 },
      ]),
    ).toBe(92.6);
  });
  it("is null when nothing was inspected", () => {
    expect(qcPassPct([])).toBeNull();
    expect(qcPassPct([{ qc: "awaiting-inspection", qty: 5 }])).toBeNull();
  });
});

describe("claimPct", () => {
  it("12,000 of 4,00,000 is 3.0", () => expect(claimPct(12_000, 400_000)).toBe(3));
  it("is null when the order value is 0", () => expect(claimPct(0, 0)).toBeNull());
});

describe("leadTimeVarianceDays", () => {
  it("averages +2, 0 and -4 to -0.7", () => {
    expect(leadTimeVarianceDays([line("2026-12-01", "2026-12-03"), line("2026-12-01", "2026-12-01"), line("2026-12-05", "2026-12-01")])).toBe(-0.7);
  });
  it("is null when nothing is fully received", () => {
    expect(leadTimeVarianceDays([line("2026-12-01", "2026-12-03", 10, 4), line("2026-12-01", null, 10, 0)])).toBeNull();
    expect(leadTimeVarianceDays([])).toBeNull();
  });
  it("reads as late, early or on the day", () => {
    expect(leadTimeLabel(2.5)).toBe("2.5 days late");
    expect(leadTimeLabel(-0.7)).toBe("0.7 days early");
    expect(leadTimeLabel(0)).toBe("On the day");
    expect(leadTimeLabel(null)).toBe("–");
  });
});

describe("standing", () => {
  const base = { orders: 5, onTimePct: 90, qcPassPct: 100, claimPct: 1 };
  it("is Good when every target is met", () => {
    expect(standing(base)).toEqual({ standing: "Good", reason: "Meets every target." });
  });
  it("is Watch on the first failing measure", () => {
    expect(standing({ ...base, onTimePct: 70, qcPassPct: 95, claimPct: 0 })).toEqual({
      standing: "Watch",
      reason: "On time in full is 70 %, below 80 %.",
    });
    expect(standing({ ...base, qcPassPct: 85 }).reason).toBe("QC pass rate is 85 %, below 90 %.");
    expect(standing({ ...base, claimPct: 6.5 }).reason).toBe("Claims are 6.5 % of order value, above 5 %.");
  });
  it("is New below 3 orders, whatever the measures", () => {
    expect(standing({ ...base, orders: 2, onTimePct: 10 })).toEqual({ standing: "New", reason: "Fewer than 3 orders so far." });
  });
  it("never goes Watch on null measures", () => {
    expect(standing({ orders: 3, onTimePct: null, qcPassPct: null, claimPct: null }).standing).toBe("Good");
  });
  it("treats the thresholds as inclusive of the target", () => {
    expect(standing({ orders: 3, onTimePct: 80, qcPassPct: 90, claimPct: 5 }).standing).toBe("Good");
  });
});
