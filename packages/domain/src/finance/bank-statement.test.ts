import { describe, expect, it } from "vitest";

import { DEFAULT_MAPPING, StatementMappingSchema, demoStatementCsv, importProblems, newLines, parseStatement, type StatementMapping } from "./bank-statement";

const split: StatementMapping = { headerLine: 3, date: "Txn Date", dateFormat: "DD-MMM-YYYY", description: "Narration", debit: "Debit", credit: "Credit" };
const file = (...rows: string[]) => ["Demo bank", 'Statement "Nov', "Txn Date,Narration,Debit,Credit", ...rows].join("\r\n");
const parsed = (text: string, mapping = DEFAULT_MAPPING) => {
  const result = parseStatement(text, mapping);
  if ("error" in result) throw new Error(result.error);
  return result.lines;
};
const error = (text: string, mapping = DEFAULT_MAPPING) => {
  const result = parseStatement(text, mapping);
  return "error" in result ? result.error : "";
};
const head = "Date,Description,Reference,Amount\n";

describe("StatementMappingSchema", () => {
  it("defaults the header line and needs exactly one amount layout", () => {
    const base = { date: "Date", dateFormat: "YYYY-MM-DD", description: "Text" };
    expect(StatementMappingSchema.parse({ ...base, amount: "Amount" }).headerLine).toBe(1);
    expect(StatementMappingSchema.safeParse({ ...base, debit: "Dr", credit: "Cr" }).success).toBe(true);
    for (const bad of [{}, { debit: "Dr" }, { amount: "A", credit: "Cr" }]) expect(StatementMappingSchema.safeParse({ ...base, ...bad }).success).toBe(false);
  });
});

describe("parseStatement", () => {
  it("reads signed amounts, grouping and references", () => {
    expect(parsed(`${head}01/12/2026,Payout,R1,"1,23,456.00"\n02/12/2026,Fee,,-250.00\n`)).toEqual([
      { line: 2, date: "2026-12-01", description: "Payout", reference: "R1", amountMinor: 12345600 },
      { line: 3, date: "2026-12-02", description: "Fee", amountMinor: -25000 },
    ]);
  });

  it("skips the preamble and keeps the file's line numbers", () => {
    expect(parsed(file("05-Nov-2026,Rent,1.15,", "06-NOV-2026,Sale,,0.29"), split).map((l) => [l.line, l.date, l.amountMinor])).toEqual([
      [4, "2026-11-05", -115],
      [5, "2026-11-06", 29],
    ]);
  });

  it("treats a zero or a dash in the unused debit or credit column as empty", () => {
    expect(parsed(file("05-Nov-2026,x,250.00,0.00", "05-Nov-2026,x,0,5", "05-Nov-2026,x,-,5", "05-Nov-2026,x,7,-"), split).map((l) => l.amountMinor)).toEqual([-25000, 500, 500, -700]);
    for (const empty of ["0,0.00", "-,-", "0,"]) expect(error(file(`05-Nov-2026,x,${empty}`), split)).toBe("Line 4: neither debit nor credit is filled.");
    expect(error(`${head}01/12/2026,x,,0.00`)).toBe("Line 2: the amount is zero.");
  });

  it("accepts a one-digit day and month", () => {
    expect(parsed(`${head}1/2/2026,x,,1`)[0].date).toBe("2026-02-01");
    expect(parsed(file("1-Dec-2026,x,1,"), split)[0].date).toBe("2026-12-01");
    for (const bad of ["31/2/2026", "1/13/2026", "1/12/26"]) expect(error(`${head}${bad},x,,1`)).toMatch(/^Line 2: .*date/);
  });

  it("refuses the whole file and names the line", () => {
    const ok = "05-Nov-2026,Rent,1,";
    expect(error(file(ok, "31-Feb-2026,x,1,"), split)).toMatch(/^Line 5: .*date/);
    expect(error(file("05-Nov-2026,x,1,2"), split)).toBe("Line 4: both debit and credit are filled.");
    expect(error(file("05-Nov-2026,x,,"), split)).toBe("Line 4: neither debit nor credit is filled.");
    expect(error(`${head}31/02/2026,x,,1`)).toMatch(/^Line 2:/);
    expect(error(`${head}01/12/2026,x,,1.005`)).toMatch(/^Line 2: .*amount/);
    expect(error(`${head}01/12/2026,x,,1,000`)).toMatch(/Line 2 has more cells/);
    expect(error("Date,Description,Amount\n01/12/2026,x,1")).toContain('"Reference"');
    expect(error(head)).toMatch(/no rows/);
    expect(error(head + "01/12/2026,x,,1\n".repeat(500))).toBe("");
    expect(error(head + "01/12/2026,x,,1\n".repeat(501))).toMatch(/^Line 502 /);
  });
});

describe("newLines", () => {
  it("adds only the copies the store does not hold", () => {
    const two = parsed(`${head}01/12/2026,Fee,,-250\n01/12/2026,Fee,,-250\n`);
    expect(newLines(two, [])).toEqual({ add: two, alreadyImported: 0 });
    expect(newLines(two, [two[0]])).toEqual({ add: [two[1]], alreadyImported: 1 });
    expect(newLines(two, two)).toEqual({ add: [], alreadyImported: 2 });
  });
});

describe("importProblems", () => {
  it("refuses dates outside the open range", () => {
    const lines = ["2026-10-31", "2026-11-01", "2026-11-10", "2026-12-24", "2026-12-25"].map((date, i) => ({ line: i + 2, date, description: "x", amountMinor: 1 }));
    const range = { startOn: "2026-11-01", today: "2026-12-24" };
    expect(importProblems(lines, range).map((p) => p.slice(0, 7))).toEqual(["Line 2:", "Line 6:"]);
    expect(importProblems(lines, { ...range, reconciledTo: "2026-11-10" })).toHaveLength(4);
  });
});

describe("demoStatementCsv", () => {
  it("groups payouts, leaves the newest out, adds the charge and parses back", () => {
    const csv = demoStatementCsv([
      { date: "2026-12-03", amountMinor: 999, text: "Not yet at the bank" },
      { date: "2026-12-01", amountMinor: 1000, text: 'Payout, "A"', group: "pay" },
      { date: "2026-12-01", amountMinor: 505, text: "Payout B", group: "pay" },
      { date: "2026-12-02", amountMinor: -70, text: "-Refund" },
    ]);
    expect(parsed(csv).map((l) => [l.date, l.description, l.amountMinor])).toEqual([
      ["2026-12-01", 'Payout, "A"', 1505],
      ["2026-12-02", "-Refund", -70],
      ["2026-12-02", "BANK CHARGES", -25000],
    ]);
  });
});
