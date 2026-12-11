import { describe, expect, it } from "vitest";
import { creditBalance, issue, reverse, spend, type CreditEntry } from "./store-credit";

const iss = (amount: number, ref = "CN-1"): CreditEntry => ({ at: "2026-12-11", customerId: "c1", kind: "issue", amount, ref });

describe("store credit", () => {
  it("issue then spend", () => {
    const l = [iss(1000)];
    const s = spend(l, "c1", 400.5, "ENZ-100245", "2026-12-12");
    expect(s.ok).toBe(true);
    expect(creditBalance([...l, ...(s.ok ? [s.entry] : [])], "c1")).toBe(599.5);
  });
  it("refuses overspend and bad amounts", () => {
    expect(spend([iss(100)], "c1", 100.01, "o", "2026-12-12").ok).toBe(false);
    expect(spend([], "c1", 1, "o", "2026-12-12").ok).toBe(false);
    expect(spend([iss(100)], "c1", 0, "o", "2026-12-12").ok).toBe(false);
    expect(issue("c1", -5, "CN-2", "2026-12-12").ok).toBe(false);
    expect(issue("c1", 10.123, "CN-2", "2026-12-12").ok).toBe(false);
  });
  it("reverse undoes an issue, not beyond what is open or unspent", () => {
    const l = [iss(100)];
    const r = reverse(l, "c1", 60, "CN-1", "2026-12-12");
    expect(r.ok).toBe(true);
    const l2 = [...l, ...(r.ok ? [r.entry] : [])];
    expect(creditBalance(l2, "c1")).toBe(40);
    expect(reverse(l2, "c1", 60, "CN-1", "2026-12-12").ok).toBe(false);
    const spent = [...l, { at: "2026-12-12", customerId: "c1", kind: "spend" as const, amount: 80, ref: "o" }];
    expect(reverse(spent, "c1", 50, "CN-1", "2026-12-12").ok).toBe(false);
  });
});

describe("store credit, other customers and bad numbers", () => {
  it("only counts the given customer", () => {
    const mixed = [iss(100), { ...iss(900, "CN-2"), customerId: "c2" }];
    expect(creditBalance(mixed, "c1")).toBe(100);
    expect(spend(mixed, "c1", 101, "o", "2026-12-12").ok).toBe(false);
  });
  it("refuses non-finite amounts", () => {
    for (const a of [NaN, Infinity, -Infinity]) {
      expect(issue("c1", a, "CN-3", "2026-12-12").ok).toBe(false);
      expect(spend([iss(100)], "c1", a, "o", "2026-12-12").ok).toBe(false);
    }
  });
});
