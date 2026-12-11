// S3.1.3 edge cases: priceFor and the optional member price on a style.
import { describe, expect, it } from "vitest";
import { StyleFieldsSchema, StyleSchema, type Style } from "../product/style";
import { priceFor } from "./pricing";

const base: Style = {
  id: "sty-edge",
  createdAt: "x",
  updatedAt: "x",
  code: "edge",
  name: "Edge Tee",
  category: "tops",
  gender: "unisex",
  season: "SS27",
  colours: [{ code: "ember", name: "Ember", swatch: "ember" }],
  sizes: ["M"],
  mrp: 2499,
  cost: 820,
  hsn: "6109",
  status: "active",
};

describe("priceFor edges", () => {
  it("no member price: MRP for both member and non-member", () => {
    expect(priceFor(base, { member: true })).toBe(2499);
    expect(priceFor(base, { member: false })).toBe(2499);
  });
  it("explicit undefined member price falls back to the MRP", () => {
    expect(priceFor({ mrp: 2499, memberPrice: undefined }, { member: true })).toBe(2499);
  });
  it("member price just below MRP (paise) is used for members", () => {
    expect(priceFor({ mrp: 2499, memberPrice: 2498.99 }, { member: true })).toBe(2498.99);
  });
  it("does not mutate the style", () => {
    const s = Object.freeze({ ...base, memberPrice: 2199 });
    expect(priceFor(s, { member: true })).toBe(2199);
    expect(s.memberPrice).toBe(2199);
    expect(s.mrp).toBe(2499);
  });
});

describe("StyleSchema memberPrice edges", () => {
  it("equal to the MRP is refused, on the memberPrice path", () => {
    const r = StyleSchema.safeParse({ ...base, memberPrice: 2499 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["memberPrice"]);
  });
  it("one paisa below the MRP is accepted, one paisa above refused", () => {
    expect(StyleSchema.safeParse({ ...base, memberPrice: 2498.99 }).success).toBe(true);
    expect(StyleSchema.safeParse({ ...base, memberPrice: 2499.01 }).success).toBe(false);
  });
  it("0, negative, NaN and a string are refused", () => {
    for (const memberPrice of [0, -1, -0.01, Number.NaN, "2199"]) {
      expect(StyleSchema.safeParse({ ...base, memberPrice }).success, String(memberPrice)).toBe(false);
    }
  });
  it("null is refused (only undefined means none)", () => {
    expect(StyleSchema.safeParse({ ...base, memberPrice: null }).success).toBe(false);
  });
  it("parsing does not mutate the input", () => {
    const input = { ...base, memberPrice: 2199 };
    const copy = structuredClone(input);
    StyleSchema.parse(input);
    expect(input).toEqual(copy);
  });
});

describe("StyleFieldsSchema for the form", () => {
  const FormSchema = StyleFieldsSchema.omit({ id: true, createdAt: true, updatedAt: true });
  const { id: _i, createdAt: _c, updatedAt: _u, ...fields } = base;

  it(".omit works and parses form fields without id/timestamps", () => {
    const r = FormSchema.safeParse(fields);
    expect(r.success).toBe(true);
    expect(r.data).not.toHaveProperty("id");
  });
  it("still checks memberPrice is positive", () => {
    expect(FormSchema.safeParse({ ...fields, memberPrice: 0 }).success).toBe(false);
  });
  it("still refuses a missing HSN", () => {
    expect(FormSchema.safeParse({ ...fields, hsn: "" }).success).toBe(false);
  });
  it("StyleSchema (with the refine) is the one that rejects memberPrice >= mrp", () => {
    expect(StyleFieldsSchema.safeParse({ ...base, memberPrice: 2499 }).success).toBe(true);
    expect(StyleSchema.safeParse({ ...base, memberPrice: 2499 }).success).toBe(false);
  });
});
