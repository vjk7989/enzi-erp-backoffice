// E10.1 edges: Udyam shapes, India detection, checklist order, approve precedence, termDays,
// MSME pay-by boundaries and date crossings, hold before pending, lead-day fallbacks, seeds.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACTIONS, can } from "../access";
import { SupplierInputBaseSchema, SupplierInputSchema, USER_ROLES, type Supplier } from "../masters";
import { PriceListSchema, type PriceListEntry } from "./price-list";
import { draftPos, pickProblem, type PickedBuy } from "./suggested-po";
import { approveProblem, kycChecklist, kycGaps, msmeDueProblem, msmePayBy, termDays } from "./supplier-kyc";

const T = "2026-01-01T00:00:00.000Z";
const mill = (x: Partial<Supplier> = {}): Supplier =>
  ({
    id: "s1", createdAt: T, updatedAt: T, name: "Metro Trims", kind: "trims", country: "India", currency: "INR", paymentTerms: "Net 30",
    contacts: [{ name: "A", phone: "9999999999" }], gstin: "27ABCDE1234F1Z5", pan: "ABCDE1234F", msme: "micro", udyam: "UDYAM-MH-19-0012345",
    bank: { accountName: "M", accountNo: "1", ifsc: "HDFC0001234", changedBy: "u1", verifiedBy: "u2" }, status: "active", rating: 4, ...x,
  }) as Supplier;
const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const BAD = "Enter a Udyam number like UDYAM-MH-19-0012345.";
const BLANK = "Enter the Udyam registration number.";
const input = (x: object) => SupplierInputSchema.safeParse({ ...mill(), ...x });
const udyamIssue = (x: object) => input(x).error?.issues.find((i) => i.path[0] === "udyam")?.message;

describe("Udyam (R5)", () => {
  it("normalises lower case with spaces around it", () => {
    expect(input({ udyam: "  udyam-gj-22-0001234\t" }).data?.udyam).toBe("UDYAM-GJ-22-0001234");
  });
  it("refuses a 5-digit tail, a digit in the state part, a missing prefix and an 8-digit tail with the bad-shape sentence", () => {
    for (const u of ["UDYAM-MH-19-12345", "UDYAM-M1-19-0012345", "MH-19-0012345", "UDYAM-MH-19-00123456", "UDYAM MH 19 0012345"]) expect(udyamIssue({ udyam: u }), u).toBe(BAD);
  });
  it("blank after trimming gives the blank sentence; micro, small and medium without one are refused", () => {
    expect(udyamIssue({ udyam: "   " })).toBe(BLANK);
    for (const msme of ["micro", "small", "medium"] as const) expect(udyamIssue({ msme, udyam: undefined }), msme).toBe(BLANK);
  });
  it('msme "no" needs no Udyam and the base schema (form) omit does not throw', () => {
    expect(input({ msme: "no", udyam: undefined }).success).toBe(true);
    expect(() => SupplierInputBaseSchema.omit({ id: true, createdAt: true, updatedAt: true })).not.toThrow();
    const form = SupplierInputBaseSchema.omit({ id: true, createdAt: true, updatedAt: true });
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = mill({ msme: "no", udyam: undefined });
    expect(form.safeParse(rest).success).toBe(true);
  });
});

describe("KYC checklist (R2) and approve (R3)", () => {
  it("India is case-insensitive and trimmed; anything else keeps only items 4-6", () => {
    for (const c of ["INDIA", " india", "India "]) expect(kycChecklist(mill({ country: c })).map((i) => i.label)[0], c).toBe("GSTIN");
    for (const c of ["Indian", "Bharat", ""]) expect(kycChecklist(mill({ country: c })).map((i) => i.label), c).toEqual(["Bank details", "Bank verified by a second person", "Contact"]);
  });
  it("an Indian supplier with nothing has all six gaps in R2 order", () => {
    const s = mill({ gstin: undefined, pan: undefined, msme: undefined, udyam: undefined, bank: undefined, contacts: [] });
    expect(kycGaps(s)).toEqual([
      "Add their GSTIN.", "Add their PAN.", "Choose their MSME status.", "Add their bank details.",
      "Have a second person verify their bank details.", "Add a contact with an email or a phone number.",
    ]);
  });
  it("a contact with only an email is done; blank email and phone are not", () => {
    expect(kycChecklist(mill({ contacts: [{ name: "B", email: "b@x.in" }] })).at(-1)?.done).toBe(true);
    expect(kycChecklist(mill({ contacts: [{ name: "B", email: "  ", phone: "" }] })).at(-1)?.done).toBe(false);
    expect(kycChecklist(mill({ msme: "no", udyam: undefined }))[2].done).toBe(true);
  });
  it("precedence: not founder beats already approved beats gaps; null and inactive users are refused", () => {
    const gappy = mill({ pan: undefined, bank: undefined });
    expect(approveProblem(gappy, { role: "sourcing" })).toBe("Only the founder approves new suppliers.");
    expect(approveProblem(mill({ onboarding: "pending" }), null)).toBe("Only the founder approves new suppliers.");
    expect(approveProblem(mill({ onboarding: "pending" }), { role: "founder", status: "inactive" })).toBe("Only the founder approves new suppliers.");
    expect(approveProblem(gappy, { role: "founder" })).toBe("Metro Trims is already approved.");
    expect(approveProblem({ ...gappy, onboarding: "pending" }, { role: "founder" })).toBe("Finish the checklist first. Add their PAN.");
  });
  it("supplier.approve is founder only (every other role refused)", () => {
    const a = ACTIONS.find((x) => x.key === "supplier.approve");
    expect(a?.roles).toEqual(["founder"]);
    expect(a?.area).toBe("buying");
    expect(can({ role: "founder" }, "supplier.approve")).toBe(true);
    for (const role of USER_ROLES.filter((r) => r !== "founder")) expect(can({ role }, "supplier.approve"), role).toBe(false);
  });
});

describe("MSME pay-by (R6)", () => {
  it("termDays reads Net N in any case, else null", () => {
    expect(termDays("Net 30 days after delivery")).toBe(30);
    expect(termDays("net 45")).toBe(45);
    expect(termDays("Advance")).toBeNull();
    expect(termDays("LC at sight")).toBeNull();
    expect(termDays("")).toBeNull();
  });
  it("exactly payBy passes, one day after is refused; acceptedOn (latest receipt or invoice date, chosen by the caller) is counted as given", () => {
    const s = mill();
    const pay = msmePayBy(s, s.paymentTerms, "2026-11-24");
    expect(pay?.payBy).toBe("2027-01-08");
    expect(msmeDueProblem("2027-01-08", s, pay, fmt)).toBeNull();
    expect(msmeDueProblem("2027-01-09", s, pay, fmt)).toContain("so pay by 8 Jan: 45 days after the goods arrived on 24 Nov.");
    expect(msmeDueProblem("2026-12-25", s, pay, fmt)).toBeNull();
    // Choosing the latest posted receipt (or the invoice date) is the caller's job (E10.3); msmePayBy counts from what it is given.
    const latest = ["2026-11-10", "2026-11-24", "2026-11-17"].sort().at(-1)!;
    expect(msmePayBy(mill(), "Net 30", latest)).toEqual({ payBy: "2027-01-08", acceptedOn: "2026-11-24", limitDays: 45 });
    expect(msmePayBy(mill({ msme: "small" }), "Advance", "2026-12-01")).toEqual({ payBy: "2026-12-16", acceptedOn: "2026-12-01", limitDays: 15 });
  });
  it("medium, no, unset and foreign give null and never refuse; India detection is trimmed", () => {
    for (const msme of ["medium", "no", undefined] as const) expect(msmePayBy(mill({ msme }), "Net 45", "2026-11-24"), String(msme)).toBeNull();
    expect(msmePayBy(mill({ country: "Turkey" }), "Net 45", "2026-11-24")).toBeNull();
    expect(msmePayBy(mill({ country: " INDIA " }), "Net 45", "2026-11-24")?.limitDays).toBe(45);
    expect(msmeDueProblem("2027-01-18", mill({ msme: "medium" }), null, fmt)).toBeNull();
  });
  it("crosses month, year and a leap February", () => {
    expect(msmePayBy(mill(), "Advance", "2026-12-20")?.payBy).toBe("2027-01-04");
    expect(msmePayBy(mill(), "Net 30", "2026-12-31")?.payBy).toBe("2027-02-14");
    expect(msmePayBy(mill(), "Net 30", "2028-02-01")?.payBy).toBe("2028-03-17");
    expect(msmePayBy(mill(), "Advance", "2027-02-20")?.payBy).toBe("2027-03-07");
  });
});

describe("suggested buys: hold, pending and lead days (R4, R9)", () => {
  const pick = (x: Partial<PickedBuy> = {}): PickedBuy => ({ materialId: "m1", materialCode: "TRM-1", locationId: "l1", uom: "m", suggestedQty: 10, why: "Low.", qty: 10, supplierId: "s1", ...x });
  const row = (x: Partial<PriceListEntry> = {}): PriceListEntry => ({ id: "p", createdAt: T, updatedAt: T, supplierId: "s1", materialId: "m1", rate: 5, currency: "INR", validFrom: "2026-01-01", ...x });
  const ctx = (priceLists: PriceListEntry[], leadDays?: number) => ({
    suppliers: [mill()], pos: [], fx: [], user: { id: "u", name: "U" }, at: T, today: "2026-12-18", companyOf: () => "c1", priceLists, leadDays,
  });
  const due = (r: ReturnType<typeof draftPos>) => (r.ok ? r.orders.flatMap((o) => o.lines.map((l) => l.dueDate)) : r.error);

  it("on hold and pending gives the hold sentence first", () => {
    expect(pickProblem(pick(), [mill({ status: "on-hold", onboarding: "pending" })])).toBe("Metro Trims is on hold: pick another supplier for TRM-1.");
    expect(due(draftPos([pick()], { ...ctx([]), suppliers: [mill({ onboarding: "pending" })] }))).toBe("Metro Trims is waiting for approval: pick another supplier for TRM-1.");
  });
  it("the row's leadDays beats ctx.leadDays; R9 worked dates for 10 and 7 days", () => {
    expect(due(draftPos([pick()], ctx([row({ leadDays: 10 })], 50)))).toEqual(["2026-12-28"]);
    expect(due(draftPos([pick()], ctx([row({ leadDays: 7 })])))).toEqual(["2026-12-25"]);
  });
  it("no row (or a row without leadDays, or an expired row) uses ctx.leadDays, else 21", () => {
    expect(due(draftPos([pick()], ctx([], 10)))).toEqual(["2026-12-28"]);
    expect(due(draftPos([pick()], ctx([row()], 10)))).toEqual(["2026-12-28"]);
    expect(due(draftPos([pick()], ctx([])))).toEqual(["2027-01-08"]);
    expect(due(draftPos([pick()], ctx([row({ leadDays: 5, validTo: "2026-12-17" })])))).toEqual(["2027-01-08"]);
    // Two lines on one order keep their own lead days.
    const r = draftPos([pick(), pick({ materialId: "m2", materialCode: "TRM-2" })], ctx([row({ leadDays: 30 }), row({ id: "p2", materialId: "m2" })]));
    expect(due(r)).toEqual(["2027-01-17", "2027-01-08"]);
  });
  it("price-list leadDays: 1 and 365 pass; 0, 1.5, 366 and -1 give the R9 sentence on path leadDays", () => {
    for (const d of [1, 365]) expect(PriceListSchema.safeParse(row({ leadDays: d })).success, String(d)).toBe(true);
    expect(PriceListSchema.safeParse(row()).success).toBe(true);
    for (const d of [0, 1.5, 366, -1]) {
      const issue = PriceListSchema.safeParse(row({ leadDays: d })).error?.issues[0];
      expect(issue, String(d)).toMatchObject({ path: ["leadDays"], message: "Enter lead time as whole days from 1 to 365." });
    }
  });
});

describe("seeds (AC 1)", () => {
  it("the 15 seed suppliers and 12 price-list rows still parse", () => {
    const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8")) as Record<string, unknown>[];
    const suppliers = read("../../../../apps/web/src/data/seed/suppliers.json");
    expect(suppliers).toHaveLength(15);
    for (const s of suppliers) expect(SupplierInputSchema.safeParse({ createdAt: T, updatedAt: T, ...s }).error?.issues, String(s.id)).toBeUndefined();
    const lists = read("../../../../apps/web/src/data/seed/buying/price-lists.json");
    expect(lists).toHaveLength(12);
    for (const p of lists) expect(PriceListSchema.safeParse({ createdAt: T, updatedAt: T, ...p }).error?.issues, String(p.id)).toBeUndefined();
  });
});
