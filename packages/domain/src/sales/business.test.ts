import { describe, expect, it } from "vitest";
import { businessHistory, businessProblem, type BusinessCustomer, type BusinessCustomerInput } from "./business";
import { gstinCheckChar } from "./gst";

const founder = { id: "u1", name: "Founder", role: "founder" as const };
const support = { id: "u2", name: "Neha", role: "support" as const };
const finance = { id: "u3", name: "Meera", role: "finance" as const };
const gstin = (first14: string) => `${first14}${gstinCheckChar(first14)}`;
const mh = { line: "1 Demo Road", city: "Mumbai", stateCode: "MH" as const, pin: "400001" };
const next: BusinessCustomerInput = { name: "Sample Traders", phone: "+919800020001", gstin: gstin("27AABCS1234F1Z"), billing: mh, delivery: mh, termsDays: 0, creditLimit: 0, active: true };
const saved: BusinessCustomer = { ...next, id: "b1", createdAt: "t", updatedAt: "t", history: [] };

describe("businessProblem", () => {
  it("accepts a good form", () => expect(businessProblem(next, undefined, [], support)).toBeUndefined());

  it("names the right check character", () => {
    const right = next.gstin!.slice(14);
    const wrong = next.gstin!.slice(0, 14) + (right === "A" ? "B" : "A");
    expect(businessProblem({ ...next, gstin: wrong }, undefined, [], founder)).toBe(`This GSTIN's last character is wrong. It should be ${right}.`);
  });

  it("refuses a delivery address in another state than the GSTIN", () => {
    expect(businessProblem({ ...next, delivery: { ...mh, stateCode: "KA" } }, undefined, [], founder)).toBe("The delivery address is in Karnataka, but this GSTIN is from another state (27).");
  });

  it("uses a GSTIN once, and not against itself", () => {
    expect(businessProblem(next, undefined, [saved], founder)).toBe("Sample Traders already uses this GSTIN.");
    expect(businessProblem(next, saved, [saved], founder)).toBeUndefined();
  });

  it("keeps terms for finance and the founder, and details for customer staff", () => {
    const terms = { ...next, termsDays: 30 };
    const refusal = "Only finance and the founder can change payment terms and the credit limit.";
    expect(businessProblem(terms, undefined, [], support)).toBe(refusal);
    expect(businessProblem({ ...next, creditLimit: 1 }, saved, [saved], support)).toBe(refusal);
    expect(businessProblem(terms, saved, [saved], finance)).toBeUndefined();
    expect(businessProblem({ ...next, name: "Other" }, saved, [saved], finance)).toBeDefined();
  });
});

describe("businessHistory", () => {
  it("writes from and to for the terms", () => {
    const h = businessHistory({ ...next, termsDays: 30, creditLimit: 100000 }, saved, { user: finance, at: "now" });
    expect(h.map((e) => e.text)).toEqual(["Payment terms changed from 0 to 30 days.", "Credit limit changed from ₹0 to ₹1,00,000."]);
  });
});
