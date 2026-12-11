import { describe, expect, it } from "vitest";
import type { Customer } from "./customer";
import { MESSAGE_EVENTS, buildMessage, type MessageCtx, type MessageEvent } from "./message";

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o as object).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

const ctx: MessageCtx = {
  at: "2026-12-11T10:00:00Z",
  refType: "sales-order",
  refId: "so1",
  orderNumber: "ENZ-100245",
  amount: 123456,
  carrier: "Delhivery",
  trackingNo: "DL123",
  points: 30,
  expiresOn: "2027-01-10",
};
const guest: Customer = { id: "g", phone: "+919820012345", addresses: [] };
const member = (preferredChannel: "whatsapp" | "email", consent: { whatsapp: boolean; email: boolean }, email?: string): Customer => ({
  id: "m",
  phone: "+919820012345",
  addresses: [],
  ...(email ? { email } : {}),
  member: { joinedAt: "2026-12-01", via: "online", otpVerifiedAt: "2026-12-01", tier: "member", consent, preferredChannel },
});
const ALL = { whatsapp: true, email: true };
const NONE = { whatsapp: false, email: false };

const TRANSACTIONAL = MESSAGE_EVENTS.filter((e) => e !== "points-expiring");

type Row = [string, Customer, MessageEvent, "whatsapp" | "email" | null];
const matrix: Row[] = [];
const kinds: [string, (consent: { whatsapp: boolean; email: boolean }) => Customer][] = [
  ["guest", () => guest],
  ["member-whatsapp", (k) => member("whatsapp", k)],
  ["member-email-with-email", (k) => member("email", k, "a@example.com")],
  ["member-email-without-email", (k) => member("email", k)],
];
for (const [name, make] of kinds) {
  for (const ev of TRANSACTIONAL) {
    const expected = name === "member-email-with-email" ? "email" : "whatsapp";
    matrix.push([`${name} / consent none`, make(NONE), ev, expected]);
    matrix.push([`${name} / consent all`, make(ALL), ev, expected]);
  }
}

describe("buildMessage: transactional events × customer kind (S3.1.5 AC)", () => {
  it("there are exactly the seven events", () => {
    expect([...MESSAGE_EVENTS].sort()).toEqual(
      ["delivered", "order-confirmed", "out-for-delivery", "points-expiring", "refund-issued", "return-received", "shipped"].sort(),
    );
  });
  it.each(matrix)("%s, %s -> %s", (_name, customer, ev, channel) => {
    const m = buildMessage(ev, customer, ctx);
    expect(m).toEqual({
      at: ctx.at,
      customerId: customer.id,
      channel,
      event: ev,
      text: expect.any(String),
      refType: "sales-order",
      refId: "so1",
      status: "demo – not sent",
    });
    expect(m?.text).toContain("ENZ-100245");
  });
});

describe("buildMessage: points-expiring needs consent on the channel used", () => {
  it.each([
    ["guest", guest, null],
    ["member-whatsapp, whatsapp consent", member("whatsapp", { whatsapp: true, email: false }), "whatsapp"],
    ["member-whatsapp, only email consent", member("whatsapp", { whatsapp: false, email: true }, "a@example.com"), null],
    ["member-whatsapp, no consent", member("whatsapp", NONE), null],
    ["member-email with email, email consent", member("email", { whatsapp: false, email: true }, "a@example.com"), "email"],
    ["member-email with email, only whatsapp consent", member("email", { whatsapp: true, email: false }, "a@example.com"), null],
    ["member-email with email, no consent", member("email", NONE, "a@example.com"), null],
    ["member-email without email, email consent", member("email", { whatsapp: false, email: true }), null],
    ["member-email without email, all consent", member("email", ALL), null],
    ["member-email without email, no consent", member("email", NONE), null],
  ] as [string, Customer, "whatsapp" | "email" | null][])("%s -> %s", (_n, customer, channel) => {
    const m = buildMessage("points-expiring", customer, ctx);
    if (channel === null) expect(m).toBeNull();
    else {
      expect(m).toMatchObject({ channel, event: "points-expiring", status: "demo – not sent" });
      expect(m?.text).toContain("30 points");
      expect(m?.text).toContain("2027-01-10");
    }
  });
});

describe("buildMessage: text", () => {
  it("shipped carries carrier and tracking number", () => {
    const t = buildMessage("shipped", guest, ctx)?.text;
    expect(t).toContain("Delhivery");
    expect(t).toContain("DL123");
  });
  it("shipped without carrier or tracking still reads", () => {
    const t = buildMessage("shipped", guest, { ...ctx, carrier: undefined, trackingNo: undefined })?.text ?? "";
    expect(t).toContain("ENZ-100245");
    expect(t).not.toContain("undefined");
  });
  it.each([
    [123456, "₹1,23,456"],
    [2499, "₹2,499"],
    [10000000, "₹1,00,00,000"],
  ])("order-confirmed shows %d as %s (Indian grouping)", (amount, shown) => {
    expect(buildMessage("order-confirmed", guest, { ...ctx, amount })?.text).toContain(shown);
  });
  it("refund-issued shows the credit amount in ₹ with Indian grouping", () => {
    expect(buildMessage("refund-issued", guest, { ...ctx, amount: 150000 })?.text).toContain("₹1,50,000");
  });
  it("amounts with paise keep two decimals, like the rest of the app (₹1,234.50, not ₹1,234.5)", () => {
    expect(buildMessage("refund-issued", guest, { ...ctx, amount: 1234.5 })?.text).toContain("₹1,234.50");
  });
  it("whole amounts show no paise, and a round-to-whole amount shows none either", () => {
    expect(buildMessage("refund-issued", guest, { ...ctx, amount: 1234 })?.text).toContain("₹1,234 ");
    expect(buildMessage("refund-issued", guest, { ...ctx, amount: 1234.05 })?.text).toContain("₹1,234.05");
    expect(buildMessage("refund-issued", guest, { ...ctx, amount: 0.5 })?.text).toContain("₹0.50");
  });
  it("no amount gives no ₹ and no 'undefined'", () => {
    for (const ev of TRANSACTIONAL) {
      const t = buildMessage(ev, guest, { ...ctx, amount: undefined })?.text ?? "";
      expect(t).not.toContain("undefined");
      expect(t).not.toContain("NaN");
    }
  });
  it("points-expiring without points or date has no 'undefined'", () => {
    const t = buildMessage("points-expiring", member("whatsapp", ALL), { ...ctx, points: undefined, expiresOn: undefined })?.text ?? "";
    expect(t).not.toContain("undefined");
  });
});

describe("buildMessage: purity", () => {
  it("does not mutate customer or ctx", () => {
    const c = deepFreeze(member("email", ALL));
    const k = deepFreeze({ ...ctx });
    for (const ev of MESSAGE_EVENTS) expect(() => buildMessage(ev, c, k)).not.toThrow();
    expect(c.member?.preferredChannel).toBe("email");
  });
});
