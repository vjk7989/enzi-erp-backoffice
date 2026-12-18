// E10.4 edges: QC pass rate, claims, lead-time variance and the display-only standing (R7-R8, ADR-162).
import { describe, expect, it } from "vitest";
import { claimPct, leadTimeLabel, leadTimeVarianceDays, qcPassPct, standing, type SupplierOrderLine } from "./supplier-performance";

const line = (dueDate: string, receivedAt: string | null, orderedQty = 10, receivedQty = 10): SupplierOrderLine => ({
  dueDate,
  receivedAt,
  orderedQty,
  receivedQty,
  valueInr: 100,
});

describe("edge: qcPassPct", () => {
  it("held counts as inspected but not passed; awaiting is left out of both sides", () => {
    expect(qcPassPct([{ qc: "passed", qty: 90 }, { qc: "held", qty: 10 }, { qc: "awaiting-inspection", qty: 900 }])).toBe(90);
  });
  it("all rejected is 0, not null (something was inspected)", () => {
    expect(qcPassPct([{ qc: "rejected", qty: 5 }])).toBe(0);
  });
  it("is null when only awaiting or zero-quantity lines exist", () => {
    expect(qcPassPct([{ qc: "awaiting-inspection", qty: 50 }, { qc: "passed", qty: 0 }])).toBeNull();
  });
});

describe("edge: claimPct", () => {
  it("is null when the order value is 0, even with a claim", () => expect(claimPct(500, 0)).toBeNull());
  it("no claims on a real order is 0, not null", () => expect(claimPct(0, 10_000)).toBe(0));
  it("rounds to one decimal: 1/3 is 33.3 and 2/3 is 66.7", () => {
    expect(claimPct(1, 3)).toBe(33.3);
    expect(claimPct(2, 3)).toBe(66.7);
  });
});

describe("edge: leadTimeVarianceDays and leadTimeLabel", () => {
  it("counts only fully received lines: a partly received late line is ignored", () => {
    expect(leadTimeVarianceDays([line("2026-12-01", "2026-12-04"), line("2026-12-01", "2026-12-31", 10, 9)])).toBe(3);
  });
  it("an over-received line counts as fully received", () => {
    expect(leadTimeVarianceDays([line("2026-12-01", "2026-11-29", 10, 12)])).toBe(-2);
  });
  it("crosses month and leap-day boundaries by calendar days", () => {
    expect(leadTimeVarianceDays([line("2026-02-28", "2026-03-01")])).toBe(1);
    expect(leadTimeVarianceDays([line("2028-02-28", "2028-03-01")])).toBe(2);
  });
  it("late and early that cancel out read 'On the day'; a tiny early average also rounds to 'On the day'", () => {
    expect(leadTimeLabel(leadTimeVarianceDays([line("2026-12-01", "2026-12-02"), line("2026-12-02", "2026-12-01")]))).toBe("On the day");
    const many = [line("2026-12-02", "2026-12-01"), ...Array.from({ length: 29 }, () => line("2026-12-01", "2026-12-01"))];
    expect(leadTimeLabel(leadTimeVarianceDays(many))).toBe("On the day");
  });
  it("signs the label: positive is late, negative is early, and 1 is singular", () => {
    expect(leadTimeLabel(1)).toBe("1 day late");
    expect(leadTimeLabel(-1)).toBe("1 day early");
    expect(leadTimeLabel(0.1)).toBe("0.1 days late");
    expect(leadTimeLabel(-13)).toBe("13 days early");
  });
});

describe("edge: standing boundaries (R8)", () => {
  const good = { orders: 3, onTimePct: 100, qcPassPct: 100, claimPct: 0 };
  it("on time: exactly 80 is Good, 79.9 is Watch", () => {
    expect(standing({ ...good, onTimePct: 80 }).standing).toBe("Good");
    expect(standing({ ...good, onTimePct: 79.9 })).toEqual({ standing: "Watch", reason: "On time in full is 79.9 %, below 80 %." });
  });
  it("QC pass: exactly 90 is Good, 89.9 is Watch", () => {
    expect(standing({ ...good, qcPassPct: 90 }).standing).toBe("Good");
    expect(standing({ ...good, qcPassPct: 89.9 })).toEqual({ standing: "Watch", reason: "QC pass rate is 89.9 %, below 90 %." });
  });
  it("claims: exactly 5 is Good, 5.1 is Watch", () => {
    expect(standing({ ...good, claimPct: 5 }).standing).toBe("Good");
    expect(standing({ ...good, claimPct: 5.1 })).toEqual({ standing: "Watch", reason: "Claims are 5.1 % of order value, above 5 %." });
  });
  it("orders: 0 and 2 are New even with failing measures, exactly 3 is judged", () => {
    expect(standing({ ...good, orders: 0, onTimePct: null, qcPassPct: null, claimPct: null }).standing).toBe("New");
    expect(standing({ ...good, orders: 2, claimPct: 50 }).standing).toBe("New");
    expect(standing({ ...good, orders: 3, claimPct: 50 }).standing).toBe("Watch");
  });
  it("a null measure never causes Watch, and the next failing measure gives the reason", () => {
    expect(standing({ ...good, onTimePct: null }).standing).toBe("Good");
    expect(standing({ ...good, onTimePct: null, qcPassPct: 50 }).reason).toBe("QC pass rate is 50 %, below 90 %.");
    expect(standing({ ...good, onTimePct: null, qcPassPct: null, claimPct: 9 }).reason).toBe("Claims are 9 % of order value, above 5 %.");
  });
  it("with every measure failing, the reason is on time first, then QC before claims", () => {
    expect(standing({ orders: 9, onTimePct: 10, qcPassPct: 10, claimPct: 90 }).reason).toBe("On time in full is 10 %, below 80 %.");
    expect(standing({ orders: 9, onTimePct: 100, qcPassPct: 10, claimPct: 90 }).reason).toBe("QC pass rate is 10 %, below 90 %.");
  });
});
