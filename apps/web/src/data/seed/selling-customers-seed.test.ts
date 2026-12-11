import { buildMessage } from "@enzi/domain/sales/message";
import { CustomerSchema, normalisePhone } from "@enzi/domain/sales/customer";
import { balance, expiringWithin } from "@enzi/domain/sales/loyalty";
import { creditBalance } from "@enzi/domain/sales/store-credit";
import { describe, expect, it } from "vitest";
import credit from "./selling/credit-entries.json";
import customers from "./selling/customers.json";
import loyalty from "./selling/loyalty-entries.json";

const TODAY = "2026-12-11";
const all = customers.map((c) => CustomerSchema.parse(c));
const ids = (from: number, to: number) => all.filter((c) => Number(c.id.slice(4)) >= from && Number(c.id.slice(4)) <= to);

describe("customers seed", () => {
  it("has cus-001..cus-040: 28 members (6 Founding) and 12 guests", () => {
    expect(all.map((c) => c.id)).toEqual(Array.from({ length: 40 }, (_, i) => `cus-${String(i + 1).padStart(3, "0")}`));
    expect(ids(1, 28).every((c) => c.member)).toBe(true);
    expect(ids(29, 40).every((c) => !c.member)).toBe(true);
    expect(all.filter((c) => c.member?.tier === "founding").map((c) => c.id)).toEqual(ids(1, 6).map((c) => c.id));
  });
  it("has unique, normalised phones", () => {
    expect(new Set(all.map((c) => c.phone)).size).toBe(40);
    for (const c of all) expect(normalisePhone(c.phone)).toBe(c.phone);
  });
  it("uses the listed cities", () => {
    const cities = new Set(all.flatMap((c) => c.addresses.map((a) => a.city)));
    expect([...cities].sort()).toEqual(["Bengaluru", "Chennai", "Delhi", "Gurugram", "Hyderabad", "Jaipur", "Kolkata", "Mumbai", "Pune"]);
  });
  it("keeps points and credit balances non-negative, with unique entry ids", () => {
    expect(new Set([...loyalty, ...credit].map((e) => e.id)).size).toBe(loyalty.length + credit.length);
    const known = new Set(all.map((c) => c.id));
    for (const e of [...loyalty, ...credit]) expect(known.has(e.customerId)).toBe(true);
    for (const c of all) {
      expect(balance(loyalty as never, c.id, TODAY)).toBeGreaterThanOrEqual(0);
      const run = credit.filter((e) => e.customerId === c.id);
      run.forEach((_, i) => expect(creditBalance(run.slice(0, i + 1) as never, c.id)).toBeGreaterThanOrEqual(0));
    }
    // every redeem was covered when it happened
    for (const e of loyalty.filter((x) => x.kind === "redeem")) {
      const before = loyalty.slice(0, loyalty.indexOf(e));
      expect(balance(before as never, e.customerId, e.at)).toBeGreaterThanOrEqual(e.points);
    }
  });
  it("has members with points expiring within 30 days and 3 customers with store credit", () => {
    const soon = all.filter((c) => expiringWithin(loyalty as never, c.id, 30, TODAY) > 0);
    expect(soon.length).toBeGreaterThanOrEqual(3);
    expect(soon.every((c) => c.member)).toBe(true);
    expect(all.filter((c) => creditBalance(credit as never, c.id) > 0)).toHaveLength(3);
  });
  it("has only real dates", () => {
    for (const e of [...loyalty, ...credit]) {
      const [y, m, d] = e.at.split("-").map(Number);
      const t = new Date(Date.UTC(y, m - 1, d));
      expect([t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()], e.id).toEqual([y, m, d]);
    }
  });
  it("keeps channel and consent in line with the enrol rule", () => {
    for (const c of all.filter((x) => x.member)) {
      const m = c.member!;
      const any = m.consent.whatsapp || m.consent.email;
      expect(any ? m.consent[m.preferredChannel] : m.preferredChannel === "whatsapp", c.id).toBe(true);
    }
  });
  it("sends expiry reminders to exactly 6 members", () => {
    const to = all.filter((c) => expiringWithin(loyalty as never, c.id, 30, TODAY) > 0 && buildMessage("points-expiring", c, { at: TODAY, refType: "customer", refId: c.id, orderNumber: "" }));
    expect(to.map((c) => c.id)).toEqual(["cus-003", "cus-007", "cus-011", "cus-015", "cus-019", "cus-023"]);
  });
});
