import { describe, expect, it } from "vitest";
import { DEMO_OTP, LOYALTY_RULES, enrol, findOrCreateByPhone, normalisePhone, type Customer } from "./customer";

const guest = (phone = "+919820012345"): Customer => ({ id: "c1", phone, addresses: [] });
const input = { via: "online" as const, consent: { whatsapp: true, email: false }, preferredChannel: "whatsapp" as const, memberCount: 0, now: new Date(2026, 11, 11) };

describe("normalisePhone", () => {
  it.each(["9820012345", "+91 98200 12345", "098200-12345", "+91-9820012345", "(98200) 12345"])("accepts %s", (raw) => {
    expect(normalisePhone(raw)).toBe("+919820012345");
  });
  it.each(["12345", "98200123456", "+44 7911 123456", "", "abcdefghij"])("rejects %s", (raw) => {
    expect(normalisePhone(raw)).toBeNull();
  });
});

describe("findOrCreateByPhone", () => {
  it("creates a guest", () => {
    const r = findOrCreateByPhone([], "98200 12345");
    expect(r).toMatchObject({ ok: true, created: true, customer: { phone: "+919820012345", addresses: [] } });
    if (r.ok) expect(r.customer.member).toBeUndefined();
  });
  it("returns the existing one, whatever the phone format", () => {
    const r = findOrCreateByPhone([guest()], "+91 98200-12345");
    expect(r).toMatchObject({ ok: true, created: false, customer: { id: "c1" } });
  });
  it("refuses a bad phone", () => {
    expect(findOrCreateByPhone([], "123").ok).toBe(false);
  });
});

describe("enrol", () => {
  it("needs the right code", () => {
    expect(enrol(guest(), "000000", input)).toEqual({ ok: false, error: "The code is not right" });
    const r = enrol(guest(), DEMO_OTP, input);
    expect(r.ok && r.customer.member).toMatchObject({ joinedAt: "2026-12-11", otpVerifiedAt: "2026-12-11", via: "online", tier: "founding" });
  });
  it("founding cutoff at exactly N", () => {
    const n = LOYALTY_RULES.launchOfferMembers;
    const tier = (count: number) => {
      const r = enrol(guest(), DEMO_OTP, { ...input, memberCount: count });
      return r.ok ? r.customer.member?.tier : null;
    };
    expect(tier(n - 1)).toBe("founding");
    expect(tier(n)).toBe("member");
  });
  it("refuses a second enrolment", () => {
    const r = enrol(guest(), DEMO_OTP, input);
    expect(r.ok && enrol(r.customer, DEMO_OTP, input).ok).toBe(false);
  });
});

describe("enrol member count", () => {
  it.each([-1, 1.5, NaN])("refuses memberCount %s", (n) => {
    expect(enrol(guest(), DEMO_OTP, { ...input, memberCount: n }).ok).toBe(false);
  });
});
