import { describe, expect, it } from "vitest";

import type { TrialRow } from "../finance/journal";
import { gstByRateHsn, gstCheck } from "./gst-summary";
import type { CreditNote, TaxInvoice } from "./invoice";

const line = (hsn: string, rate: number, taxable: number, cgst: number, sgst: number, igst: number) => ({ description: "x", hsn, qty: 1, rate, taxable, cgst, sgst, igst, total: taxable + cgst + sgst + igst });
const doc = (date: string, lines: ReturnType<typeof line>[], supplierGstin = "A") => ({ date, supplierGstin, lines }) as unknown as TaxInvoice;
const range = { from: "2026-12-01", to: "2026-12-31" };

describe("gstByRateHsn", () => {
  const invoices = [
    doc("2026-12-01", [line("6109", 5, 0.1, 0.1, 0.1, 0), line("6203", 18, 100, 9, 9, 0)]),
    doc("2026-12-31", [line("6109", 5, 0.2, 0.2, 0.2, 0), line("6203", 18, 100, 0, 0, 18)]),
    doc("2026-11-30", [line("6109", 5, 999, 0, 0, 0)]),
    doc("2027-01-01", [line("6109", 5, 999, 0, 0, 0)]),
    doc("2026-12-10", [line("6109", 5, 50, 0, 0, 2.5)], "B"),
  ];
  const notes = [doc("2026-12-15", [line("6203", 18, 40, 3.6, 3.6, 0)]) as unknown as CreditNote];

  it("groups by GSTIN, rate and HSN, nets credit notes and keeps paise exact", () => {
    const { rows, totals } = gstByRateHsn(invoices, notes, range);
    expect(rows.map((r) => [r.gstin, r.rate, r.hsn, r.qty, r.taxable, r.cgst, r.sgst, r.igst])).toEqual([
      ["A", 5, "6109", 2, 0.3, 0.3, 0.3, 0],
      ["A", 18, "6203", 1, 160, 5.4, 5.4, 18],
      ["B", 5, "6109", 1, 50, 0, 0, 2.5],
    ]);
    expect(totals).toEqual({ qty: 4, taxable: 210.3, cgst: 5.7, sgst: 5.7, igst: 20.5, total: 242.2 });
  });

  it("keeps only the asked GSTIN", () => {
    expect(gstByRateHsn(invoices, notes, { ...range, gstin: "B" }).rows.map((r) => r.gstin)).toEqual(["B"]);
  });

  it("checks the documents against the ledger movement", () => {
    const tb = (code: string, opening: number, closing: number) => ({ code, opening, closing }) as TrialRow;
    const { rows } = gstByRateHsn(invoices, notes, range);
    expect(gstCheck(rows, [tb("2200", 100, 670), tb("2210", 0, 570), tb("2220", 0, 2000), tb("1400", 10, 510), tb("1410", 0, 100), tb("4000", 0, 9999)])).toEqual({
      documents: 3190,
      ledger: 3140,
      difference: 50,
      input: 600,
      netPayable: 2540,
    });
  });
});
