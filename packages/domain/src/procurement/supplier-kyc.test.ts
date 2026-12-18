import { describe, expect, it } from "vitest";
import { ACTIONS, can } from "../access";
import { PriceListSchema } from "./price-list";
import { SupplierInputSchema, SupplierSchema, type Supplier } from "../masters";
import { draftPos, pickProblem, type PickedBuy } from "./suggested-po";
import { approveProblem, awaitingApproval, kycChecklist, kycGaps, msmeDueProblem, msmePayBy, termDays } from "./supplier-kyc";

const T = "2026-01-01T00:00:00.000Z";
const mill = (x: Partial<Supplier> = {}): Supplier => ({
  id: "s1", createdAt: T, updatedAt: T, name: "Metro Trims", kind: "trims", country: "India", currency: "INR", paymentTerms: "Net 30",
  contacts: [{ name: "A", phone: "9999999999" }], gstin: "27ABCDE1234F1Z5", msme: "micro", udyam: "UDYAM-MH-19-0012345",
  bank: { accountName: "M", accountNo: "1", ifsc: "HDFC0001234", changedBy: "u1", verifiedBy: "u2" }, status: "active", rating: 4, ...x,
} as Supplier);
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const founder = { role: "founder" as const };

describe("supplier KYC", () => {
  it("lists gaps in order (R2 worked example)", () => {
    const s = mill({ bank: { accountName: "M", accountNo: "1", ifsc: "HDFC0001234", changedBy: "u1" } });
    expect(kycGaps(s)).toEqual(["Add their PAN.", "Have a second person verify their bank details."]);
    expect(kycChecklist(s).map((i) => i.label)).toEqual(["GSTIN", "PAN", "MSME status", "Bank details", "Bank verified by a second person", "Contact"]);
  });
  it("a foreign mill has only items 4-6", () => {
    expect(kycChecklist(mill({ country: " india " })).length).toBe(6);
    const f = mill({ country: "Turkey", gstin: undefined, msme: undefined, bank: undefined, contacts: [] });
    expect(kycGaps(f)).toEqual(["Add their bank details.", "Have a second person verify their bank details.", "Add a contact with an email or a phone number."]);
  });
  it("approveProblem sentences in order", () => {
    const p = mill({ onboarding: "pending", pan: undefined });
    expect(approveProblem(p, { role: "sourcing" })).toBe("Only the founder approves new suppliers.");
    expect(approveProblem(mill(), founder)).toBe("Metro Trims is already approved.");
    expect(approveProblem(p, founder)).toBe("Finish the checklist first. Add their PAN.");
    expect(approveProblem(mill({ onboarding: "pending", pan: "ABCDE1234F" }), founder)).toBeNull();
  });
  it("awaitingApproval", () => {
    expect(awaitingApproval(mill())).toBeNull();
    expect(awaitingApproval(mill({ onboarding: "pending" }))).toBe("Metro Trims is waiting for approval. The founder approves new suppliers before their first order.");
  });
  it("supplier.approve is founder only", () => {
    expect(ACTIONS.find((a) => a.key === "supplier.approve")?.roles).toEqual(["founder"]);
    expect(can({ role: "sourcing" }, "supplier.approve")).toBe(false);
  });
});

describe("Udyam", () => {
  const input = (x: object) => SupplierInputSchema.safeParse({ ...mill(), ...x });
  it("accepts a trimmed, lower-case number only after normalising; refuses bad shapes", () => {
    expect(input({ udyam: "UDYAM-MH-19-0012345" }).success).toBe(true);
    const bad = input({ udyam: "UDYAM-MH-19-12345" });
    expect(bad.success ? "" : bad.error.issues[0]).toMatchObject({ path: ["udyam"], message: "Enter a Udyam number like UDYAM-MH-19-0012345." });
    expect(input({ udyam: "UDYAM-M1-19-0012345" }).success).toBe(false);
    expect(input({ udyam: " " }).error?.issues[0].message).toBe("Enter the Udyam registration number.");
    expect(input({ udyam: "udyam-mh-19-0012345 " }).data?.udyam).toBe("UDYAM-MH-19-0012345");
    expect(input({ udyam: undefined }).error?.issues[0].message).toBe("Enter the Udyam registration number.");
  });
  it("no or unset needs no Udyam", () => {
    expect(input({ msme: "no", udyam: undefined }).success).toBe(true);
    expect(input({ msme: undefined, udyam: undefined }).success).toBe(true);
  });
  it("old rows parse", () => {
    expect(SupplierSchema.safeParse({ ...mill(), msme: undefined, udyam: undefined }).success).toBe(true);
  });
});

describe("MSME pay-by", () => {
  it("termDays", () => {
    expect(termDays("Net 30 days after delivery")).toBe(30);
    expect(termDays("LC at sight")).toBeNull();
  });
  it("R6 examples", () => {
    const s = mill();
    const pay = msmePayBy(s, "Net 30", "2026-11-24")!;
    expect(pay).toEqual({ payBy: "2027-01-08", acceptedOn: "2026-11-24", limitDays: 45 });
    expect(msmeDueProblem("2027-01-08", s, pay, fmt)).toBeNull();
    expect(msmeDueProblem("2027-01-09", s, pay, fmt)).toBe("Metro Trims is a micro enterprise (MSME), so pay by 8 Jan: 45 days after the goods arrived on 24 Nov.");
    expect(msmePayBy(s, "Net 60", "2026-11-24")!.payBy).toBe("2027-01-08");
    const small = mill({ msme: "small" });
    const adv = msmePayBy(small, "Advance", "2026-12-01")!;
    expect(adv.payBy).toBe("2026-12-16");
    expect(msmeDueProblem("2026-12-17", small, adv, fmt)).toBe("Metro Trims is a small enterprise (MSME), so pay by 16 Dec: 15 days after the goods arrived on 1 Dec.");
    expect(msmePayBy(mill({ msme: "medium" }), "Net 45", "2026-11-24")).toBeNull();
    expect(msmePayBy(mill({ msme: "no" }), "Net 45", "2026-11-24")).toBeNull();
    expect(msmePayBy(mill({ msme: undefined }), "Net 45", "2026-11-24")).toBeNull();
    expect(msmePayBy(mill({ country: "Turkey" }), "Net 45", "2026-11-24")).toBeNull();
    expect(msmeDueProblem("2030-01-01", s, null, fmt)).toBeNull();
  });
});

describe("suggested buys", () => {
  const pick: PickedBuy = { materialId: "m1", materialCode: "TRM-1", locationId: "l1", uom: "m", suggestedQty: 10, why: "Low.", qty: 10, supplierId: "s1" };
  it("refuses pending after hold", () => {
    expect(pickProblem(pick, [mill({ onboarding: "pending" })])).toBe("Metro Trims is waiting for approval: pick another supplier for TRM-1.");
    expect(pickProblem(pick, [mill({ onboarding: "pending", status: "on-hold" })])).toBe("Metro Trims is on hold: pick another supplier for TRM-1.");
    expect(pickProblem(pick, [mill()])).toBeNull();
  });
  const ctx = (leadDays?: number) => ({
    suppliers: [mill()], pos: [], fx: [], user: { id: "u", name: "U" }, at: T, today: "2026-12-18", companyOf: () => "c1",
    priceLists: [{ id: "p", createdAt: T, updatedAt: T, supplierId: "s1", materialId: "m1", rate: 5, currency: "INR", validFrom: "2026-01-01", leadDays }],
  });
  it("uses the row's lead days, else 21", () => {
    const r = draftPos([pick], ctx(30));
    expect(r.ok && r.orders[0].lines[0].dueDate).toBe("2027-01-17");
    const n = draftPos([pick], { ...ctx(), priceLists: [] });
    expect(n.ok && n.orders[0].lines[0].dueDate).toBe("2027-01-08");
  });
  it("price list lead days 1-365 whole", () => {
    const row = ctx(30).priceLists[0];
    for (const d of [0, 366, 1.5]) expect(PriceListSchema.safeParse({ ...row, leadDays: d }).error?.issues[0].message).toBe("Enter lead time as whole days from 1 to 365.");
    expect(PriceListSchema.safeParse({ ...row, leadDays: 365 }).success).toBe(true);
  });
});
