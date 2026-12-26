import { policy } from "@enzi/domain/policy";
import { CustomerSchema, MEMBER_TIERS } from "@enzi/domain/sales/customer";
import { balance, expiringWithin } from "@enzi/domain/sales/loyalty";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { describe, expect, it } from "vitest";
import credit from "./selling/credit-entries.json";
import customers from "./selling/customers.json";
import loyalty from "./selling/loyalty-entries.json";

const TODAY = "2026-12-11";
const all = customers.map((c) => CustomerSchema.parse(c));
const members = all.filter((c) => c.member);
const STATE: Record<string, { code: string; pin: string }> = {
  Mumbai: { code: "MH", pin: "4" },
  Pune: { code: "MH", pin: "4" },
  Delhi: { code: "DL", pin: "1" },
  Gurugram: { code: "HR", pin: "1" },
  Hyderabad: { code: "TG", pin: "5" },
  Chennai: { code: "TN", pin: "6" },
  Kolkata: { code: "WB", pin: "7" },
  Jaipur: { code: "RJ", pin: "3" },
  Bengaluru: { code: "KA", pin: "5" },
};
/** A real calendar day in YYYY-MM-DD (rejects 2025-12-32 and 2026-02-30). */
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

describe("customers seed: phones", () => {
  it("each phone is +9198000100NN with NN the id number, so none repeat", () => {
    for (const c of all) expect(c.phone).toBe(`+9198000100${c.id.slice(-2)}`);
    expect(new Set(all.map((c) => c.phone)).size).toBe(all.length);
  });
});

describe("customers seed: members", () => {
  it("every member has a valid tier and Founding stays within the launch offer", () => {
    for (const c of members) expect(MEMBER_TIERS).toContain(c.member!.tier);
    const founding = members.filter((c) => c.member!.tier === "founding").length;
    expect(founding).toBe(6);
    expect(founding).toBeLessThanOrEqual(policy("selling.foundingMembers"));
  });
  it("join and code dates are real days on or before today", () => {
    for (const c of members) {
      expect(isDay(c.member!.joinedAt), `${c.id} joinedAt ${c.member!.joinedAt}`).toBe(true);
      expect(isDay(c.member!.otpVerifiedAt), `${c.id} otpVerifiedAt`).toBe(true);
      expect(c.member!.joinedAt <= TODAY).toBe(true);
    }
  });
  it("the preferred channel is one the member agreed to, or WhatsApp with no consent (the enrol rule)", () => {
    const bad = members
      .filter((c) => {
        const m = c.member!;
        const none = !m.consent.whatsapp && !m.consent.email;
        return none ? m.preferredChannel !== "whatsapp" : !m.consent[m.preferredChannel];
      })
      .map((c) => c.id);
    expect(bad).toEqual([]);
  });
  it("a member who prefers email has an email address", () => {
    for (const c of members.filter((x) => x.member!.preferredChannel === "email")) expect(c.email, c.id).toBeTruthy();
  });
});

describe("customers seed: addresses", () => {
  it("state code and PIN match the city", () => {
    for (const c of all)
      for (const a of c.addresses) {
        expect(STATE[a.city], `${c.id} ${a.city}`).toBeDefined();
        expect(a.stateCode, c.id).toBe(STATE[a.city].code);
        expect(a.pin.startsWith(STATE[a.city].pin), `${c.id} ${a.pin}`).toBe(true);
      }
  });
});

describe("points and credit seed", () => {
  it("every entry date is a real calendar day, not after today", () => {
    const bad = [...loyalty, ...credit].filter((e) => !isDay(e.at) || e.at > TODAY).map((e) => `${e.id} ${e.at}`);
    expect(bad).toEqual([]);
  });
  it("points belong to members only, and every entry points at an existing customer", () => {
    const known = new Map(all.map((c) => [c.id, c]));
    for (const e of [...loyalty, ...credit]) expect(known.has(e.customerId), e.id).toBe(true);
    for (const e of loyalty) expect(known.get(e.customerId)?.member, e.id).toBeDefined();
  });
  it("exactly cus-003, 007, 011, 015, 019, 023 have points expiring within 30 days", () => {
    expect(all.filter((c) => expiringWithin(loyalty as never, c.id, 30, TODAY) > 0).map((c) => c.id)).toEqual([
      "cus-003",
      "cus-007",
      "cus-011",
      "cus-015",
      "cus-019",
      "cus-023",
    ]);
  });
  it("points amounts are positive whole numbers and balances never go negative along the way", () => {
    for (const e of loyalty) expect(Number.isInteger(e.points) && e.points > 0, e.id).toBe(true);
    for (const c of all)
      loyalty.forEach((_, i) => expect(balance(loyalty.slice(0, i + 1) as never, c.id, TODAY)).toBeGreaterThanOrEqual(0));
  });
  it("credit balances are exactly ₹2,999 / ₹1,500 / ₹2,499 / ₹999.50 and zero for everyone else", () => {
    const got = Object.fromEntries(all.map((c) => [c.id, creditBalance(credit as never, c.id)]).filter(([, b]) => b !== 0));
    expect(got).toEqual({ "cus-002": 2999, "cus-004": 1500, "cus-012": 2499, "cus-033": 999.5 });
    for (const e of credit) expect(e.amount > 0, e.id).toBe(true);
  });
});
