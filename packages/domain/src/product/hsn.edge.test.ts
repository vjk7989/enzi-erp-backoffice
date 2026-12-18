import { describe, expect, it } from "vitest";
import { legacyRule, splitGst } from "../sales/gst";
import {
  HsnCodeSchema, RateRuleSchema, hsnMovePlan, hsnProblem, hsnUseProblem, rateChangeProblem, rateFor, ruleOn, withRateChange,
  type RateRule,
} from "./hsn";

const band: RateRule = { kind: "band", low: 5, high: 18, upTo: 2500 };
const flat = (rate: number): RateRule => ({ kind: "flat", rate }) as RateRule;
const LIMIT = "Enter the price limit per piece in whole rupees, like 2500.";
const ORDER = "The rate up to the limit must be lower than the rate above it.";
const firstIssue = (rule: unknown) => {
  const r = RateRuleSchema.safeParse(rule);
  return r.success ? null : r.error.issues[0].message;
};

describe("R2 rate rule edges", () => {
  it("band boundary holds for another band: 18/40 up to 1000 -> 1180.00 is 18, 1 paisa over is 40", () => {
    const b: RateRule = { kind: "band", low: 18, high: 40, upTo: 1000 };
    expect(rateFor(b, 1180)).toBe(18);
    expect(rateFor(b, 1180.01)).toBe(40);
    expect(rateFor(b, 0)).toBe(18);
  });
  it("band with low 0: the limit itself is 0%, 1 paisa over is the high rate", () => {
    const b: RateRule = { kind: "band", low: 0, high: 5, upTo: 1000 };
    expect(rateFor(b, 1000)).toBe(0);
    expect(rateFor(b, 1000.01)).toBe(5);
  });
  it("flat 0 splits to taxable = price and no tax, intra and inter state", () => {
    expect(rateFor(flat(0), 99999)).toBe(0);
    expect(splitGst(2625.01, "6109", "KA", "KA", flat(0))).toMatchObject({ rate: 0, taxable: 2625.01, tax: 0 });
    expect(splitGst(500, "4202", "MH", "KA", flat(0))).toMatchObject({ rate: 0, taxable: 500, tax: 0 });
  });
  it("low >= high is refused with the order sentence (equal and inverted)", () => {
    expect(firstIssue({ kind: "band", low: 5, high: 5, upTo: 2500 })).toBe(ORDER);
    expect(firstIssue({ kind: "band", low: 40, high: 18, upTo: 2500 })).toBe(ORDER);
    expect(firstIssue({ kind: "band", low: 0, high: 5, upTo: 2500 })).toBeNull();
  });
  it("upTo 0, negative or a fraction is refused with the limit sentence; 1 is the smallest allowed", () => {
    expect(firstIssue({ kind: "band", low: 5, high: 18, upTo: 0 })).toBe(LIMIT);
    expect(firstIssue({ kind: "band", low: 5, high: 18, upTo: -1 })).toBe(LIMIT);
    expect(firstIssue({ kind: "band", low: 5, high: 18, upTo: 2500.5 })).toBe(LIMIT);
    expect(firstIssue({ kind: "band", low: 5, high: 18, upTo: 1 })).toBeNull();
  });
  it("a slab outside 0/5/18/40 is refused", () => {
    expect(firstIssue({ kind: "flat", rate: 12 })).toBe("Pick a rate of 0, 5, 18 or 40.");
    expect(firstIssue({ kind: "flat", rate: 40 })).toBeNull();
  });
});

describe("R3 rate in force on a date", () => {
  const r = { code: "6109", rates: [{ from: "2017-07-01", rule: band }, { from: "2028-02-29", rule: flat(5) }] };
  it("a date exactly on from is in force; the day before 2017-07-01 has no rate", () => {
    expect(ruleOn(r, "2017-07-01")).toEqual({ rule: band });
    expect(ruleOn(r, "2017-06-30")).toEqual({ problem: "HSN 6109 has no GST rate on 30 Jun 2017." });
    expect(ruleOn({ code: "610910", rates: [] }, "2026-12-18")).toEqual({ problem: "HSN 610910 has no GST rate on 18 Dec 2026." });
  });
  it("a leap-day start: 28 Feb keeps the old rule, 29 Feb and 1 Mar take the new one", () => {
    expect(ruleOn(r, "2028-02-28")).toEqual({ rule: band });
    expect(ruleOn(r, "2028-02-29")).toEqual({ rule: flat(5) });
    expect(ruleOn(r, "2028-03-01")).toEqual({ rule: flat(5) });
  });
  it("the schema refuses a duplicate from, an unsorted list, an empty list and a non-real date", () => {
    const base = { id: "hsn-6109", createdAt: "x", updatedAt: "x", code: "6109", description: "Tees" };
    const ok = HsnCodeSchema.safeParse({ ...base, rates: [{ from: "2017-07-01", rule: band }, { from: "2028-02-29", rule: flat(5) }] });
    expect(ok.success).toBe(true);
    const dup = HsnCodeSchema.safeParse({ ...base, rates: [{ from: "2017-07-01", rule: band }, { from: "2017-07-01", rule: flat(5) }] });
    expect(dup.success).toBe(false);
    expect(dup.error?.issues[0].message).toBe("Rates must be in date order, one per date.");
    expect(HsnCodeSchema.safeParse({ ...base, rates: [{ from: "2027-04-01", rule: band }, { from: "2017-07-01", rule: band }] }).success).toBe(false);
    expect(HsnCodeSchema.safeParse({ ...base, rates: [] }).success).toBe(false);
    expect(HsnCodeSchema.safeParse({ ...base, rates: [{ from: "2027-02-29", rule: band }] }).success).toBe(false);
  });
});

describe("R4 rate change edges", () => {
  const today = "2026-12-18";
  const early = "A new rate starts tomorrow at the earliest (19 Dec 2026). Invoices already issued keep their rate.";
  it("today and any past date are refused; tomorrow is the first allowed; input is trimmed", () => {
    expect(rateChangeProblem({ from: "2026-12-17", rule: band }, today)).toBe(early);
    expect(rateChangeProblem({ from: "2017-07-01", rule: band }, today)).toBe(early);
    expect(rateChangeProblem({ from: " 2026-12-18 ", rule: band }, today)).toBe(early);
    expect(rateChangeProblem({ from: " 2026-12-19 ", rule: band }, today)).toBeNull();
  });
  it("a non-real date asks for the date; 'tomorrow' crosses a leap day and a year end", () => {
    expect(rateChangeProblem({ from: "2027-02-29", rule: band }, today)).toBe("Choose the date the new rate starts.");
    expect(rateChangeProblem({ from: "2028-02-28", rule: band }, "2028-02-28")).toBe(
      "A new rate starts tomorrow at the earliest (29 Feb 2028). Invoices already issued keep their rate.",
    );
    expect(rateChangeProblem({ from: "2026-12-31", rule: band }, "2026-12-31")).toBe(
      "A new rate starts tomorrow at the earliest (1 Jan 2027). Invoices already issued keep their rate.",
    );
  });
  it("the date check comes before the rule check", () => {
    expect(rateChangeProblem({ from: today, rule: { kind: "band", low: 18, high: 5, upTo: 0 } }, today)).toBe(early);
  });
  it("inserts between two entries, replaces the same future date, and never alters the entry in force", () => {
    const inForce = { from: "2017-07-01", rule: band };
    const base = { code: "6109", description: "Tees", rates: [inForce, { from: "2027-06-01", rule: flat(18) }] };
    const a = withRateChange(base, { from: "2027-04-01", rule: flat(5) });
    expect(a.rates.map((e) => e.from)).toEqual(["2017-07-01", "2027-04-01", "2027-06-01"]);
    expect(a.description).toBe("Tees");
    const b = withRateChange(a, { from: "2027-04-01", rule: flat(40) });
    expect(b.rates).toEqual([inForce, { from: "2027-04-01", rule: flat(40) }, { from: "2027-06-01", rule: flat(18) }]);
    expect(b.rates[0]).toBe(inForce);
    expect(inForce).toEqual({ from: "2017-07-01", rule: band });
    expect(base.rates).toHaveLength(2);
    const c = withRateChange(b, { from: "2028-01-01", rule: flat(0) });
    expect(c.rates.map((e) => e.from)).toEqual(["2017-07-01", "2027-04-01", "2027-06-01", "2028-01-01"]);
  });
});

describe("R1 code record edges", () => {
  const master = [{ code: "6109" }];
  const SHAPE = "Enter an HSN code of 4, 6 or 8 digits, like 6109.";
  it("4, 6 and 8 digits pass; 5, 10, letters and inner spaces fail", () => {
    for (const code of ["6110", "611010", "61101010"]) expect(hsnProblem({ code, description: "x" }, master), code).toBeNull();
    for (const code of ["61101", "6110101010", "61X9", "61 09", "6110101"]) expect(hsnProblem({ code, description: "x" }, master), code).toBe(SHAPE);
  });
  it("trims the code before the duplicate check; 6109 and 610910 can both exist (exact match only)", () => {
    expect(hsnProblem({ code: "  6109 ", description: "x" }, master)).toBe("HSN 6109 is already in the tax master.");
    expect(hsnProblem({ code: "610910", description: "x" }, master)).toBeNull();
    expect(hsnProblem({ code: "6109", description: "x" }, [{ code: "610910" }])).toBeNull();
  });
  it("description: 120 chars pass, 121 fail, padding is trimmed first; the code is checked first", () => {
    expect(hsnProblem({ code: "6114", description: "a".repeat(120) }, master)).toBeNull();
    expect(hsnProblem({ code: "6114", description: `  ${"a".repeat(120)}  ` }, master)).toBeNull();
    expect(hsnProblem({ code: "6114", description: "a".repeat(121) }, master)).toBe("Use 120 characters or fewer.");
    expect(hsnProblem({ code: "6109", description: "" }, master)).toBe("HSN 6109 is already in the tax master.");
    expect(hsnProblem({ code: "", description: "" }, [])).toBe("Enter the HSN code.");
  });
  it("hsnUseProblem: exact trimmed match; form and sale sentences differ", () => {
    expect(hsnUseProblem(" 6109 ", master, "sale")).toBeNull();
    expect(hsnUseProblem("610910", master, "form")).toBe("HSN 610910 is not in the tax master. Add it in Tax master first.");
    expect(hsnUseProblem("610910", master, "sale")).toBe("HSN 610910 is not in the tax master, so it cannot be taxed. Add it in Tax master first.");
    expect(hsnUseProblem("6109", [], "form")).toBe("HSN 6109 is not in the tax master. Add it in Tax master first.");
  });
});

describe("R7 move plan edges", () => {
  const styles = [
    { code: "a", hsn: "6109", departmentId: "d1" },
    { code: "b", hsn: "6109", departmentId: "d2" },
    { code: "c", hsn: "610910", departmentId: "d1" },
  ];
  const departments = [{ id: "d1", hsn: "6109" }, { id: "d2", hsn: "6203" }, { id: "d3", hsn: "6109" }];
  it("same code is refused even when nothing uses it; an empty list or a department with no match gives the empty sentence", () => {
    expect(hsnMovePlan({ from: "9999", to: "9999" }, [], [])).toEqual({ problem: "Pick a different HSN code to move to." });
    expect(hsnMovePlan({ from: "6109", to: "6105" }, [], [])).toEqual({ problem: "Nothing uses HSN 6109 in this choice." });
    expect(hsnMovePlan({ from: "6203", to: "6105", departmentId: "d1" }, styles, departments)).toEqual({ problem: "Nothing uses HSN 6203 in this choice." });
  });
  it("exact match only (610910 is not 6109); the department filter limits styles and departments", () => {
    const all = hsnMovePlan({ from: "6109", to: "6105" }, styles, departments) as { styles: typeof styles; departments: typeof departments };
    expect(all.styles.map((s) => s.code)).toEqual(["a", "b"]);
    expect(all.departments.map((d) => d.id)).toEqual(["d1", "d3"]);
    const d2 = hsnMovePlan({ from: "6109", to: "6105", departmentId: "d2" }, styles, departments) as typeof all;
    expect(d2.styles.map((s) => s.code)).toEqual(["b"]);
    expect(d2.departments).toEqual([]);
  });
  it("materials are never part of the plan, and the inputs are not changed", () => {
    const plan = hsnMovePlan({ from: "6109", to: "6105" }, styles, departments);
    expect(Object.keys(plan).sort()).toEqual(["departments", "styles"]);
    expect(styles[0].hsn).toBe("6109");
  });
});

describe("splitGst with 4 arguments keeps the legacy rule", () => {
  it("6xxx apparel at the boundary: 2625.00 is 5%, 2625.01 is 18%, same as passing legacyRule", () => {
    for (const hsn of ["6109", "6203", "610910"]) {
      expect(splitGst(2625, hsn, "KA", "KA")).toMatchObject({ rate: 5, taxable: 2500, tax: 125 });
      expect(splitGst(2625.01, hsn, "KA", "KA").rate).toBe(18);
      for (const p of [2625, 2625.01]) expect(splitGst(p, hsn, "MH", "KA")).toEqual(splitGst(p, hsn, "MH", "KA", legacyRule(hsn)));
    }
  });
  it("a 6xxx code outside 61/62 (6001, 6505) stays flat 18 at any price under the legacy rule", () => {
    for (const hsn of ["6001", "6505"]) {
      expect(legacyRule(hsn)).toEqual(flat(18));
      expect(splitGst(2625, hsn, "KA", "KA").rate).toBe(18);
      expect(splitGst(1, hsn, "KA", "KA").rate).toBe(18);
    }
  });
});
