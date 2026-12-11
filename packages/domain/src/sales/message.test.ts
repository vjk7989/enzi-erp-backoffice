import { describe, expect, it } from "vitest";
import type { Customer } from "./customer";
import { MESSAGE_EVENTS, buildMessage, type MessageCtx } from "./message";

const ctx: MessageCtx = { at: "2026-12-11T10:00:00Z", refType: "sales-order", refId: "so1", orderNumber: "ENZ-100245", amount: 2499, carrier: "Delhivery", trackingNo: "DL123", points: 30, expiresOn: "2027-01-10" };
const guest: Customer = { id: "g", phone: "+919820012345", addresses: [] };
const member = (preferredChannel: "whatsapp" | "email", consent: { whatsapp: boolean; email: boolean }, email?: string): Customer => ({
  ...guest,
  id: "m",
  email,
  member: { joinedAt: "2026-12-01", via: "online", otpVerifiedAt: "2026-12-01", tier: "member", consent, preferredChannel },
});

describe("buildMessage", () => {
  it("guest gets WhatsApp for every transactional event", () => {
    for (const ev of MESSAGE_EVENTS.filter((x) => x !== "points-expiring")) {
      expect(buildMessage(ev, guest, ctx)).toMatchObject({ channel: "whatsapp", event: ev, customerId: "g", refType: "sales-order", refId: "so1", status: "demo – not sent" });
    }
  });
  it("guest gets no points-expiring message (no consent)", () => {
    expect(buildMessage("points-expiring", guest, ctx)).toBeNull();
  });
  it("texts carry the order number and rupees", () => {
    expect(buildMessage("order-confirmed", guest, ctx)?.text).toContain("ENZ-100245");
    expect(buildMessage("order-confirmed", guest, ctx)?.text).toContain("₹2,499");
    expect(buildMessage("refund-issued", guest, ctx)?.text).toContain("₹2,499");
    const s = buildMessage("shipped", guest, ctx)?.text;
    expect(s).toContain("Delhivery");
    expect(s).toContain("DL123");
    expect(buildMessage("points-expiring", member("whatsapp", { whatsapp: true, email: false }), ctx)?.text).toContain("30 points");
  });
  it("member uses the preferred channel", () => {
    const m = member("email", { whatsapp: true, email: true }, "a@b.in");
    expect(buildMessage("delivered", m, ctx)?.channel).toBe("email");
  });
  it("transactional falls back to WhatsApp when the email preference has no address", () => {
    for (const ev of MESSAGE_EVENTS.filter((x) => x !== "points-expiring")) {
      expect(buildMessage(ev, member("email", { whatsapp: false, email: true }), ctx)?.channel).toBe("whatsapp");
    }
  });
  it("points-expiring has no fallback: email preference without an address gives null", () => {
    expect(buildMessage("points-expiring", member("email", { whatsapp: true, email: true }), ctx)).toBeNull();
  });
  it("points-expiring needs consent on the chosen channel", () => {
    expect(buildMessage("points-expiring", member("whatsapp", { whatsapp: false, email: true }), ctx)).toBeNull();
    expect(buildMessage("points-expiring", member("email", { whatsapp: true, email: false }, "a@b.in"), ctx)).toBeNull();
    expect(buildMessage("points-expiring", member("email", { whatsapp: false, email: true }, "a@b.in"), ctx)?.channel).toBe("email");
  });
  it("transactional messages do not need consent", () => {
    expect(buildMessage("shipped", member("whatsapp", { whatsapp: false, email: false }), ctx)?.channel).toBe("whatsapp");
  });
});

describe("rupee format", () => {
  it("paise with two digits, none when whole, Indian grouping", () => {
    expect(buildMessage("order-confirmed", guest, { ...ctx, amount: 1234.5 })?.text).toContain("₹1,234.50");
    expect(buildMessage("order-confirmed", guest, { ...ctx, amount: 123456 })?.text).toContain("₹1,23,456");
    expect(buildMessage("order-confirmed", guest, { ...ctx, amount: 2499 })?.text).not.toContain("₹2,499.");
  });
});
