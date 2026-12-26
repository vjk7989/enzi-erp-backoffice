import { describe, expect, it } from "vitest";
import { setPolicySource } from "../policy";
import { creditBalance, goodwillLeft, issue, issueGoodwill, nextGoodwillNumber, reverse, spend, type CreditEntry } from "./store-credit";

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

describe("goodwill credit", () => {
  const gw = (at: string, amount: number, ref: string): CreditEntry => ({ at, customerId: "c1", kind: "issue", amount, ref, goodwill: { reason: "Late", by: "Asha" } });
  const two = [gw("2026-12-01", 600, "GW-000001"), gw("2026-12-20", 300, "GW-000002")];
  const founder = { role: "founder", name: "Sujith" } as const;
  const give = (amount: number, reason = "Sorry", user: Parameters<typeof issueGoodwill>[2] = founder) =>
    issueGoodwill(two, { customerId: "c1", amount, reason, number: "GW-000003", today: "2026-12-26" }, user);

  it("counts 30 days, today included, and never credit from returns", () => {
    const all = [...two, iss(5000)];
    expect(goodwillLeft(all, "c1", "2026-12-26")).toBe(100);
    expect(goodwillLeft(all, "c1", "2026-12-30")).toBe(100);
    expect(goodwillLeft(all, "c1", "2026-12-31")).toBe(700);
    expect(goodwillLeft(all, "c2", "2026-12-26")).toBe(1000);
  });
  it("follows the policy at once and never goes below zero", () => {
    setPolicySource(() => ({ "selling.goodwillCap": 500 }));
    expect(goodwillLeft(two, "c1", "2026-12-26")).toBe(0);
    setPolicySource(() => ({}));
  });
  it("issues up to what is left", () => {
    expect(give(100, " Late parcel ")).toEqual({
      ok: true,
      entry: { at: "2026-12-26", customerId: "c1", kind: "issue", amount: 100, ref: "GW-000003", goodwill: { reason: "Late parcel", by: "Sujith" } },
    });
  });
  it("refuses with a sentence", () => {
    expect(give(100.01)).toEqual({ ok: false, error: "Only ₹100.00 goodwill can still be given to this customer in 30 days." });
    expect(give(50, "  ").ok).toBe(false);
    expect(give(0).ok).toBe(false);
    expect(give(50, "Sorry", { ...founder, role: "store" }).ok).toBe(false);
  });
  it("numbers after the highest GW reference", () => {
    expect(nextGoodwillNumber([iss(1)])).toBe("GW-000001");
    expect(nextGoodwillNumber([...two, iss(1)])).toBe("GW-000003");
  });
});
