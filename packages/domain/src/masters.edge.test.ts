import { describe, expect, it } from "vitest";
import {
  CompanySchema,
  FxRateSchema,
  LOCATION_KINDS,
  LocationSchema,
  MATERIAL_KINDS,
  MaterialSchema,
  SUPPLIER_KINDS,
  SupplierSchema,
  UOMS,
  USER_ROLES,
  UserSchema,
  ValidationError,
  nextNumber,
} from "./index";

const stamp = { id: "x1", createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };

const company = { ...stamp, name: "ENZI", country: "India", currency: "INR" };
const location = { ...stamp, name: "Bhiwandi", kind: "warehouse", country: "India" };
const supplier = {
  ...stamp,
  name: "Shree",
  kind: "mill",
  country: "India",
  currency: "INR",
  paymentTerms: "Net 30",
  contacts: [{ name: "Ravi", email: "ravi@example.com" }],
  status: "active",
  rating: 4,
};
const material = { ...stamp, kind: "fabric", code: "FAB-1", name: "Jersey", uom: "kg" };
const fx = { ...stamp, date: "2026-12-01", from: "USD", to: "INR", rate: 83.4 };
const user = { ...stamp, name: "Aditi", role: "sourcing" };

const without = <T extends object>(o: T, k: keyof T) => {
  const copy = { ...o } as Record<string, unknown>;
  delete copy[k as string];
  return copy;
};

describe("enum values (AC: exact kinds/uoms/roles)", () => {
  it("exposes exactly the AC enums", () => {
    expect([...LOCATION_KINDS].sort()).toEqual(["factory", "mill", "office", "store", "warehouse"]);
    expect([...SUPPLIER_KINDS].sort()).toEqual(["factory", "forwarder", "mill", "packaging", "trims"]);
    expect([...MATERIAL_KINDS].sort()).toEqual(["fabric", "garment", "packaging", "semi-finished", "service", "trim"]);
    expect([...UOMS].sort()).toEqual(["kg", "m", "pcs", "roll"]);
    expect([...USER_ROLES].sort()).toEqual(["auditor", "designer", "finance", "founder", "hr", "qc", "sourcing", "store", "support", "warehouse"]);
  });

  it.each(LOCATION_KINDS)("accepts location kind %s", (kind) => {
    expect(LocationSchema.safeParse({ ...location, kind }).success).toBe(true);
  });
  it.each(SUPPLIER_KINDS)("accepts supplier kind %s", (kind) => {
    expect(SupplierSchema.safeParse({ ...supplier, kind }).success).toBe(true);
  });
  it.each(["active", "on-hold"])("accepts supplier status %s", (status) => {
    expect(SupplierSchema.safeParse({ ...supplier, status }).success).toBe(true);
  });
  it.each(MATERIAL_KINDS)("accepts material kind %s", (kind) => {
    expect(MaterialSchema.safeParse({ ...material, kind }).success).toBe(true);
  });
  it.each(UOMS)("accepts uom %s", (uom) => {
    expect(MaterialSchema.safeParse({ ...material, uom }).success).toBe(true);
  });
  it.each(USER_ROLES)("accepts role %s", (role) => {
    expect(UserSchema.safeParse({ ...user, role }).success).toBe(true);
  });
});

describe("invalid enums are rejected", () => {
  it.each([
    ["location kind", LocationSchema, { ...location, kind: "shop" }],
    ["location kind wrong case", LocationSchema, { ...location, kind: "Mill" }],
    ["supplier kind 'trim' (singular)", SupplierSchema, { ...supplier, kind: "trim" }],
    ["supplier status 'inactive'", SupplierSchema, { ...supplier, status: "inactive" }],
    ["supplier status 'on_hold'", SupplierSchema, { ...supplier, status: "on_hold" }],
    ["material kind 'trims' (plural)", MaterialSchema, { ...material, kind: "trims" }],
    ["uom 'yd'", MaterialSchema, { ...material, uom: "yd" }],
    ["uom empty string", MaterialSchema, { ...material, uom: "" }],
    ["user role 'admin'", UserSchema, { ...user, role: "admin" }],
    ["user role null", UserSchema, { ...user, role: null }],
  ] as const)("%s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("missing required fields are rejected", () => {
  it.each([
    ["company.name", CompanySchema, without(company, "name")],
    ["company.currency", CompanySchema, without(company, "currency")],
    ["company.id", CompanySchema, without(company, "id")],
    ["location.kind", LocationSchema, without(location, "kind")],
    ["location.country", LocationSchema, without(location, "country")],
    ["supplier.contacts", SupplierSchema, without(supplier, "contacts")],
    ["supplier.status", SupplierSchema, without(supplier, "status")],
    ["supplier.paymentTerms", SupplierSchema, without(supplier, "paymentTerms")],
    ["material.uom", MaterialSchema, without(material, "uom")],
    ["material.code", MaterialSchema, without(material, "code")],
    ["fx.rate", FxRateSchema, without(fx, "rate")],
    ["fx.date", FxRateSchema, without(fx, "date")],
    ["user.role", UserSchema, without(user, "role")],
    ["user.createdAt", UserSchema, without(user, "createdAt")],
  ] as const)("%s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });

  it("rejects empty strings for required names", () => {
    expect(CompanySchema.safeParse({ ...company, name: "" }).success).toBe(false);
    expect(UserSchema.safeParse({ ...user, name: "" }).success).toBe(false);
  });

  it("rejects null and undefined input", () => {
    expect(UserSchema.safeParse(null).success).toBe(false);
    expect(UserSchema.safeParse(undefined).success).toBe(false);
    expect(UserSchema.safeParse({}).success).toBe(false);
  });
});

describe("material optional conversions", () => {
  it("accepts a material with no conversions", () => {
    expect(MaterialSchema.safeParse(material).success).toBe(true);
  });
  it("accepts mPerKg and mPerRoll", () => {
    expect(MaterialSchema.safeParse({ ...material, mPerKg: 4.6, mPerRoll: 50 }).success).toBe(true);
  });
  it.each([0, -1])("rejects non-positive conversion %d", (v) => {
    expect(MaterialSchema.safeParse({ ...material, mPerKg: v }).success).toBe(false);
    expect(MaterialSchema.safeParse({ ...material, mPerRoll: v }).success).toBe(false);
  });
  it("rejects a string conversion", () => {
    expect(MaterialSchema.safeParse({ ...material, mPerKg: "4.6" }).success).toBe(false);
  });
});

describe("boundaries", () => {
  it("supplier rating 1..5 inclusive", () => {
    expect(SupplierSchema.safeParse({ ...supplier, rating: 1 }).success).toBe(true);
    expect(SupplierSchema.safeParse({ ...supplier, rating: 5 }).success).toBe(true);
    expect(SupplierSchema.safeParse({ ...supplier, rating: 0 }).success).toBe(false);
    expect(SupplierSchema.safeParse({ ...supplier, rating: 6 }).success).toBe(false);
  });
  it("supplier accepts an empty contacts array", () => {
    expect(SupplierSchema.safeParse({ ...supplier, contacts: [] }).success).toBe(true);
  });
  it("currency must be 3 upper-case letters", () => {
    expect(CompanySchema.safeParse({ ...company, currency: "inr" }).success).toBe(false);
    expect(CompanySchema.safeParse({ ...company, currency: "INRR" }).success).toBe(false);
    expect(CompanySchema.safeParse({ ...company, currency: "IN" }).success).toBe(false);
  });
  it("fx rate must be positive and date YYYY-MM-DD", () => {
    expect(FxRateSchema.safeParse({ ...fx, rate: 0 }).success).toBe(false);
    expect(FxRateSchema.safeParse({ ...fx, rate: -1 }).success).toBe(false);
    expect(FxRateSchema.safeParse({ ...fx, date: "01/12/2026" }).success).toBe(false);
    expect(FxRateSchema.safeParse({ ...fx, date: "2026-12-01T00:00:00Z" }).success).toBe(false);
  });
});

describe("ValidationError", () => {
  it("is an Error carrying fieldErrors", () => {
    const e = new ValidationError({ name: ["Required"] });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("ValidationError");
    expect(e.fieldErrors).toEqual({ name: ["Required"] });
  });
});

describe("nextNumber", () => {
  it("AC example: PO-IN-000212 -> PO-IN-000213", () => {
    expect(nextNumber("PO-IN", ["PO-IN-000212"])).toBe("PO-IN-000213");
  });
  it("empty list gives -000001", () => {
    expect(nextNumber("PO-IN", [])).toBe("PO-IN-000001");
  });
  it("only other prefixes gives -000001", () => {
    expect(nextNumber("PO-IN", ["PO-SG-000500", "GRN-000900"])).toBe("PO-IN-000001");
  });
  it("ignores a longer prefix that shares the start (PO vs PO-IN)", () => {
    expect(nextNumber("PO", ["PO-IN-000212", "PO-000003"])).toBe("PO-000004");
  });
  it("ignores a prefix without the dash separator", () => {
    expect(nextNumber("PO-IN", ["PO-INX-000999", "PO-IN000500"])).toBe("PO-IN-000001");
  });
  it("is case-sensitive on prefix", () => {
    expect(nextNumber("PO-IN", ["po-in-000050"])).toBe("PO-IN-000001");
  });
  it("handles unsorted input", () => {
    expect(nextNumber("PO-IN", ["PO-IN-000005", "PO-IN-000212", "PO-IN-000017"])).toBe("PO-IN-000213");
  });
  it("ignores malformed tails", () => {
    expect(nextNumber("PO-IN", ["PO-IN-", "PO-IN-abc", "PO-IN-0001a", "PO-IN-000002"])).toBe("PO-IN-000003");
  });
  it("increments across a padding carry (000099 -> 000100)", () => {
    expect(nextNumber("X", ["X-000099"])).toBe("X-000100");
  });
  it("boundary just below rollover: 999998 -> 999999", () => {
    expect(nextNumber("PO-IN", ["PO-IN-999998"])).toBe("PO-IN-999999");
  });
  it("rollover from 999999 continues to 1000000 (no wrap to 000000)", () => {
    expect(nextNumber("PO-IN", ["PO-IN-999999"])).toBe("PO-IN-1000000");
  });
  it("after a rollover the 7-digit number is still treated as highest", () => {
    expect(nextNumber("PO-IN", ["PO-IN-1000000", "PO-IN-999999"])).toBe("PO-IN-1000001");
  });
  it("accepts a prefix with regex special characters", () => {
    expect(nextNumber("A.B", ["AXB-000010", "A.B-000002"])).toBe("A.B-000003");
  });
  it("duplicates do not double-count", () => {
    expect(nextNumber("P", ["P-000004", "P-000004"])).toBe("P-000005");
  });
});
