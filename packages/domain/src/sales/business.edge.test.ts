// E25.1 edges: business customers, rules R1 to R3 and "Who may do it" of docs/bmad/epics/e25-e26-b2b.md.
import { describe, expect, it } from "vitest";
import { BusinessCustomerSchema, businessHistory, businessProblem, type BusinessCustomer, type BusinessCustomerInput } from "./business";

const as = (role: "founder" | "support" | "store" | "finance" | "warehouse" | "auditor") => ({ id: `u-${role}`, name: role, role });
/** The published sample GSTIN; its right check character is V. */
const GSTIN = "27AAPFU0939F1ZV";
const mh = { line: "1 Demo Road", city: "Mumbai", stateCode: "MH" as const, pin: "400001" };
const ka = { line: "8 Demo Cross", city: "Bengaluru", stateCode: "KA" as const, pin: "560038" };
const input: BusinessCustomerInput = { name: "Sample Traders", phone: "+919800020001", gstin: GSTIN, billing: mh, delivery: mh, termsDays: 0, creditLimit: 0, active: true };
const saved: BusinessCustomer = { ...input, id: "b1", createdAt: "t", updatedAt: "t", history: [] };
const add = (patch: Partial<BusinessCustomerInput>, role: Parameters<typeof as>[0] = "founder", all: BusinessCustomer[] = []) => businessProblem({ ...input, ...patch }, undefined, all, as(role));
const edit = (patch: Partial<BusinessCustomerInput>, role: Parameters<typeof as>[0], before = saved) => businessProblem({ ...before, ...patch }, before, [before], as(role));

const DETAILS = "Only people who can add and edit customers can change these details.";
const TERMS = "Only finance and the founder can change payment terms and the credit limit.";

describe("GSTIN (AC 1, 2, R1, R2)", () => {
  it("accepts the right check character and names it when it is wrong", () => {
    expect(add({})).toBeUndefined();
    expect(add({ gstin: "27AAPFU0939F1ZA" })).toBe("This GSTIN's last character is wrong. It should be V.");
  });

  it.each(["27AAPFU0939F1Z", "27AAPFU0939F1ZVV", "27aapfu0939f1zv", "27AAPFU0939F0ZV", " "])("refuses the shape of %j", (gstin) => {
    expect(add({ gstin })).toMatch(/15-character GSTIN/);
  });

  it("a GSTIN from 27 fits neither a Karnataka delivery nor a Karnataka billing address", () => {
    expect(add({ delivery: ka })).toMatch(/^The delivery address is in Karnataka/);
    expect(add({ billing: ka })).toMatch(/^The billing address is in Karnataka/);
    expect(add({ billing: ka, delivery: ka })).toMatch(/Karnataka/);
  });

  it("without a GSTIN the two addresses may be in different states", () => {
    expect(add({ gstin: undefined, delivery: ka })).toBeUndefined();
  });

  it("is used by one customer only, also when the other one is switched off", () => {
    expect(add({ name: "Copy" }, "founder", [{ ...saved, active: false }])).toBe("Sample Traders already uses this GSTIN.");
  });

  it("an edit cannot take over another customer's GSTIN", () => {
    const other = { ...saved, id: "b2", name: "Other", gstin: undefined };
    expect(businessProblem({ ...other, gstin: GSTIN }, other, [saved, other], as("support"))).toBe("Sample Traders already uses this GSTIN.");
  });

  it("customers without a GSTIN never clash, and may share a name and a mobile", () => {
    expect(add({ gstin: undefined }, "support", [{ ...saved, gstin: undefined }])).toBeUndefined();
  });
});

describe("needed fields (R1)", () => {
  it.each<[string, Partial<BusinessCustomerInput>, RegExp]>([
    ["a blank name", { name: "   " }, /name/i],
    ["no mobile", { phone: "" }, /mobile/],
    ["9 digits", { phone: "980002000" }, /mobile/],
    ["11 digits", { phone: "98000200011" }, /mobile/],
    ["a blank billing street", { billing: { ...mh, line: " " } }, /billing address/],
    ["a blank delivery city", { delivery: { ...mh, city: "" } }, /delivery address/],
    ["a 5-digit PIN", { billing: { ...mh, pin: "40000" } }, /PIN/],
    ["a 7-digit PIN", { delivery: { ...mh, pin: "4000011" } }, /PIN/],
    ["no state", { gstin: undefined, delivery: { ...mh, stateCode: "" as "MH" } }, /state of the delivery/],
    ["a wrong email", { email: "a@b" }, /email/],
  ])("refuses %s", (_, patch, text) => expect(add(patch)).toMatch(text));
});

describe("terms and limit (AC 3, R3, section 5)", () => {
  it.each([0, 180])("%d days are allowed", (termsDays) => expect(add({ termsDays })).toBeUndefined());
  it.each([-1, 181, 1.5, NaN])("%d days are refused", (termsDays) => expect(add({ termsDays })).toMatch(/0 to 180/));
  it.each([-1, -0.01, NaN, Infinity])("a limit of %d is refused", (creditLimit) => expect(add({ creditLimit })).toMatch(/0 or more/));

  it.each(["support", "store"] as const)("%s adds a customer at 0 and 0, but gives no day and no rupee", (role) => {
    expect(add({}, role)).toBeUndefined();
    expect(add({ termsDays: 1 }, role)).toBe(TERMS);
    expect(add({ creditLimit: 1 }, role)).toBe(TERMS);
  });

  it("support edits the details of a customer with terms, but cannot lower the terms to 0 either", () => {
    const withTerms = { ...saved, termsDays: 30, creditLimit: 100000 };
    expect(edit({ phone: "+919800020009" }, "support", withTerms)).toBeUndefined();
    expect(edit({ termsDays: 0 }, "support", withTerms)).toBe(TERMS);
    expect(edit({ creditLimit: 0 }, "support", withTerms)).toBe(TERMS);
  });

  it("finance changes days and limit, but no detail, does not switch off and does not add", () => {
    expect(edit({ termsDays: 30, creditLimit: 100000 }, "finance")).toBeUndefined();
    const details: Partial<BusinessCustomerInput>[] = [{ name: "X" }, { gstin: undefined }, { phone: "+919800020009" }, { email: "a@demo.example" }, { contact: "X" }, { billing: { ...mh, line: "2" } }, { delivery: { ...mh, pin: "400002" } }, { active: false }];
    for (const patch of details) expect(edit({ termsDays: 30, ...patch }, "finance"), JSON.stringify(patch)).toBe(DETAILS);
    expect(add({ termsDays: 30 }, "finance")).toBe(DETAILS);
  });

  it("finance can set terms on a stored row whose address keys are in another order", () => {
    const stored = { ...saved, billing: { pin: "400001", stateCode: "MH" as const, city: "Mumbai", line: "1 Demo Road" } };
    expect(businessProblem({ ...input, termsDays: 30 }, stored, [stored], as("finance"))).toBeUndefined();
    expect(businessHistory({ ...input, termsDays: 30 }, stored, { user: as("finance"), at: "now" })).toHaveLength(1);
  });

  it.each(["warehouse", "auditor"] as const)("%s changes nothing", (role) => {
    expect(add({}, role)).toBeDefined();
    expect(edit({ name: "X" }, role)).toBeDefined();
    expect(edit({ termsDays: 1 }, role)).toBeDefined();
  });
});

describe("history (AC 5) and stored rows", () => {
  const ctx = { user: as("finance"), at: "2026-12-27T10:00:00.000Z" };

  it("keeps earlier lines and adds from and to, also when the terms go back to 0", () => {
    const first = { at: "2026-12-01T10:00:00.000Z", by: "founder", text: "Added the customer." };
    const before = { ...saved, termsDays: 30, creditLimit: 100000, history: [first] };
    const h = businessHistory(input, before, ctx);
    expect(h[0]).toEqual(first);
    expect(h.slice(1)).toEqual([
      { at: ctx.at, by: "finance", text: "Payment terms changed from 30 to 0 days." },
      { at: ctx.at, by: "finance", text: "Credit limit changed from ₹1,00,000 to ₹0." },
    ]);
  });

  it("a save without a change writes no line", () => {
    expect(businessHistory(input, saved, ctx)).toEqual([]);
  });

  it("a stored row holds 0 to 180 whole days and no limit below 0", () => {
    const ok = (patch: object) => BusinessCustomerSchema.safeParse({ ...saved, ...patch }).success;
    expect([ok({}), ok({ gstin: undefined }), ok({ termsDays: 180 })]).toEqual([true, true, true]);
    expect([ok({ termsDays: 181 }), ok({ termsDays: 0.5 }), ok({ creditLimit: -1 })]).toEqual([false, false, false]);
  });
});
