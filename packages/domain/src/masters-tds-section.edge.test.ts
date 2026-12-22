// E20.3 edges: the supplier's tdsSection field in the schema (from the diff and the AC only).
import { describe, expect, it } from "vitest";
import { TDS_SECTION_CODES } from "./finance/tds";
import { SupplierInputSchema, SupplierSchema } from "./masters";

const base = {
  id: "x1",
  createdAt: "2026-12-10T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
  name: "Kavya",
  kind: "mill",
  country: "India",
  currency: "INR",
  paymentTerms: "Net 30",
  status: "active",
  rating: 4,
  contacts: [{ name: "Ravi", email: "r@example.com" }],
};
const paths = (extra: object) => {
  const r = SupplierSchema.safeParse({ ...base, ...extra });
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("SupplierSchema tdsSection", () => {
  it.each(TDS_SECTION_CODES)("accepts %s and keeps it", (code) => {
    expect(SupplierSchema.parse({ ...base, tdsSection: code }).tdsSection).toBe(code);
  });

  it("a record without the key parses and has no tdsSection", () => {
    const r = SupplierSchema.parse(base);
    expect(r).not.toHaveProperty("tdsSection");
  });

  it.each([
    ["empty string", ""],
    ["lower case", "194c"],
    ["bare 194J", "194J"],
    ["the None option value", "none"],
    ["a space", " 194C"],
    ["null", null],
  ])("refuses %s on tdsSection", (_l, tdsSection) => {
    expect(paths({ tdsSection })).toEqual(["tdsSection"]);
  });

  it("the input schema refuses an unknown code too", () => {
    const r = SupplierInputSchema.safeParse({ ...base, tdsSection: "194Z" });
    expect(r.success ? [] : r.error.issues.map((i) => i.path.join("."))).toEqual(["tdsSection"]);
  });
});
