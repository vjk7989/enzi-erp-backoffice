// S3.1.3 edge cases: financial year, invoice numbering, Rule 46/53 schemas.
import { describe, expect, it } from "vitest";
import { GST_REGISTRATIONS, registrationFor } from "./gst";
import { CreditNoteSchema, NUMBER_SERIES, TaxInvoiceSchema, financialYear, nextNumber } from "./invoice";

const MH = registrationFor("loc-hq").gstin;
const DL = registrationFor("loc-store-khan").gstin;
const KA = registrationFor("loc-store-indira").gstin;
const TG = registrationFor("loc-store-jubilee").gstin;

describe("financialYear edges", () => {
  it("31 Mar 23:59 local is the old year, 1 Apr 00:00 local is the new one", () => {
    expect(financialYear("2027-03-31T23:59:59")).toBe("2627");
    expect(financialYear("2027-04-01T00:00:00")).toBe("2728");
  });
  it("a date-only string and a local timestamp of the same day agree", () => {
    expect(financialYear("2026-12-11")).toBe(financialYear("2026-12-11T10:30:00"));
  });
  it("reads the calendar date in the string, not the instant: a UTC timestamp of 1 Apr 00:00 IST is still 2627 (recorded)", () => {
    // 2027-04-01T00:00 IST is 2027-03-31T18:30Z; callers must pass the local date, not toISOString().
    expect(financialYear("2027-03-31T18:30:00.000Z")).toBe("2627");
  });
  it("a Date object is not accepted (type is string); at runtime it throws (recorded)", () => {
    expect(() => financialYear(new Date(2026, 11, 11) as unknown as string)).toThrow();
  });
  it("crosses the century: 2099-12 is 9900, 2100-03-31 is 9900, 2100-04-01 is 0001", () => {
    expect(financialYear("2099-12-31")).toBe("9900");
    expect(financialYear("2100-03-31")).toBe("9900");
    expect(financialYear("2100-04-01")).toBe("0001");
    expect(financialYear("2000-01-01")).toBe("9900");
    expect(financialYear("2000-04-01")).toBe("0001");
  });
  it("January to March belong to the previous start year", () => {
    expect(financialYear("2027-01-01")).toBe("2627");
    expect(financialYear("2026-04-30")).toBe("2627");
  });
  it("always returns 4 digits for valid dates", () => {
    for (let y = 2001; y <= 2120; y++) {
      for (const m of ["01", "03", "04", "12"]) expect(financialYear(`${y}-${m}-15`)).toMatch(/^\d{4}$/);
    }
  });
});

describe("nextNumber edges", () => {
  const W = { gstin: MH, fy: "2627", series: "W" } as const;

  it("an empty list starts at 1 for every GSTIN and series", () => {
    for (const reg of GST_REGISTRATIONS) {
      for (const series of NUMBER_SERIES) {
        const n = nextNumber({ gstin: reg.gstin, fy: "2627", series }, []);
        expect(n.startsWith(`${reg.state}-${series}-2627-`)).toBe(true);
        expect(Number(n.split("-")[3])).toBe(1);
      }
    }
  });
  it("every number for every series and state is exactly 16 characters, first and last", () => {
    for (const gstin of [MH, DL, KA, TG]) {
      expect(nextNumber({ gstin, fy: "2627", series: "W" }, [])).toHaveLength(16);
      expect(nextNumber({ gstin, fy: "2627", series: "BD" }, [])).toHaveLength(16);
      expect(nextNumber({ gstin, fy: "2627", series: "CN" }, [])).toHaveLength(16);
    }
    expect(nextNumber(W, ["MH-W-2627-999998"])).toBe("MH-W-2627-999999");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "BD" }, ["MH-BD-2627-99998"])).toBe("MH-BD-2627-99999");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "CN" }, ["MH-CN-2627-99998"])).toBe("MH-CN-2627-99999");
    expect(nextNumber(W, ["MH-W-2627-999998"])).toHaveLength(16);
  });
  it("W uses 6 digits, BD and CN use 5", () => {
    expect(nextNumber(W, []).split("-")[3]).toHaveLength(6);
    expect(nextNumber({ gstin: MH, fy: "2627", series: "BD" }, []).split("-")[3]).toHaveLength(5);
    expect(nextNumber({ gstin: MH, fy: "2627", series: "CN" }, []).split("-")[3]).toHaveLength(5);
  });
  it("unsorted existing numbers still give max + 1", () => {
    expect(nextNumber(W, ["MH-W-2627-000009", "MH-W-2627-000002", "MH-W-2627-000011", "MH-W-2627-000001"])).toBe("MH-W-2627-000012");
  });
  it("numbers of another series, FY or state are ignored", () => {
    const existing = ["MH-BD-2627-00050", "MH-CN-2627-00070", "MH-W-2526-000900", "DL-W-2627-000400", "KA-W-2627-000300"];
    expect(nextNumber(W, existing)).toBe("MH-W-2627-000001");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "BD" }, existing)).toBe("MH-BD-2627-00051");
    expect(nextNumber({ gstin: MH, fy: "2627", series: "CN" }, existing)).toBe("MH-CN-2627-00071");
  });
  it("a gap is never backfilled", () => {
    expect(nextNumber(W, ["MH-W-2627-000003"])).toBe("MH-W-2627-000004");
    expect(nextNumber(W, ["MH-W-2627-000001", "MH-W-2627-000100"])).toBe("MH-W-2627-000101");
  });
  it("duplicates in the list do not matter", () => {
    expect(nextNumber(W, ["MH-W-2627-000004", "MH-W-2627-000004"])).toBe("MH-W-2627-000005");
  });
  it("throws when the series is full, for each width", () => {
    expect(() => nextNumber(W, ["MH-W-2627-999999"])).toThrow();
    expect(() => nextNumber({ gstin: MH, fy: "2627", series: "BD" }, ["MH-BD-2627-99999"])).toThrow();
    expect(() => nextNumber({ gstin: MH, fy: "2627", series: "CN" }, ["MH-CN-2627-99999"])).toThrow();
  });
  it("a full series in another FY does not block this FY", () => {
    expect(nextNumber(W, ["MH-W-2526-999999"])).toBe("MH-W-2627-000001");
  });
  it("throws on an unknown GSTIN, even a format-valid one or one in lowercase", () => {
    expect(() => nextNumber({ ...W, gstin: "" }, [])).toThrow();
    expect(() => nextNumber({ ...W, gstin: "24AAEZD1234A1Z5" }, [])).toThrow();
    expect(() => nextNumber({ ...W, gstin: MH.toLowerCase() }, [])).toThrow();
  });
  it("a non-numeric malformed number with the prefix is ignored", () => {
    expect(nextNumber(W, ["MH-W-2627-", "MH-W-2627-abc", "MH-W-2627-00000x"])).toBe("MH-W-2627-000001");
  });
  it("malformed numbers that JS reads as numbers (1e3, 0x10, ' 5', Infinity) are ignored too", () => {
    expect(nextNumber(W, ["MH-W-2627-1e3"])).toBe("MH-W-2627-000001");
    expect(nextNumber(W, ["MH-W-2627-0x10"])).toBe("MH-W-2627-000001");
    expect(nextNumber(W, ["MH-W-2627- 5"])).toBe("MH-W-2627-000001");
    expect(() => nextNumber(W, ["MH-W-2627-Infinity"])).not.toThrow();
  });
  it("a malformed fy can never produce a number that is not 16 characters", () => {
    for (const fy of ["", "262", "26270", "2627-"]) {
      let n: string | undefined;
      try {
        n = nextNumber({ ...W, fy }, []);
      } catch {
        n = undefined; // refusing is fine
      }
      if (n !== undefined) expect(n, `fy ${JSON.stringify(fy)}`).toHaveLength(16);
    }
  });
  it("does not mutate the existing list or the scope", () => {
    const existing = Object.freeze(["MH-W-2627-000003", "MH-W-2627-000001"]);
    const scope = Object.freeze({ ...W });
    expect(nextNumber(scope, existing)).toBe("MH-W-2627-000004");
    expect(existing).toEqual(["MH-W-2627-000003", "MH-W-2627-000001"]);
    expect(scope).toEqual(W);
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
const cn = { ...doc, number: "MH-CN-2627-00001", originalInvoiceNumber: "MH-W-2627-000001", originalInvoiceDate: "2026-12-11" };

describe("TaxInvoiceSchema edges", () => {
  it("refuses a line with a missing or empty HSN", () => {
    const { hsn: _hsn, ...noHsn } = line;
    expect(TaxInvoiceSchema.safeParse({ ...doc, lines: [noHsn] }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, lines: [{ ...line, hsn: "" }] }).success).toBe(false);
  });
  it("refuses a missing or wrong-length supplier GSTIN", () => {
    const { supplierGstin: _g, ...noGstin } = doc;
    expect(TaxInvoiceSchema.safeParse(noGstin).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, supplierGstin: MH.slice(0, 14) }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, supplierGstin: `${MH}0` }).success).toBe(false);
  });
  it("refuses a 15-character supplier GSTIN in a bad format", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, supplierGstin: "ABCDEFGHIJKLMNO" }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, supplierGstin: MH.toLowerCase() }).success).toBe(false);
  });
  it("refuses a recipient GSTIN in a bad format, accepts none", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, recipient: { ...doc.recipient, gstin: "x" } }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, recipient: { name: "Asha", address: "Pune" } }).success).toBe(true);
  });
  it("number: 16 characters accepted, 17 refused, missing refused", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, number: "MH-BD-2627-00001" }).success).toBe(true);
    expect(TaxInvoiceSchema.safeParse({ ...doc, number: "MH-BD-2627-000001" }).success).toBe(false);
    const { number: _n, ...noNumber } = doc;
    expect(TaxInvoiceSchema.safeParse(noNumber).success).toBe(false);
  });
  it("refuses a date that is not YYYY-MM-DD", () => {
    for (const date of ["11-12-2026", "2026-12-11T00:00:00", "", "2026/12/11"]) {
      expect(TaxInvoiceSchema.safeParse({ ...doc, date }).success, date).toBe(false);
    }
  });
  it("refuses a place of supply without a 2-digit state code", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, placeOfSupply: { name: "Maharashtra", stateCode: "MH0" } }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, placeOfSupply: { name: "", stateCode: "27" } }).success).toBe(false);
  });
  it("refuses negative money, zero or fractional qty", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, lines: [{ ...line, taxable: -1 }] }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, lines: [{ ...line, qty: 0 }] }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, lines: [{ ...line, qty: 1.5 }] }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, totals: { ...doc.totals, total: -0.01 } }).success).toBe(false);
  });
  it("refuses a missing recipient name or address, or missing totals", () => {
    expect(TaxInvoiceSchema.safeParse({ ...doc, recipient: { name: "", address: "Pune" } }).success).toBe(false);
    expect(TaxInvoiceSchema.safeParse({ ...doc, recipient: { name: "Asha", address: "" } }).success).toBe(false);
    const { totals: _t, ...noTotals } = doc;
    expect(TaxInvoiceSchema.safeParse(noTotals).success).toBe(false);
  });
  it("does not mutate the input", () => {
    const input = structuredClone(doc);
    TaxInvoiceSchema.parse(input);
    expect(input).toEqual(doc);
  });
});

describe("CreditNoteSchema edges", () => {
  it("accepts a credit note citing the original number and date", () => {
    expect(CreditNoteSchema.safeParse(cn).success).toBe(true);
  });
  it("refuses an empty original number or a bad original date", () => {
    expect(CreditNoteSchema.safeParse({ ...cn, originalInvoiceNumber: "" }).success).toBe(false);
    expect(CreditNoteSchema.safeParse({ ...cn, originalInvoiceDate: "" }).success).toBe(false);
    expect(CreditNoteSchema.safeParse({ ...cn, originalInvoiceDate: "11/12/2026" }).success).toBe(false);
  });
  it("refuses a missing original date alone", () => {
    const { originalInvoiceDate: _d, ...noDate } = cn;
    expect(CreditNoteSchema.safeParse(noDate).success).toBe(false);
  });
  it("still applies the invoice rules (missing HSN, bad GSTIN, no lines)", () => {
    expect(CreditNoteSchema.safeParse({ ...cn, lines: [{ ...line, hsn: "" }] }).success).toBe(false);
    expect(CreditNoteSchema.safeParse({ ...cn, supplierGstin: "short" }).success).toBe(false);
    expect(CreditNoteSchema.safeParse({ ...cn, lines: [] }).success).toBe(false);
  });
});
