// E35.3 edges (R10): the goodwill limit per customer over 30 days. Every amount is worked out by hand from the spec.
import { afterEach, describe, expect, it } from "vitest";
import { ROLES } from "../access";
import { setPolicySource } from "../policy";
import { creditBalance, goodwillLeft, issueGoodwill, nextGoodwillNumber, spend, type CreditEntry } from "./store-credit";

const TODAY = "2026-12-31";
const founder = { role: "founder", name: "Sujith" } as const;
const gift = (at: string, amount: number, n = 1, customerId = "c1"): CreditEntry => ({ at, customerId, kind: "issue", amount, ref: `GW-00000${n}`, goodwill: { reason: "Late", by: "Asha" } });
const entry = (kind: CreditEntry["kind"], amount: number, ref: string): CreditEntry => ({ at: TODAY, customerId: "c1", kind, amount, ref });
const give = (entries: readonly CreditEntry[], amount: number, over: { reason?: string; today?: string } = {}, user: Parameters<typeof issueGoodwill>[2] = founder) =>
  issueGoodwill(entries, { customerId: "c1", amount, reason: "Late parcel", number: "GW-000009", today: TODAY, ...over }, user);
const only = (left: string) => ({ ok: false, error: `Only ₹${left} goodwill can still be given to this customer in 30 days.` });
const BAD_AMOUNT = { ok: false, error: "Enter an amount above zero, in rupees and paise" };

afterEach(() => setPolicySource(() => ({})));

describe("goodwill limit", () => {
  it("a first gift: 1,000 exactly passes, one paisa more is refused", () => {
    expect(give([], 1000)).toMatchObject({ ok: true, entry: { amount: 1000, ref: "GW-000009", at: TODAY } });
    expect(give([], 1000.01)).toEqual(only("1000.00"));
  });

  it("several gifts add up without float noise: 333.33 three times leaves one paisa", () => {
    const three = [1, 2, 3].map((n) => gift(`2026-12-1${n}`, 333.33, n));
    expect(goodwillLeft(three, "c1", TODAY)).toBe(0.01);
    expect(give(three, 0.01).ok).toBe(true);
    expect(give(three, 0.02)).toEqual(only("0.01"));
    expect(give([...three, gift(TODAY, 0.01, 4)], 0.01)).toEqual(only("0.00"));
    expect(goodwillLeft([gift(TODAY, 0.1, 1), gift(TODAY, 0.2, 2)], "c1", TODAY)).toBe(999.7);
  });

  it("a gift counts on its own day and 29 days later, not on the day after that, also across a year and a leap day", () => {
    const left = (at: string, today: string) => goodwillLeft([gift(at, 400)], "c1", today);
    expect([left("2026-12-31", TODAY), left("2026-12-02", TODAY), left("2026-12-01", TODAY)]).toEqual([600, 600, 1000]);
    expect([left("2026-12-15", "2027-01-13"), left("2026-12-15", "2027-01-14")]).toEqual([600, 1000]);
    // 2028 has 29 February: 31 Jan + 29 days = 29 Feb.
    expect([left("2028-01-31", "2028-02-29"), left("2028-01-31", "2028-03-01")]).toEqual([600, 1000]);
  });

  it("another customer's goodwill, credit from returns and what was spent do not change what is left", () => {
    const mixed = [gift("2026-12-20", 1000, 1, "c2"), gift("2026-12-20", 250, 2), entry("issue", 5000, "CN-1"), entry("spend", 5250, "ENZ-1"), entry("reverse", 100, "CN-1")];
    expect(goodwillLeft(mixed, "c1", TODAY)).toBe(750);
    expect(goodwillLeft(mixed, "c2", TODAY)).toBe(0);
    expect(give(mixed, 750).ok).toBe(true);
    expect(give(mixed, 750.01)).toEqual(only("750.00"));
  });

  it("follows the policy both ways; zero stops goodwill; a stored value that is not allowed means 1,000", () => {
    const given = [gift("2026-12-20", 600)];
    setPolicySource(() => ({ "selling.goodwillCap": 2500 }));
    expect([give(given, 1900).ok, give(given, 1900.01).ok]).toEqual([true, false]);
    setPolicySource(() => ({ "selling.goodwillCap": 600 }));
    expect(give(given, 0.01)).toEqual(only("0.00"));
    setPolicySource(() => ({ "selling.goodwillCap": 0 }));
    expect(give([], 0.01)).toEqual(only("0.00"));
    setPolicySource(() => ({ "selling.goodwillCap": -1 }));
    expect(goodwillLeft(given, "c1", TODAY)).toBe(400);
  });
});

describe("goodwill refusals", () => {
  it.each([0, -0, -1, -0.01, Number.NaN, Infinity, 0.001, 0.1 + 0.2, 100.005])("refuses the amount %s", (amount) => {
    expect(give([], amount)).toEqual(BAD_AMOUNT);
  });

  it("refuses a blank reason, whatever the blanks are, and keeps the inside of a real one", () => {
    for (const reason of ["", " ", "\t\n", "\u00a0"]) expect(give([], 50, { reason }), JSON.stringify(reason)).toEqual({ ok: false, error: "Write a reason" });
    expect(give([], 50, { reason: "  Torn  seam\n" })).toMatchObject({ ok: true, entry: { goodwill: { reason: "Torn  seam", by: "Sujith" } } });
  });

  it("only the founder and customer service may give it, and not with a switched-off account", () => {
    const may = ROLES.map((r) => r.id).filter((role) => give([], 50, {}, { role, name: "X" }).ok);
    expect(may).toEqual(["founder", "support"]);
    expect(give([], 50, {}, { role: "store", name: "X" })).toEqual({ ok: false, error: "Only the founder or customer service can give goodwill credit." });
    expect(give([], 50, {}, { role: "support", name: "X", status: "inactive" }).ok).toBe(false);
  });
});

describe("goodwill in the customer's credit", () => {
  it("adds to the balance next to credit from returns, is spent like it and does not lapse", () => {
    const all = [gift("2024-01-01", 500), entry("issue", 200.5, "CN-1")];
    expect(creditBalance(all, "c1")).toBe(700.5);
    expect(spend(all, "c1", 700.51, "ENZ-1", TODAY)).toEqual({ ok: false, error: "Only ₹700.50 store credit available" });
    const spent = spend(all, "c1", 700.5, "ENZ-1", TODAY);
    expect(spent).toEqual({ ok: true, entry: { at: TODAY, customerId: "c1", kind: "spend", amount: 700.5, ref: "ENZ-1" } });
  });

  it("numbers after the highest GW number of any customer, in any order, past gaps and other references", () => {
    const refs = (...list: string[]) => nextGoodwillNumber(list.map((ref) => entry("issue", 1, ref)));
    expect(refs("GW-000012", "GW-000003", "CN-000099", "ret-seed-01", "ENZ-100254")).toBe("GW-000013");
    expect(refs("demo-goodwill-001", "GW-", "GW-12a", "XGW-000040")).toBe("GW-000001");
    expect(refs("GW-000009", "GW-999999")).toBe("GW-1000000");
  });
});
