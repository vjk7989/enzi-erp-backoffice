import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GST_REGISTRATIONS, GstRegistrationSchema, registrationFor, splitGst } from "./gst";

describe("splitGst", () => {
  it("2499 apparel is 5%: taxable 2380.00, tax 119.00, halves", () => {
    expect(splitGst(2499, "6109", "MH", "MH")).toEqual({ rate: 5, taxable: 2380, tax: 119, cgst: 59.5, sgst: 59.5, igst: 0 });
  });
  it("2799 apparel is 18%: taxable 2372.03, tax 426.97, odd paisa to SGST", () => {
    expect(splitGst(2799, "6205", "MH", "MH")).toEqual({ rate: 18, taxable: 2372.03, tax: 426.97, cgst: 213.48, sgst: 213.49, igst: 0 });
  });
  it("HSN 4202 is 18% even when cheap", () => {
    expect(splitGst(999, "4202", "MH", "MH").rate).toBe(18);
  });
  it("switches at exactly 2,500 taxable", () => {
    expect(splitGst(2625, "6109", "MH", "MH")).toMatchObject({ rate: 5, taxable: 2500 });
    expect(splitGst(2625.01, "6109", "MH", "MH").rate).toBe(18);
  });
  it("charges IGST when the place of supply is another state", () => {
    expect(splitGst(2499, "6109", "KA", "MH")).toEqual({ rate: 5, taxable: 2380, tax: 119, cgst: 0, sgst: 0, igst: 119 });
  });
  it("taxable plus tax always equals the price", () => {
    for (const p of [199, 999.5, 1234.56, 2799, 4999]) {
      const s = splitGst(p, "6109", "MH", "MH");
      expect(Math.round((s.taxable + s.tax) * 100)).toBe(Math.round(p * 100));
      expect(Math.round((s.cgst + s.sgst) * 100)).toBe(Math.round(s.tax * 100));
    }
  });
});

describe("registrations", () => {
  it("has demo, valid-format GSTINs whose first two digits are the state code", () => {
    expect(GST_REGISTRATIONS.map((r) => r.state)).toEqual(["MH", "DL", "KA", "TG"]);
    for (const r of GST_REGISTRATIONS) {
      expect(GstRegistrationSchema.safeParse(r).success).toBe(true);
      expect(r.gstin).toHaveLength(15);
      expect(r.gstin.startsWith(r.stateCode)).toBe(true);
    }
  });
  it("maps each location to its state's registration", () => {
    expect(registrationFor("loc-bhiwandi").state).toBe("MH");
    expect(registrationFor("loc-store-bandra").state).toBe("MH");
    expect(registrationFor("loc-hq").state).toBe("MH");
    expect(registrationFor("loc-store-khan").state).toBe("DL");
    expect(registrationFor("loc-store-indira").state).toBe("KA");
    expect(registrationFor("loc-store-jubilee").state).toBe("TG");
  });
  it("throws for an unknown location", () => {
    expect(() => registrationFor("loc-nope")).toThrow();
  });
  it("matches the seed file", () => {
    const seed = JSON.parse(readFileSync(new URL("../../../../apps/web/src/data/seed/selling/gst-registrations.json", import.meta.url), "utf8"));
    expect(seed).toEqual(GST_REGISTRATIONS);
  });
});

describe("splitGst input checks", () => {
  it("throws on a negative or non-finite price", () => {
    for (const p of [-1, NaN, Infinity]) expect(() => splitGst(p, "6109", "MH", "MH")).toThrow();
  });
  it("throws on a state that is not in the table", () => {
    expect(() => splitGst(999, "6109", "XX", "MH")).toThrow();
    expect(() => splitGst(999, "6109", "MH", "XX")).toThrow();
  });
});
