// E3.2 edges: companyProblem (R9), CompanySchema optional fields, LocationBaseSchema state and PIN (R7).
import { describe, expect, it } from "vitest";
import { CompanySchema, LocationBaseSchema, companyProblem } from "./masters";

const NAME = "Enter the company name.";
const PAN_MSG = "Enter a 10-character PAN, like AAEZD1234A.";
const UEN_MSG = "Enter a UEN, like 201912345K.";

describe("companyProblem", () => {
  it("a blank name wins over a bad tax ID; whitespace-only and missing names both fail", () => {
    expect(companyProblem({ name: "", taxId: "bad" }, "India")).toBe(NAME);
    expect(companyProblem({ name: "   ", taxId: "bad" }, "Singapore")).toBe(NAME);
    expect(companyProblem({ taxId: "AAEZD1234A" }, "India")).toBe(NAME);
  });

  it("a blank or whitespace-only tax ID is optional", () => {
    expect(companyProblem({ name: "A", taxId: "" }, "India")).toBeNull();
    expect(companyProblem({ name: "A", taxId: "   " }, "Singapore")).toBeNull();
  });

  it("India: refuses a lowercase or mixed-case PAN", () => {
    expect(companyProblem({ name: "A", taxId: "aaezd1234a" }, "India")).toBe(PAN_MSG);
    expect(companyProblem({ name: "A", taxId: "AAEZd1234A" }, "India")).toBe(PAN_MSG);
  });

  it("India: PAN is exactly 10 characters (9 and 11 refused) in the 5-4-1 shape", () => {
    expect(companyProblem({ name: "A", taxId: "AAEZD1234A" }, "India")).toBeNull();
    expect(companyProblem({ name: "A", taxId: "AAEZD123A" }, "India")).toBe(PAN_MSG);
    expect(companyProblem({ name: "A", taxId: "AAEZD1234AB" }, "India")).toBe(PAN_MSG);
    expect(companyProblem({ name: "A", taxId: "AAEZ12345A" }, "India")).toBe(PAN_MSG);
    expect(companyProblem({ name: "A", taxId: "AAEZD12345" }, "India")).toBe(PAN_MSG);
  });

  it("trims the name and tax ID before checking", () => {
    expect(companyProblem({ name: "  ENZI  ", taxId: "  AAEZD1234A  " }, "India")).toBeNull();
    expect(companyProblem({ name: "ENZI", taxId: "\t201912345K\n" }, "Singapore")).toBeNull();
  });

  it("Singapore: accepts each of the 3 UEN forms", () => {
    expect(companyProblem({ name: "A", taxId: "53123456A" }, "Singapore")).toBeNull(); // 8 digits + letter
    expect(companyProblem({ name: "A", taxId: "201912345K" }, "Singapore")).toBeNull(); // 9 digits + letter
    for (const p of ["T", "S", "R"]) expect(companyProblem({ name: "A", taxId: `${p}09LL0001B` }, "Singapore"), p).toBeNull();
  });

  it("Singapore: UEN boundaries - 7 or 10 digits, a wrong prefix, a lowercase letter, a PAN", () => {
    for (const bad of ["1234567A", "2019123456K", "201912345", "U09LL0001B", "T09LL001B", "201912345k", "t09LL0001B", "AAEZD1234A"]) {
      expect(companyProblem({ name: "A", taxId: bad }, "Singapore"), bad).toBe(UEN_MSG);
    }
  });

  it("a PAN is not a UEN and a UEN is not a PAN", () => {
    expect(companyProblem({ name: "A", taxId: "201912345K" }, "India")).toBe(PAN_MSG);
    expect(companyProblem({ name: "A", taxId: "AAEZD1234A" }, "Singapore")).toBe(UEN_MSG);
  });

  it("a country with no tax-ID rule accepts any tax ID", () => {
    expect(companyProblem({ name: "A", taxId: "anything-at-all" }, "Germany")).toBeNull();
    expect(companyProblem({ name: "A", taxId: "x" }, "")).toBeNull();
  });
});

describe("CompanySchema", () => {
  const old = { id: "co-x", createdAt: "x", updatedAt: "x", name: "ENZI", country: "India", currency: "INR" };

  it("an old row without legalName, address or taxId still parses", () => {
    const r = CompanySchema.safeParse(old);
    expect(r.success).toBe(true);
    expect(r.success && [r.data.legalName, r.data.address, r.data.taxId]).toEqual([undefined, undefined, undefined]);
  });

  it("trims the new fields", () => {
    const r = CompanySchema.parse({ ...old, legalName: "  ENZI Pvt Ltd ", address: " Mumbai  ", taxId: " AAEZD1234A " });
    expect([r.legalName, r.address, r.taxId]).toEqual(["ENZI Pvt Ltd", "Mumbai", "AAEZD1234A"]);
  });

  it("refuses a non-string new field", () => {
    expect(CompanySchema.safeParse({ ...old, taxId: 1234 }).success).toBe(false);
  });
});

describe("LocationBaseSchema state and PIN", () => {
  const base = { id: "l1", createdAt: "x", updatedAt: "x", name: "Store", kind: "store", country: "India" };
  const ok = (extra: object) => LocationBaseSchema.safeParse({ ...base, ...extra }).success;

  it("a row with neither state nor PIN still parses (v2 rows)", () => {
    expect(ok({})).toBe(true);
  });

  it("accepts a 6-digit PIN starting 1-9, and the edges 100000 and 999999", () => {
    expect(ok({ state: "MH", pin: "400050" })).toBe(true);
    expect(ok({ pin: "100000" })).toBe(true);
    expect(ok({ pin: "999999" })).toBe(true);
  });

  it("refuses a PIN with a leading 0, 5 or 7 digits, spaces or letters, with the R7 sentence", () => {
    for (const pin of ["040005", "40005", "4000510", "400 50", "40005A", ""]) expect(ok({ pin }), pin).toBe(false);
    const r = LocationBaseSchema.safeParse({ ...base, pin: "40005" });
    expect(!r.success && r.error.issues[0].message).toBe("Enter the 6-digit PIN code, like 400050.");
    expect(!r.success && r.error.issues[0].path).toEqual(["pin"]);
  });

  it("refuses an unknown or lowercase state; accepts every seeded state", () => {
    for (const state of ["XY", "mh", "Maharashtra", ""]) expect(ok({ state }), state).toBe(false);
    for (const state of ["MH", "DL", "KA", "TG", "KL"]) expect(ok({ state }), state).toBe(true);
  });
});
