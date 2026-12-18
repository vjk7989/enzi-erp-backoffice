import { describe, expect, it } from "vitest";
import { legacyRule, splitGst } from "../sales/gst";
import {
  hsnProblem, hsnUseProblem, nextChange, rateChangeProblem, rateFor, rateText, ruleOn, withRateChange,
  type RateRule,
} from "./hsn";
import { ITC_LABELS as FROM_HIERARCHY } from "./hierarchy";
import { ITC_LABELS } from "./hsn";

const band: RateRule = { kind: "band", low: 5, high: 18, upTo: 2500 };
const rec = (rates: Array<{ from: string; rule: RateRule }>) => ({ code: "6109", rates });

describe("rate rule", () => {
  it("applies the band on the exact boundary", () => {
    expect(rateFor(band, 2625)).toBe(5);
    expect(rateFor(band, 2625.01)).toBe(18);
    expect(rateFor(band, 1049)).toBe(5);
    expect(rateFor({ kind: "flat", rate: 18 }, 1180)).toBe(18);
  });
  it("splits as before", () => {
    expect(splitGst(1180, "4202", "KA", "KA").taxable).toBe(1000);
    expect(splitGst(1049, "6109", "KA", "KA")).toMatchObject({ rate: 5, taxable: 999.05, tax: 49.95, cgst: 24.97, sgst: 24.98 });
    expect(splitGst(1049, "6109", "KA", "KA", { kind: "flat", rate: 0 })).toMatchObject({ rate: 0, taxable: 1049, tax: 0 });
  });
  it("reads as text", () => {
    expect(rateText({ kind: "flat", rate: 18 })).toBe("18%");
    expect(rateText(band)).toBe("5% up to ₹2,500 a piece, else 18%");
  });
  it("keeps the ITC list through hierarchy", () => expect(FROM_HIERARCHY).toBe(ITC_LABELS));
  it("legacyRule is the old rule", () => {
    expect(legacyRule("6109")).toEqual(band);
    expect(legacyRule("4202")).toEqual({ kind: "flat", rate: 18 });
  });
});

describe("rate by date", () => {
  const r = rec([{ from: "2017-07-01", rule: band }, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } }]);
  it("picks the last entry that has started", () => {
    expect(ruleOn(r, "2027-03-31")).toEqual({ rule: band });
    expect(ruleOn(r, "2027-04-01")).toEqual({ rule: { kind: "flat", rate: 5 } });
  });
  it("says when nothing applies", () => expect(ruleOn(r, "2017-06-30")).toEqual({ problem: "HSN 6109 has no GST rate on 30 Jun 2017." }));
  it("shows the next change", () => {
    expect(nextChange(r, "2026-12-18")).toBe("5% from 1 Apr 2027");
    expect(nextChange(r, "2027-04-01")).toBe("None planned");
  });
});

describe("rate change", () => {
  const today = "2026-12-18";
  it("refuses missing and early dates", () => {
    expect(rateChangeProblem({ from: "", rule: band }, today)).toBe("Choose the date the new rate starts.");
    expect(rateChangeProblem({ from: today, rule: band }, today)).toBe(
      "A new rate starts tomorrow at the earliest (19 Dec 2026). Invoices already issued keep their rate.",
    );
    expect(rateChangeProblem({ from: "2026-12-19", rule: band }, today)).toBeNull();
  });
  it("refuses bad rules", () => {
    expect(rateChangeProblem({ from: "2027-04-01", rule: { kind: "band", low: 18, high: 5, upTo: 2500 } }, today)).toBe(
      "The rate up to the limit must be lower than the rate above it.",
    );
    expect(rateChangeProblem({ from: "2027-04-01", rule: { kind: "band", low: 5, high: 18, upTo: 0 } }, today)).toBe(
      "Enter the price limit per piece in whole rupees, like 2500.",
    );
  });
  it("inserts, then replaces on the same date", () => {
    const base = rec([{ from: "2017-07-01", rule: band }]);
    const a = withRateChange(base, { from: "2027-04-01", rule: { kind: "flat", rate: 5 } });
    expect(a.rates).toHaveLength(2);
    const b = withRateChange(a, { from: "2027-04-01", rule: { kind: "flat", rate: 18 } });
    expect(b.rates).toHaveLength(2);
    expect(b.rates[1].rule).toEqual({ kind: "flat", rate: 18 });
    const c = withRateChange(b, { from: "2027-01-01", rule: { kind: "flat", rate: 0 } });
    expect(c.rates.map((e) => e.from)).toEqual(["2017-07-01", "2027-01-01", "2027-04-01"]);
  });
});

describe("code record", () => {
  const master = [{ code: "6109" }];
  it("returns the first sentence", () => {
    expect(hsnProblem({ code: " ", description: "x" }, master)).toBe("Enter the HSN code.");
    expect(hsnProblem({ code: "610", description: "x" }, master)).toBe("Enter an HSN code of 4, 6 or 8 digits, like 6109.");
    expect(hsnProblem({ code: "61091", description: "x" }, master)).toBe("Enter an HSN code of 4, 6 or 8 digits, like 6109.");
    expect(hsnProblem({ code: "6109", description: "x" }, master)).toBe("HSN 6109 is already in the tax master.");
    expect(hsnProblem({ code: "610910", description: "x" }, master)).toBeNull();
    expect(hsnProblem({ code: "6114", description: "  " }, master)).toBe("Enter a description.");
    expect(hsnProblem({ code: "6114", description: "a".repeat(121) }, master)).toBe("Use 120 characters or fewer.");
  });
  it("checks use", () => {
    expect(hsnUseProblem("6109", master, "form")).toBeNull();
    expect(hsnUseProblem("6111", master, "form")).toBe("HSN 6111 is not in the tax master. Add it in Tax master first.");
    expect(hsnUseProblem("6111", master, "sale")).toBe("HSN 6111 is not in the tax master, so it cannot be taxed. Add it in Tax master first.");
  });
});
