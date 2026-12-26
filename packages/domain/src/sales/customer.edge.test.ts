import { describe, expect, it } from "vitest";
import { policy } from "../policy";
import { CustomerSchema, DEMO_OTP, LOYALTY_RULES, enrol, findOrCreateByPhone, normalisePhone, type Customer, type EnrolInput } from "./customer";

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o as object).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

const guest = (phone = "+919820012345", id = "c1"): Customer => ({ id, phone, addresses: [] });
const input = (memberCount: number, extra: Partial<EnrolInput> = {}): EnrolInput => ({
  via: "store",
  consent: { whatsapp: true, email: false },
  preferredChannel: "whatsapp",
  memberCount,
  now: new Date(2026, 11, 11, 10, 0, 0),
  ...extra,
});

describe("normalisePhone: accepted forms (AC1)", () => {
  it.each([
    ["9820012345"],
    ["+919820012345"],
    ["+91 98200 12345"],
    ["+91-98200-12345"],
    ["098200 12345"],
    ["09820012345"],
    ["98200-12345"],
    [" 9820012345 "],
    ["(982) 001-2345"],
  ])("%s becomes +919820012345", (raw) => {
    expect(normalisePhone(raw)).toBe("+919820012345");
  });
});

describe("normalisePhone: rejected forms (AC1)", () => {
  it.each([
    ["", "empty"],
    ["   ", "whitespace only"],
    ["+91", "prefix only"],
    ["982001234", "9 digits"],
    ["98200123456", "11 digits without a leading 0"],
    ["+9198200123456", "+91 then 11 digits"],
    ["+91982001234", "+91 then 9 digits"],
    ["0982001234", "leading 0 then 9 digits"],
    ["009820012345", "two leading zeros"],
    ["00919820012345", "00 international prefix"],
    ["+91 09820012345", "+91 and a leading 0"],
    ["+929820012345", "+92 (Pakistan) prefix"],
    ["+19820012345", "+1 prefix"],
    ["919820012345", "91 without the plus"],
    ["98200abcde", "letters"],
    ["98200I2345", "letter I in place of 1"],
    ["9820O12345", "letter O in place of 0"],
    ["9820.012345", "dot separator"],
    ["+91+919820012345", "doubled prefix"],
  ])("%s (%s) is null", (raw) => {
    expect(normalisePhone(raw)).toBeNull();
  });
});

describe("findOrCreateByPhone", () => {
  const list = deepFreeze([guest("+919820012345", "a"), guest("+919999988888", "b")]);

  it("finds the stored customer for any form of the same phone (uniqueness after normalisation)", () => {
    for (const raw of ["9820012345", "098200 12345", "+91-98200-12345", "+91 98200 12345"]) {
      const r = findOrCreateByPhone(list, raw);
      expect(r).toMatchObject({ ok: true, created: false });
      if (r.ok) expect(r.customer).toBe(list[0]);
    }
  });

  it("makes a valid guest that is not added to the list", () => {
    const before = list.length;
    const r = findOrCreateByPhone(list, "077777 66666");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.created).toBe(true);
    expect(r.customer.phone).toBe("+917777766666");
    expect(r.customer.member).toBeUndefined();
    expect(r.customer.addresses).toEqual([]);
    expect(CustomerSchema.safeParse(r.customer).success).toBe(true);
    expect(list).toHaveLength(before);
    expect(list.some((c) => c.phone === "+917777766666")).toBe(false);
  });

  it("works on an empty list", () => {
    expect(findOrCreateByPhone([], "9820012345")).toMatchObject({ ok: true, created: true });
  });

  it.each([[""], ["12345"], ["+929820012345"], ["abc"]])("refuses an invalid phone %j", (raw) => {
    const r = findOrCreateByPhone(list, raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/10-digit/);
  });

  it("the same new phone in two forms gives the same guest id (no duplicate identities)", () => {
    const a = findOrCreateByPhone([], "9876543210");
    const b = findOrCreateByPhone([], "+91 98765-43210");
    expect(a.ok && b.ok && a.customer.id === b.customer.id && a.customer.phone === b.customer.phone).toBe(true);
  });
});

describe("enrol: OTP (AC1, ADR-034 #9)", () => {
  it.each([[""], [" "], ["      "], ["24681"], ["2468100"], ["123456"], [` ${DEMO_OTP}`], [`${DEMO_OTP} `], [`${DEMO_OTP}\n`]])(
    "refuses the code %j",
    (otp) => {
      const r = enrol(guest(), otp, input(0));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/code/i);
    },
  );

  it("accepts the demo code 246810 and stamps today's date", () => {
    const r = enrol(guest(), "246810", input(10));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.customer.member).toMatchObject({ joinedAt: "2026-12-11", otpVerifiedAt: "2026-12-11", via: "store", preferredChannel: "whatsapp" });
    expect(CustomerSchema.safeParse(r.customer).success).toBe(true);
  });

  it("refuses someone who is already a member, even with the right code", () => {
    const first = enrol(guest(), DEMO_OTP, input(1));
    if (!first.ok) throw new Error("setup");
    const again = enrol(first.customer, DEMO_OTP, input(2));
    expect(again).toMatchObject({ ok: false, error: "Already a member" });
  });

  it("does not mutate the customer or the input", () => {
    const c = deepFreeze(guest());
    const i = deepFreeze(input(3));
    const r = enrol(c, DEMO_OTP, i);
    expect(r.ok).toBe(true);
    expect(c.member).toBeUndefined();
  });

  it("keeps the existing fields of the customer", () => {
    const c: Customer = { ...guest(), name: "Asha", email: "asha@example.com", addresses: [{ name: "Home", line: "1 Road", city: "Pune", stateCode: "MH", pin: "411001" }] };
    const r = enrol(c, DEMO_OTP, input(3));
    expect(r.ok && r.customer.name === "Asha" && r.customer.email === "asha@example.com" && r.customer.addresses.length === 1).toBe(true);
  });
});

describe("enrol: Founding tier boundary (AC2)", () => {
  it("the limit is a policy, 500 by default; only the numbers old records read again stay fixed", () => {
    expect(policy("selling.foundingMembers")).toBe(500);
    expect(LOYALTY_RULES).toEqual({ pointValue: 1, expiryMonths: 12 });
  });
  it.each([
    [0, "founding"],
    [498, "founding"],
    [499, "founding"],
    [500, "member"],
    [501, "member"],
    [10_000, "member"],
  ])("memberCount %i -> %s", (n, tier) => {
    const r = enrol(guest(), DEMO_OTP, input(n));
    expect(r.ok && r.customer.member?.tier).toBe(tier);
  });
});

describe("enrol: memberCount must be a whole number, zero or more (round 1 decision 5)", () => {
  it.each([[499.5], [-1], [Number.NaN], [Number.POSITIVE_INFINITY], [0.1]])("refuses memberCount %d", (n) => {
    expect(enrol(guest(), DEMO_OTP, input(n)).ok).toBe(false);
  });
  it("0 is allowed (first member is Founding)", () => {
    const r = enrol(guest(), DEMO_OTP, input(0));
    expect(r.ok && r.customer.member?.tier).toBe("founding");
  });
});
