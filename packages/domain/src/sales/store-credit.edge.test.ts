import { describe, expect, it } from "vitest";
import { creditBalance, issue, reverse, spend, type CreditEntry } from "./store-credit";

const c = (kind: CreditEntry["kind"], amount: number, ref: string, customerId = "c1"): CreditEntry => ({ at: "2026-12-10", customerId, kind, amount, ref });
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o as object).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};
const ok = (r: ReturnType<typeof spend>) => {
  if (!r.ok) throw new Error(r.error);
  return r.entry;
};

describe("creditBalance (AC4)", () => {
  it("empty ledger is 0", () => {
    expect(creditBalance([], "c1")).toBe(0);
  });
  it("decimal amounts add up without float noise", () => {
    expect(creditBalance([c("issue", 0.1, "r1"), c("issue", 0.2, "r2")], "c1")).toBe(0.3);
    expect(creditBalance([c("issue", 1000.1, "r1"), c("spend", 999.9, "o1")], "c1")).toBe(0.2);
  });
});

describe("issue (AC4)", () => {
  it("makes an issue entry", () => {
    expect(issue("c1", 1499.5, "CN-1", "2026-12-10")).toEqual({ ok: true, entry: { at: "2026-12-10", customerId: "c1", kind: "issue", amount: 1499.5, ref: "CN-1" } });
  });
  it.each([[0], [-1], [-0.01], [Number.NaN], [1.005], [0.001], [Number.POSITIVE_INFINITY]])("refuses %d", (a) => {
    expect(issue("c1", a, "CN-1", "2026-12-10").ok).toBe(false);
  });
  it("accepts one paisa", () => {
    expect(issue("c1", 0.01, "CN-1", "2026-12-10").ok).toBe(true);
  });
});

describe("spend (AC4)", () => {
  const l = deepFreeze([c("issue", 500, "CN-1"), c("issue", 250.75, "CN-2")]);
  it("the exact balance is allowed and leaves 0", () => {
    const entry = ok(spend(l, "c1", 750.75, "o1", "2026-12-11"));
    expect(entry).toMatchObject({ kind: "spend", amount: 750.75, ref: "o1" });
    expect(creditBalance([...l, entry], "c1")).toBe(0);
  });
  it("one paisa over is refused", () => {
    expect(spend(l, "c1", 750.76, "o1", "2026-12-11")).toEqual({ ok: false, error: "Only ₹750.75 store credit available" });
  });
  it("decimal sums that float badly still allow the exact balance", () => {
    const d = [c("issue", 0.1, "a"), c("issue", 0.2, "b")];
    expect(spend(d, "c1", 0.3, "o1", "2026-12-11").ok).toBe(true);
  });
  it.each([[0], [-10], [Number.NaN], [10.555]])("refuses %d", (a) => {
    expect(spend(l, "c1", a, "o1", "2026-12-11").ok).toBe(false);
  });
  it("empty ledger refuses", () => {
    expect(spend([], "c1", 1, "o1", "2026-12-11")).toEqual({ ok: false, error: "Only ₹0.00 store credit available" });
  });
  it("never goes negative over a sequence of spends", () => {
    let ledger: CreditEntry[] = [c("issue", 100, "CN-1")];
    for (const a of [40, 40, 40, 20]) {
      const r = spend(ledger, "c1", a, "o", "2026-12-11");
      if (r.ok) ledger = [...ledger, r.entry];
      expect(creditBalance(ledger, "c1")).toBeGreaterThanOrEqual(0);
    }
    expect(creditBalance(ledger, "c1")).toBe(0);
  });
});

describe("reverse (AC4)", () => {
  it("reverses an issue in full", () => {
    const l = [c("issue", 500, "CN-1")];
    const entry = ok(reverse(l, "c1", 500, "CN-1", "2026-12-11"));
    expect(entry).toEqual({ at: "2026-12-11", customerId: "c1", kind: "reverse", amount: 500, ref: "CN-1" });
    expect(creditBalance([...l, entry], "c1")).toBe(0);
  });
  it("reverse twice: second is capped at what is still open on the ref", () => {
    const l = [c("issue", 500, "CN-1"), c("issue", 1000, "CN-2")];
    const first = ok(reverse(l, "c1", 300, "CN-1", "2026-12-11"));
    const l2 = [...l, first];
    expect(reverse(l2, "c1", 300, "CN-1", "2026-12-11")).toEqual({ ok: false, error: "Only ₹200.00 of this refund is still open" });
    const second = ok(reverse(l2, "c1", 200, "CN-1", "2026-12-11"));
    expect(reverse([...l2, second], "c1", 0.01, "CN-1", "2026-12-11").ok).toBe(false);
    expect(creditBalance([...l2, second], "c1")).toBe(1000);
  });
  it("refuses an unknown ref", () => {
    expect(reverse([c("issue", 500, "CN-1")], "c1", 1, "CN-404", "2026-12-11")).toEqual({ ok: false, error: "Only ₹0.00 of this refund is still open" });
  });
  it("refuses a ref that is a spend, not an issue", () => {
    expect(reverse([c("issue", 500, "CN-1"), c("spend", 100, "o1")], "c1", 50, "o1", "2026-12-11").ok).toBe(false);
  });
  it("refuses another customer's issue", () => {
    expect(reverse([c("issue", 500, "CN-1", "c2")], "c1", 100, "CN-1", "2026-12-11").ok).toBe(false);
  });
  it("is capped by the balance when part was spent", () => {
    const l = [c("issue", 100, "CN-1"), c("spend", 60, "o1")];
    expect(reverse(l, "c1", 50, "CN-1", "2026-12-11")).toEqual({ ok: false, error: "Part of this credit is already spent" });
    const entry = ok(reverse(l, "c1", 40, "CN-1", "2026-12-11"));
    expect(creditBalance([...l, entry], "c1")).toBe(0);
  });
  it("decimal open amounts", () => {
    const l = [c("issue", 0.1, "CN-1"), c("issue", 0.2, "CN-1")];
    expect(reverse(l, "c1", 0.3, "CN-1", "2026-12-11").ok).toBe(true);
  });
  it.each([[0], [-5], [Number.NaN], [1.234]])("refuses amount %d", (a) => {
    expect(reverse([c("issue", 500, "CN-1")], "c1", a, "CN-1", "2026-12-11").ok).toBe(false);
  });
  it("does not mutate the ledger", () => {
    const f = deepFreeze([c("issue", 500, "CN-1")]);
    expect(() => reverse(f, "c1", 100, "CN-1", "2026-12-11")).not.toThrow();
    expect(() => spend(f, "c1", 100, "o1", "2026-12-11")).not.toThrow();
    expect(f).toHaveLength(1);
  });
});

describe("per-customer safety (round 1 decision 1)", () => {
  const mixed = [c("issue", 500, "CN-1", "c1"), c("issue", 10000, "CN-2", "c2"), c("spend", 2000, "o5", "c2")];
  it("creditBalance counts only the named customer", () => {
    expect(creditBalance(mixed, "c1")).toBe(500);
    expect(creditBalance(mixed, "c2")).toBe(8000);
    expect(creditBalance(mixed, "nobody")).toBe(0);
  });
  it("c1 cannot spend c2's credit", () => {
    expect(spend(mixed, "c1", 500.01, "o1", "2026-12-11").ok).toBe(false);
    expect(spend(mixed, "c1", 500, "o1", "2026-12-11").ok).toBe(true);
    expect(spend(mixed, "c3", 1, "o1", "2026-12-11").ok).toBe(false);
  });
  it("reverse is capped by the named customer's balance, not the list total", () => {
    const l = [c("issue", 100, "CN-1", "c1"), c("spend", 100, "o1", "c1"), c("issue", 5000, "CN-9", "c2")];
    expect(reverse(l, "c1", 50, "CN-1", "2026-12-11").ok).toBe(false);
  });
});

describe("non-finite amounts (round 1 decision 3)", () => {
  it.each([[Number.POSITIVE_INFINITY], [Number.NEGATIVE_INFINITY], [Number.NaN]])("spend and reverse refuse %d", (a) => {
    const l = [c("issue", 500, "CN-1")];
    expect(spend(l, "c1", a, "o1", "2026-12-11").ok).toBe(false);
    expect(reverse(l, "c1", a, "CN-1", "2026-12-11").ok).toBe(false);
  });
});
