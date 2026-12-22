// E22.4 edges (AC 1-2, R5, ADR-217): rate x HSN split, credit notes on their own row, IGST vs CGST/SGST, inclusive dates,
// GSTIN filter, paise sums, sort order, totals, and the ledger check (2200+2210+2220 vs 1400+1410).
import { describe, expect, it } from "vitest";

import type { TrialRow } from "../finance/journal";
import { gstByRateHsn, gstCheck } from "./gst-summary";
import type { CreditNote, TaxInvoice } from "./invoice";

type Line = { hsn: string; rate: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number; total: number };
const intra = (hsn: string, rate: number, taxable: number, tax: number, qty = 1): Line => ({ hsn, rate, qty, taxable, cgst: tax, sgst: tax, igst: 0, total: taxable + 2 * tax });
const inter = (hsn: string, rate: number, taxable: number, igst: number, qty = 1): Line => ({ hsn, rate, qty, taxable, cgst: 0, sgst: 0, igst, total: taxable + igst });
const inv = (date: string, lines: Line[], supplierGstin = "27AAA") => ({ date, supplierGstin, lines: lines.map((l) => ({ description: "x", ...l })) }) as unknown as TaxInvoice;
const cn = (date: string, lines: Line[], supplierGstin = "27AAA") => inv(date, lines, supplierGstin) as unknown as CreditNote;
const DEC = { from: "2026-12-01", to: "2026-12-31" };
const keyOf = (r: { gstin: string; rate: number; hsn: string }) => `${r.gstin}|${r.rate}|${r.hsn}`;
const tb = (code: string, opening: number, closing: number) => ({ code, name: code, opening, debit: 0, credit: 0, closing }) as TrialRow;

describe("gstByRateHsn (AC 1)", () => {
  it("empty input gives no rows and zero totals", () => {
    expect(gstByRateHsn([], [], DEC)).toEqual({ rows: [], totals: { qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 } });
  });

  it("splits 5% and 18% rows by HSN: same HSN at two rates and two HSNs at one rate are separate rows", () => {
    const { rows } = gstByRateHsn([inv("2026-12-05", [intra("6109", 5, 100, 2.5), intra("6109", 18, 200, 18), intra("6203", 5, 300, 7.5), intra("6109", 5, 50, 1.25)])], [], DEC);
    expect(rows.map((r) => [keyOf(r), r.qty, r.taxable])).toEqual([
      ["27AAA|5|6109", 2, 150],
      ["27AAA|5|6203", 1, 300],
      ["27AAA|18|6109", 1, 200],
    ]);
  });

  it("a credit note reduces only its own rate/HSN row, including qty", () => {
    const invoices = [inv("2026-12-05", [intra("6109", 5, 1000, 25, 4), intra("6203", 18, 1000, 90, 2)])];
    const notes = [cn("2026-12-10", [intra("6109", 5, 250, 6.25, 1)])];
    const { rows } = gstByRateHsn(invoices, notes, DEC);
    expect(rows).toEqual([
      { gstin: "27AAA", rate: 5, hsn: "6109", qty: 3, taxable: 750, cgst: 18.75, sgst: 18.75, igst: 0, total: 787.5 },
      { gstin: "27AAA", rate: 18, hsn: "6203", qty: 2, taxable: 1000, cgst: 90, sgst: 90, igst: 0, total: 1180 },
    ]);
  });

  it("a credit note on another GSTIN does not touch this GSTIN's row; a lone credit note gives a negative row", () => {
    const { rows } = gstByRateHsn([inv("2026-12-05", [intra("6109", 5, 100, 2.5)])], [cn("2026-12-06", [inter("6109", 5, 40, 2)], "07BBB")], DEC);
    expect(rows.map((r) => [keyOf(r), r.qty, r.taxable, r.igst, r.total])).toEqual([
      ["07BBB|5|6109", -1, -40, -2, -42],
      ["27AAA|5|6109", 1, 100, 0, 105],
    ]);
  });

  it("IGST-only and CGST/SGST lines of the same rate/HSN add up in one row and in the totals", () => {
    const { rows, totals } = gstByRateHsn([inv("2026-12-05", [intra("6109", 18, 100, 9)]), inv("2026-12-06", [inter("6109", 18, 200, 36)])], [], DEC);
    expect(rows).toEqual([{ gstin: "27AAA", rate: 18, hsn: "6109", qty: 2, taxable: 300, cgst: 9, sgst: 9, igst: 36, total: 354 }]);
    expect(totals).toEqual({ qty: 2, taxable: 300, cgst: 9, sgst: 9, igst: 36, total: 354 });
    expect(totals.taxable + totals.cgst + totals.sgst + totals.igst).toBe(totals.total);
  });

  it("includes both boundary dates and excludes the day before and the day after, for invoices and credit notes", () => {
    const invoices = ["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01"].map((d) => inv(d, [intra("6109", 5, 100, 2.5)]));
    const notes = ["2026-11-30", "2026-12-31", "2027-01-01"].map((d) => cn(d, [intra("6109", 5, 10, 0.25)]));
    const { rows } = gstByRateHsn(invoices, notes, DEC);
    expect(rows.map((r) => [r.qty, r.taxable])).toEqual([[1, 190]]);
  });

  it("a one-day range keeps that day; a reversed range keeps nothing", () => {
    const invoices = [inv("2026-12-15", [intra("6109", 5, 100, 2.5)]), inv("2026-12-16", [intra("6109", 5, 7, 0.18)])];
    expect(gstByRateHsn(invoices, [], { from: "2026-12-15", to: "2026-12-15" }).rows.map((r) => r.taxable)).toEqual([100]);
    expect(gstByRateHsn(invoices, [], { from: "2026-12-16", to: "2026-12-15" }).rows).toEqual([]);
  });

  it("the GSTIN filter keeps only that GSTIN (its credit notes too) and an unknown GSTIN gives nothing", () => {
    const invoices = [inv("2026-12-05", [intra("6109", 5, 100, 2.5)]), inv("2026-12-05", [inter("6109", 5, 100, 5)], "07BBB")];
    const notes = [cn("2026-12-06", [inter("6109", 5, 30, 1.5)], "07BBB"), cn("2026-12-06", [intra("6109", 5, 10, 0.25)])];
    const only = gstByRateHsn(invoices, notes, { ...DEC, gstin: "07BBB" });
    expect(only.rows.map((r) => [keyOf(r), r.taxable, r.igst])).toEqual([["07BBB|5|6109", 70, 3.5]]);
    expect(only.totals).toEqual({ qty: 0, taxable: 70, cgst: 0, sgst: 0, igst: 3.5, total: 73.5 });
    expect(gstByRateHsn(invoices, notes, { ...DEC, gstin: "29ZZZ" }).rows).toEqual([]);
    expect(gstByRateHsn(invoices, notes, DEC).rows).toHaveLength(2);
  });

  it("paise sums do not drift: 0.1 + 0.2 is exactly 0.3, and a hundred 0.01 lines are exactly 1", () => {
    const { rows } = gstByRateHsn([inv("2026-12-05", [intra("6109", 5, 0.1, 0.1)]), inv("2026-12-06", [intra("6109", 5, 0.2, 0.2)])], [], DEC);
    expect(rows[0]!.taxable).toBe(0.3);
    expect(rows[0]!.cgst).toBe(0.3);
    expect(rows[0]!.total).toBe(0.9);
    const many = gstByRateHsn([inv("2026-12-05", Array.from({ length: 100 }, () => inter("6203", 18, 0.01, 0.01)))], [cn("2026-12-06", [inter("6203", 18, 0.07, 0.07)])], DEC);
    expect(many.rows[0]!.taxable).toBe(0.93);
    expect(many.totals.total).toBe(1.86);
  });

  it("sorts by GSTIN, then rate as a number (5 < 12 < 18), then HSN, whatever the input order", () => {
    const invoices = [
      inv("2026-12-05", [intra("6203", 18, 1, 0), intra("6109", 12, 1, 0), intra("6203", 5, 1, 0), intra("6109", 5, 1, 0)], "29CCC"),
      inv("2026-12-05", [intra("6109", 18, 1, 0)], "07BBB"),
      inv("2026-12-05", [intra("6109", 5, 1, 0)], "27AAA"),
    ];
    expect(gstByRateHsn(invoices, [], DEC).rows.map(keyOf)).toEqual(["07BBB|18|6109", "27AAA|5|6109", "29CCC|5|6109", "29CCC|5|6203", "29CCC|12|6109", "29CCC|18|6203"]);
  });

  it("the totals row is the sum of every row, net of credit notes", () => {
    const { rows, totals } = gstByRateHsn(
      [inv("2026-12-05", [intra("6109", 5, 1000, 25, 3), inter("6203", 18, 500, 90, 1)]), inv("2026-12-07", [intra("6109", 12, 333.33, 20, 2)], "07BBB")],
      [cn("2026-12-08", [intra("6109", 5, 100, 2.5, 1)])],
      DEC,
    );
    for (const k of ["qty", "taxable", "cgst", "sgst", "igst", "total"] as const) {
      expect(totals[k]).toBe(Math.round(rows.reduce((s, r) => s + r[k] * 100, 0)) / 100);
    }
    expect(totals).toEqual({ qty: 5, taxable: 1733.33, cgst: 42.5, sgst: 42.5, igst: 90, total: 1908.33 });
  });
});

describe("gstCheck (AC 2)", () => {
  const rows = gstByRateHsn([inv("2026-12-05", [intra("6109", 5, 1000, 25), inter("6203", 18, 100, 18)])], [cn("2026-12-06", [intra("6109", 5, 100, 2.5)])], DEC).rows;

  it("output from documents (paise) against the movement of 2200+2210+2220, ignoring the opening and other accounts", () => {
    // documents: (25+25+18) - (2.5+2.5) = 63 rupees = 6300 paise
    const check = gstCheck(rows, [tb("2200", 5000, 7250), tb("2210", 5000, 7250), tb("2220", 0, 1800), tb("2300", 0, 99999), tb("4000", 0, 123456)]);
    expect(check).toEqual({ documents: 6300, ledger: 6300, difference: 0, input: 0, netPayable: 6300 });
  });

  it("shows a negative difference when the ledger holds more than the documents", () => {
    expect(gstCheck(rows, [tb("2200", 0, 4000), tb("2210", 0, 4000)]).difference).toBe(-1700);
  });

  it("input is the movement of 1400+1410 and net payable = output GL - input (can go negative)", () => {
    expect(gstCheck(rows, [tb("2200", 0, 3000), tb("1400", 500, 2500), tb("1410", 0, 1500), tb("1420", 0, 9999)])).toEqual({
      documents: 6300,
      ledger: 3000,
      difference: 3300,
      input: 3500,
      netPayable: -500,
    });
  });

  it("no documents and no ledger rows give all zeros; documents with an empty ledger show the whole amount as the difference", () => {
    expect(gstCheck([], [])).toEqual({ documents: 0, ledger: 0, difference: 0, input: 0, netPayable: 0 });
    expect(gstCheck(rows, [])).toEqual({ documents: 6300, ledger: 0, difference: 6300, input: 0, netPayable: 0 });
  });
});
