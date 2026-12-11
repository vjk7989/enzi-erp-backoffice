// S3.2.3 edge: the optional ship-to phone on a web order (+91 and 10 digits).
import { describe, expect, it } from "vitest";
import { ShipToSchema } from "./order";

const shipTo = { name: "A Buyer", line: "12 MG Road", city: "Pune", stateCode: "MH", pin: "411001" };
const ok = (phone: unknown) => ShipToSchema.safeParse({ ...shipTo, phone }).success;

describe("ShipToSchema.phone", () => {
  it("is optional: absent or undefined parses", () => {
    expect(ShipToSchema.safeParse(shipTo).success).toBe(true);
    expect(ok(undefined)).toBe(true);
  });

  it("accepts +91 followed by exactly 10 digits", () => {
    expect(ok("+919800010003")).toBe(true);
    expect(ok("+910000000000")).toBe(true);
  });

  it.each([
    ["9 digits", "+91980001000"],
    ["11 digits", "+9198000100031"],
    ["no +91", "9800010003"],
    ["91 without +", "919800010003"],
    ["0 prefix", "09800010003"],
    ["other country code", "+449800010003"],
    ["spaces", "+91 98000 10003"],
    ["dash", "+91-9800010003"],
    ["empty string", ""],
    ["trailing newline", "+919800010003\n"],
    ["letters", "+91980001000a"],
  ])("rejects %s", (_label, phone) => {
    expect(ok(phone)).toBe(false);
  });

  it("rejects null and a number", () => {
    expect(ok(null)).toBe(false);
    expect(ok(919800010003)).toBe(false);
  });

  it("gives the plain-words message", () => {
    const r = ShipToSchema.safeParse({ ...shipTo, phone: "123" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Enter a 10-digit mobile number");
  });
});
