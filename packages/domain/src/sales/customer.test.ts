import { policy } from "../policy";
import { describe, expect, it } from "vitest";
import { DEMO_OTP, enrol, findOrCreateByPhone, inBirthdayMonth, parseBirthday, normalisePhone, type Customer } from "./customer";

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
    const n = policy("selling.foundingMembers");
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

describe("birthday", () => {
  it("is optional, whole or not at all, and a real date (29 Feb ok, 31 Apr not)", () => {
    expect(parseBirthday("", "")).toEqual({ ok: true });
    expect(parseBirthday("29", "2")).toEqual({ ok: true, birthday: "02-29" });
    expect(parseBirthday("5", "12")).toEqual({ ok: true, birthday: "12-05" });
    expect(parseBirthday("31", "4").ok).toBe(false);
    expect(parseBirthday("5", "").ok).toBe(false);
    expect(parseBirthday("", "5").ok).toBe(false);
    expect(parseBirthday("1.5", "5").ok).toBe(false);
    expect(parseBirthday("0", "5").ok).toBe(false);
    expect(parseBirthday("1e1", "5").ok).toBe(false);
    expect(parseBirthday("0x1f", "5").ok).toBe(false);
    expect(parseBirthday(" 7 ", " 3 ")).toEqual({ ok: true, birthday: "03-07" });
  });
  it("enrol keeps a given birthday", () => {
    const r = enrol(guest(), DEMO_OTP, { ...input, birthday: "03-09" });
    expect(r.ok && r.customer.member?.birthday).toBe("03-09");
  });
  it("is active only in the birthday month", () => {
    expect(inBirthdayMonth("12-31", "2026-12-01")).toBe(true);
    expect(inBirthdayMonth("12-31", "2027-01-01")).toBe(false);
    expect(inBirthdayMonth(undefined, "2026-12-01")).toBe(false);
  });
});
