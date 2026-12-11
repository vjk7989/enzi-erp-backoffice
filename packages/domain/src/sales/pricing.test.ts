import { describe, expect, it } from "vitest";
import { priceFor } from "./pricing";

describe("priceFor", () => {
  it("gives the MRP to non-members and when no member price is set", () => {
    expect(priceFor({ mrp: 2499, memberPrice: 2199 }, { member: false })).toBe(2499);
    expect(priceFor({ mrp: 2499 }, { member: true })).toBe(2499);
  });
  it("gives members the member price", () => {
    expect(priceFor({ mrp: 2499, memberPrice: 2199 }, { member: true })).toBe(2199);
  });
});
