// S1.4.2: the domain subpaths resolve from apps/web.
import * as activity from "@enzi/domain/activity";
import * as contract from "@enzi/domain/procurement/contract";
import * as performance from "@enzi/domain/procurement/supplier-performance";

describe("@enzi/domain subpath exports from apps/web", () => {
  it("@enzi/domain/procurement/contract resolves with its functions", () => {
    expect(typeof contract.contractStatus).toBe("function");
    expect(typeof contract.renewalDraft).toBe("function");
    expect(contract.dayCount(60)).toBe("60 days");
  });

  it("@enzi/domain/activity resolves with the schema and sorter", () => {
    expect(typeof activity.newestFirst).toBe("function");
    expect(activity.ActivitySchema).toBeDefined();
    expect(activity.ATTENTION_KINDS).toContain("contract-expiring");
  });

  it("@enzi/domain/procurement/supplier-performance resolves", () => {
    expect(performance.supplierPerformance([])).toEqual({ orders: 0, onTimePct: null, shortPct: null, spendInr: 0 });
  });

  it("an unknown procurement subpath does not resolve", async () => {
    await expect(import(/* @vite-ignore */ ["@enzi/domain", "procurement", "no-such-entity"].join("/"))).rejects.toThrow();
  });
});
