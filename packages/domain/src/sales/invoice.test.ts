import { describe, expect, it } from "vitest";
import { financialYear, nextNumber, CreditNoteSchema, TaxInvoiceSchema } from "./invoice";
import { registrationFor } from "./gst";

const MH = registrationFor("loc-hq").gstin;
const DL = registrationFor("loc-store-khan").gstin;

describe("financialYear", () => {
  it("runs April to March", () => {
    expect(financialYear("2026-12-11")).toBe("2627");
    expect(financialYear("2027-03-31")).toBe("2627");
    expect(financialYear("2027-04-01")).toBe("2728");
    expect(financialYear("2026-04-01")).toBe("2627");
    expect(financialYear("2026-03-31")).toBe("2526");
  });
});

describe("nextNumber", () => {
  it("starts each series at 1 in the plan formats", () => {
    expect(nextNumber({ gstin: MH, fy: "2627", series: "W" }, [])).toBe("MH-W-2627-000001");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "BD" }, [])).toBe("MH-BD-2627-00001");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "CN" }, [])).toBe("MH-CN-2627-00001");
  });
  it("is at most 16 characters", () => {
    for (const series of ["W", "BD", "CN"] as const) expect(nextNumber({ gstin: MH, fy: "2627", series }, [])).toHaveLength(16);
  });
  it("is consecutive and never reuses a number after a gap", () => {
    expect(nextNumber({ gstin: MH, fy: "2627", series: "W" }, ["MH-W-2627-000001", "MH-W-2627-000002"])).toBe("MH-W-2627-000003");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "W" }, ["MH-W-2627-000001", "MH-W-2627-000005"])).toBe("MH-W-2627-000006");
  });
  it("counts per GSTIN, financial year and series", () => {
    const existing = ["MH-W-2627-000007", "MH-BD-2627-00003", "MH-W-2526-000009", "DL-W-2627-000004"];
    expect(nextNumber({ gstin: MH, fy: "2627", series: "W" }, existing)).toBe("MH-W-2627-000008");
    expect(nextNumber({ gstin: DL, fy: "2627", series: "W" }, existing)).toBe("DL-W-2627-000005");
    expect(nextNumber({ gstin: MH, fy: "2728", series: "W" }, existing)).toBe("MH-W-2728-000001");
  });
  it("refuses a full series and an unknown GSTIN", () => {
    expect(() => nextNumber({ gstin: MH, fy: "2627", series: "BD" }, ["MH-BD-2627-99999"])).toThrow();
    expect(() => nextNumber({ gstin: "00X", fy: "2627", series: "W" }, [])).toThrow();
  });
});

const line = { description: "Pace Tee", hsn: "6109", qty: 1, taxable: 2380, rate: 5, cgst: 59.5, sgst: 59.5, igst: 0, total: 2499 };
const doc = {
  id: "inv-1",
  number: "MH-W-2627-000001",
  date: "2026-12-11",
  supplierGstin: MH,
  supplierAddress: "Bhiwandi",
  recipient: { name: "Asha", address: "Pune" },
  placeOfSupply: { name: "Maharashtra", stateCode: "27" },
  lines: [line],
  totals: { taxable: 2380, cgst: 59.5, sgst: 59.5, igst: 0, total: 2499 },
};

describe("schemas", () => {
  it("accepts a tax invoice and rejects one with no lines or a long number", () => {
    expect(TaxInvoiceSchema.safeParse(doc).success).toBe(true);
    expect(TaxInvoiceSchema.safeParse({ ...doc, lines: [] }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, number: "MH-W-2627-0000001" }).success).toBe(false);
  });
  it("needs the original invoice number and date on a credit note", () => {
    expect(CreditNoteSchema.safeParse(doc).success).toBe(false);
    expect(CreditNoteSchema.safeParse({ ...doc, originalInvoiceNumber: "MH-W-2627-000001", originalInvoiceDate: "2026-12-11" }).success).toBe(true);
  });
});

describe("number and schema checks", () => {
  it("ignores malformed existing numbers", () => {
    expect(nextNumber({ gstin: MH, fy: "2627", series: "W" }, ["MH-W-2627-ABC", "MH-W-2627-12", "MH-W-2627-0000099", "MH-W-2627-000002"])).toBe("MH-W-2627-000003");
  });
  it("throws on a financial year that is not 4 digits", () => {
    for (const fy of ["26", "20267", "abcd", ""]) expect(() => nextNumber({ gstin: MH, fy, series: "W" }, [])).toThrow();
  });
  it("checks the GSTIN format of the supplier and the recipient", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, supplierGstin: "x".repeat(15) }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, recipient: { ...doc.recipient, gstin: "bad" } }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, recipient: { ...doc.recipient, gstin: DL } }).success).toBe(true);
  });
});
