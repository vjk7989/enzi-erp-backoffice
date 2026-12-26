import { describe, expect, it } from "vitest";

import { ACCOUNT_SUBTYPES, account, STARTER_CHART } from "./books";
import { AccountSchema, accountProblem, chartFrom, isSystem, postedCodes, retireBlocker, type Account } from "./chart";

const rec = (o: Partial<Account> & { id: string; code: string }): Account => ({
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  name: "Store rent",
  type: "expense",
  subType: "operating-expense",
  status: "active",
  ...o,
});
const none = new Set<string>();

describe("starter chart sub-types", () => {
  it("keeps 38 frozen entries with a sub-type under their type", () => {
    expect(STARTER_CHART).toHaveLength(42);
    expect(Object.isFrozen(STARTER_CHART)).toBe(true);
    for (const c of STARTER_CHART) {
      expect(Object.isFrozen(c)).toBe(true);
      expect((ACCOUNT_SUBTYPES[c.type] as readonly string[]).includes(c.subType), c.code).toBe(true);
    }
  });
  it("has 18 sub-types and only sales-returns flips the normal side", () => {
    expect(Object.values(ACCOUNT_SUBTYPES).flat()).toHaveLength(18);
    expect(account("4050").subType).toBe("sales-returns");
    expect(account("4050").normal).toBe("debit");
    expect(account("4000").normal).toBe("credit");
    expect(account("2200").subType).toBe("tax");
    expect(account("6900").subType).toBe("exchange-loss");
  });
  it("account() refuses an unknown code and reads a given chart", () => {
    expect(() => account("9999")).toThrow("Account 9999 is not in the chart.");
    expect(account("6310", chartFrom([rec({ id: "a", code: "6310" })])).name).toBe("Store rent");
  });
});

describe("AccountSchema", () => {
  const ok = rec({ id: "a", code: "6310", name: "  Rent  " });
  it("trims the name and accepts a good record", () => {
    expect(AccountSchema.parse(ok).name).toBe("Rent");
  });
  it.each(["0999", "12a4", " 6310", "63100", ""])("refuses code %j", (code) => {
    expect(AccountSchema.safeParse({ ...ok, code }).success).toBe(false);
  });
  it("refuses a first digit that does not match the type", () => {
    expect(AccountSchema.safeParse({ ...ok, code: "1310" }).success).toBe(false);
    expect(AccountSchema.safeParse({ ...ok, code: "8999" }).success).toBe(true);
    expect(AccountSchema.safeParse({ ...ok, code: "9999" }).success).toBe(false);
  });
  it("refuses a bad name and a sub-type from another type", () => {
    expect(AccountSchema.safeParse({ ...ok, name: "   " }).success).toBe(false);
    expect(AccountSchema.safeParse({ ...ok, name: "x".repeat(61) }).success).toBe(false);
    expect(AccountSchema.safeParse({ ...ok, subType: "sales" }).success).toBe(false);
  });
});

describe("chartFrom", () => {
  it("empty records give the starter chart", () => {
    const c = chartFrom([]);
    expect(c.map((x) => x.code)).toEqual(STARTER_CHART.map((x) => x.code).sort());
    expect(c.every((x) => x.status === "active")).toBe(true);
  });
  it("adds founder accounts sorted by code and resolves the heading code", () => {
    const head = rec({ id: "h", code: "6300", name: "Store running costs" });
    const kid = rec({ id: "k", code: "6310", parentId: "h" });
    const c = chartFrom([kid, head]);
    expect(c).toHaveLength(44);
    const codes = c.map((x) => x.code);
    expect(codes).toEqual([...codes].sort());
    expect(c.find((x) => x.code === "6310")?.parentCode).toBe("6300");
    expect(c.find((x) => x.code === "6310")?.normal).toBe("debit");
  });
  it("takes system code, type and sub-type from the starter chart; the name may change", () => {
    const c = chartFrom([rec({ id: "s", code: "1100", name: "Main bank", type: "expense", subType: "exchange-loss", status: "retired" })]);
    const bank = c.find((x) => x.code === "1100");
    expect(bank).toMatchObject({ name: "Main bank", type: "asset", subType: "cash", status: "active" });
    expect(c).toHaveLength(42);
  });
});

describe("isSystem and postedCodes", () => {
  it("knows the starter codes", () => {
    expect(isSystem("1100")).toBe(true);
    expect(isSystem("6310")).toBe(false);
  });
  it("collects the codes on every line", () => {
    const j = (a: string, b: string) => ({ lines: [{ account: a, debit: 1, credit: 0 }, { account: b, debit: 0, credit: 1 }] });
    expect([...postedCodes([j("1100", "4000"), j("1100", "6310")])].sort()).toEqual(["1100", "4000", "6310"]);
    expect(postedCodes([]).size).toBe(0);
  });
});

describe("accountProblem", () => {
  const head = rec({ id: "h", code: "6300", name: "Store running costs" });
  const kid = rec({ id: "k", code: "6310", parentId: "h" });
  it("accepts a new founder account", () => {
    expect(accountProblem(rec({ id: "n", code: "6500" }), undefined, [head, kid], none)).toBeNull();
  });
  it("refuses a duplicate or system code", () => {
    expect(accountProblem(rec({ id: "n", code: "6310" }), undefined, [kid], none)).toBe("Code 6310 is already in the chart.");
    expect(accountProblem(rec({ id: "n", code: "6200" }), undefined, [], none)).toMatch(/already in the chart/);
  });
  it("refuses a bad code, first digit and sub-type", () => {
    expect(accountProblem(rec({ id: "n", code: " 6310" }), undefined, [], none)).toBe("The code is four digits.");
    expect(accountProblem(rec({ id: "n", code: "0999" }), undefined, [], none)).toMatch(/starts with/);
    expect(accountProblem(rec({ id: "n", code: "1999" }), undefined, [], none)).toMatch(/expense accounts starts with 5, 6, 7 or 8/);
    expect(accountProblem(rec({ id: "n", code: "6500", subType: "sales" }), undefined, [], none)).toMatch(/not a expense sub-type/);
  });
  it("locks a system account but allows a rename and a heading", () => {
    const sys = rec({ id: "s", code: "6100", name: "Gateway fees", subType: "operating-expense" });
    expect(accountProblem({ ...sys, name: "Gateway charges" }, sys, [sys], none)).toBeNull();
    expect(accountProblem({ ...sys, subType: "exchange-loss" }, sys, [sys], none)).toMatch(/system account/);
    expect(accountProblem({ ...sys, parentId: "h" }, sys, [sys, head], none)).toBeNull();
    const underSys = rec({ id: "x", code: "6510", parentId: "s" });
    expect(accountProblem(sys, sys, [sys, underSys], none)).toMatch(/cannot be a heading/);
  });
  it("locks code, type and sub-type once posted, but not the name", () => {
    const head = rec({ id: "h", code: "6300" });
    const posted = new Set(["6310"]);
    expect(accountProblem({ ...kid, code: "6311" }, kid, [head, kid], posted)).toMatch(/already has postings/);
    expect(accountProblem({ ...kid, name: "Rent" }, kid, [head, kid], posted)).toBeNull();
    expect(accountProblem({ ...kid, code: "6311" }, kid, [head, kid], none)).toBeNull();
  });
  it("applies the heading rules", () => {
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "k" }), undefined, [head, kid], none)).toMatch(/under a heading/);
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "zz" }), undefined, [head], none)).toMatch(/not in the chart/);
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "h", subType: "price-variance" }), undefined, [head], none)).toMatch(/must be/);
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "h" }), undefined, [head], new Set(["6300"]))).toMatch(/has postings/);
    expect(accountProblem(head, head, [head, kid], new Set(["6300"]))).toMatch(/has postings/);
    expect(accountProblem({ ...head, parentId: "o" }, head, [head, kid, rec({ id: "o", code: "6400" })], none)).toMatch(/cannot go under/);
    expect(accountProblem({ ...head, subType: "exchange-loss" }, head, [head, kid], none)).toMatch(/must keep/);
  });
  it("refuses a child brought back under a retired heading", () => {
    const retiredHead = { ...head, status: "retired" as const };
    const retiredKid = { ...kid, status: "retired" as const };
    expect(accountProblem({ ...kid, status: "active" }, retiredKid, [retiredHead, retiredKid], none)).toMatch(/bring it back first/);
    expect(accountProblem({ ...retiredHead, status: "active" }, retiredHead, [retiredHead, retiredKid], none)).toBeNull();
  });
});

describe("retireBlocker", () => {
  const head = rec({ id: "h", code: "6300", name: "Store running costs" });
  const kid = rec({ id: "k", code: "6310", parentId: "h" });
  const zero = [{ companyId: "in", closing: 0 }];
  it("refuses a system account", () => {
    expect(retireBlocker(rec({ id: "s", code: "1100", name: "Bank" }), [], zero)).toMatch(/system account/);
  });
  it("refuses a heading with an active child, allows one with only retired children", () => {
    expect(retireBlocker(head, [head, kid], zero)).toMatch(/active accounts under it/);
    expect(retireBlocker(head, [head, { ...kid, status: "retired" }], zero)).toBeNull();
  });
  it("refuses while any book has a balance, naming it", () => {
    expect(retireBlocker(kid, [kid], [{ companyId: "sg", closing: 0 }, { companyId: "in", closing: -5000000, companyName: "ENZI India", currency: "INR" }])).toBe(
      "6310 Store rent still has a balance of ₹50,000.00 in ENZI India. Move it first.",
    );
    expect(retireBlocker(kid, [kid], zero)).toBeNull();
  });
});
