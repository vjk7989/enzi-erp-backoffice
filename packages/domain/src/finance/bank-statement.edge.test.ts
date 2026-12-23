import { describe, expect, it } from "vitest";

import { DEFAULT_MAPPING, demoStatementCsv, importProblems, newLines, parseStatement, type StatementLine, type StatementMapping } from "./bank-statement";

const split: StatementMapping = { headerLine: 3, date: "Txn Date", dateFormat: "DD-MMM-YYYY", description: "Narration", debit: "Debit", credit: "Credit" };
const iso: StatementMapping = { ...DEFAULT_MAPPING, dateFormat: "YYYY-MM-DD" };
const preamble = (...rows: string[]) => ["Demo bank", "Account XXXX", "Txn Date,Narration,Debit,Credit", ...rows].join("\n");
const head = "Date,Description,Reference,Amount\n";
const parsed = (text: string, mapping = DEFAULT_MAPPING) => {
  const result = parseStatement(text, mapping);
  if ("error" in result) throw new Error(result.error);
  return result.lines;
};
const error = (text: string, mapping = DEFAULT_MAPPING) => {
  const result = parseStatement(text, mapping);
  return "error" in result ? result.error : "";
};
const amountOf = (raw: string) => parseStatement(`${head}01/12/2026,x,,"${raw}"`, DEFAULT_MAPPING);
const line = (over: Partial<StatementLine> = {}): StatementLine => ({ line: 2, date: "2026-12-01", description: "Fee", reference: "R1", amountMinor: -25000, ...over });

describe("parseStatement edges (AC 1, 2)", () => {
  it("accepts exactly 500 rows and refuses 501, naming the 501st row's file line", () => {
    expect(parsed(head + "01/12/2026,x,,1\n".repeat(500))).toHaveLength(500);
    expect(error(head + "01/12/2026,x,,1\n".repeat(501))).toBe("Line 502 is row 501. Import at most 500 rows at a time.");
    // With a preamble the 501st row sits on file line 504.
    expect(error(preamble(..."05-Nov-2026,x,1,\n".repeat(501).trim().split("\n")), split)).toMatch(/^Line 504 is row 501\./);
  });

  it("reads Indian and thousands grouping exactly, in whole minor units", () => {
    for (const [raw, units] of [
      ["1,23,456.78", 12345678],
      ["123,456.78", 12345678],
      ["12,34,56,789.01", 123456789_01],
      ["0.01", 1],
      ["7", 700],
      ["7.5", 750],
      ["-1,23,456.78", -12345678],
    ] as const) {
      const result = amountOf(raw);
      expect("lines" in result && result.lines[0].amountMinor, raw).toBe(units);
    }
  });

  it("refuses malformed amounts: '.5', '5.', '1,2,3', three decimals, letters", () => {
    for (const raw of [".5", "5.", "1,2,3", "1.005", "12,3456", "1e3", "Rs 5", "--5", "+5"]) {
      const result = amountOf(raw);
      expect("error" in result && result.error, raw).toBe(`Line 2: "${raw}" is not an amount.`);
    }
  });

  it("refuses '-0.00' as a zero amount in the one-amount layout but treats it as empty in debit + credit", () => {
    expect(error(`${head}01/12/2026,x,,-0.00`)).toBe("Line 2: the amount is zero.");
    expect(error(`${head}01/12/2026,x,,0`)).toBe("Line 2: the amount is zero.");
    expect(error(`${head}01/12/2026,x,,`)).toBe("Line 2: the amount is empty.");
    expect(parsed(preamble("05-Nov-2026,x,-0.00,12.00"), split)[0].amountMinor).toBe(1200);
    expect(error(preamble("05-Nov-2026,x,-0.00,0.00"), split)).toBe("Line 4: neither debit nor credit is filled.");
  });

  it("refuses a negative value in a debit or a credit column", () => {
    expect(error(preamble("05-Nov-2026,x,-5.00,"), split)).toBe("Line 4: debit and credit amounts cannot be negative.");
    expect(error(preamble("05-Nov-2026,x,,-5.00"), split)).toBe("Line 4: debit and credit amounts cannot be negative.");
  });

  it("refuses both debit and credit when both are non-zero, with spaces around the cells", () => {
    expect(error(preamble("05-Nov-2026,x, 1.00 , 2.00 "), split)).toBe("Line 4: both debit and credit are filled.");
  });

  it("accepts 29 Feb in a leap year and refuses it otherwise, in every format", () => {
    expect(parsed(`${head}29/02/2028,x,,1`)[0].date).toBe("2028-02-29");
    expect(parsed(`${head}2028-02-29,x,,1`, iso)[0].date).toBe("2028-02-29");
    expect(parsed(preamble("29-Feb-2028,x,1,"), split)[0].date).toBe("2028-02-29");
    expect(error(`${head}29/02/2027,x,,1`)).toBe('Line 2: "29/02/2027" is not a date in the format DD/MM/YYYY.');
    expect(error(`${head}2027-02-29,x,,1`, iso)).toMatch(/^Line 2: .*YYYY-MM-DD/);
    expect(error(preamble("29-Feb-2027,x,1,"), split)).toMatch(/^Line 4: .*DD-MMM-YYYY/);
  });

  it("refuses a date in the wrong format, a 2-digit year and a 3-digit day", () => {
    for (const bad of ["2026-12-01", "01-12-2026", "01/12/26", "001/12/2026", "00/12/2026", ""]) expect(error(`${head}${bad},x,,1`), bad).toMatch(/^Line 2: .*not a date/);
    // YYYY-MM-DD keeps the 2-digit month and day.
    expect(error(`${head}2026-1-5,x,,1`, iso)).toMatch(/^Line 2: .*not a date/);
  });

  it("reads a lower-case month, and refuses 'Sept' because MMM is three letters", () => {
    expect(parsed(preamble("05-dec-2026,x,1,", "5-sEp-2026,y,,2"), split).map((l) => l.date)).toEqual(["2026-12-05", "2026-09-05"]);
    expect(error(preamble("05-Nov-2026,x,1,", "05-Sept-2026,y,1,"), split)).toBe('Line 5: "05-Sept-2026" is not a date in the format DD-MMM-YYYY.');
  });

  it("with headerLine 3 skips a preamble that is not CSV-shaped and reports an error on line 5 as line 5", () => {
    const text = ['Statement for "Demo, bank', "From 01-Nov to 30-Nov", "Txn Date,Narration,Debit,Credit", "05-Nov-2026,Rent,1,", "31-Feb-2026,Bad,1,"].join("\n");
    expect(error(text, split)).toBe('Line 5: "31-Feb-2026" is not a date in the format DD-MMM-YYYY.');
    expect(error(preamble("05-Nov-2026,x,1,"), { ...split, debit: "Withdrawal" })).toBe('The heading line (line 3) has no "Withdrawal" column.');
    expect(error(preamble(), split)).toMatch(/no rows/);
  });

  it("reads CRLF line ends and a BOM, with and without a preamble", () => {
    expect(parsed(`\uFEFF${head.trim()}\r\n01/12/2026,Fee,R9,-250.00\r\n`)).toEqual([{ line: 2, date: "2026-12-01", description: "Fee", reference: "R9", amountMinor: -25000 }]);
    const lines = parsed(`\uFEFF${preamble("05-Nov-2026,x,1,", "06-Nov-2026,y,,2").replaceAll("\n", "\r\n")}\r\n`, split);
    expect(lines.map((l) => [l.line, l.amountMinor])).toEqual([
      [4, -100],
      [5, 200],
    ]);
  });

  it("keeps a quoted description holding a comma and a quote, matches headings in any case and allows a blank description", () => {
    const text = `DATE,description,REFERENCE,amount\n01/12/2026,"NEFT, ACME ""LTD""",R1,5\n02/12/2026,,,6\n`;
    expect(parsed(text)).toEqual([
      { line: 2, date: "2026-12-01", description: 'NEFT, ACME "LTD"', reference: "R1", amountMinor: 500 },
      { line: 3, date: "2026-12-02", description: "", amountMinor: 600 },
    ]);
  });
});

describe("newLines edges (AC 3)", () => {
  it("adds n - m copies: 3 in the file and 1 stored adds 2; 1 in the file and 3 stored adds 0", () => {
    const three = [line({ line: 2 }), line({ line: 3 }), line({ line: 4 })];
    expect(newLines(three, [line()])).toEqual({ add: [three[1], three[2]], alreadyImported: 1 });
    expect(newLines([three[0]], three)).toEqual({ add: [], alreadyImported: 1 });
    expect(newLines([], three)).toEqual({ add: [], alreadyImported: 0 });
  });

  it("does not count a different reference, date, amount or description as a duplicate", () => {
    const stored = [line()];
    const fresh = [line({ reference: "R2" }), line({ date: "2026-12-02" }), line({ amountMinor: 25000 }), line({ description: "fee" }), line({ reference: undefined })];
    expect(newLines(fresh, stored)).toEqual({ add: fresh, alreadyImported: 0 });
  });
});

describe("importProblems edges (AC 4)", () => {
  const at = (date: string, n = 2) => line({ line: n, date });
  const range = { startOn: "2026-11-01", today: "2026-12-24" };

  it("accepts startOn and today themselves and refuses the day either side", () => {
    expect(importProblems([at("2026-11-01"), at("2026-12-24")], range)).toEqual([]);
    expect(importProblems([at("2026-10-31", 7), at("2026-12-25", 8)], range)).toEqual([
      "Line 7: 2026-10-31 is before the account's start date, 2026-11-01.",
      "Line 8: 2026-12-25 is after today.",
    ]);
    expect(importProblems([], range)).toEqual([]);
  });

  it("refuses a line on the reconciled date and accepts the day after", () => {
    const reconciled = { ...range, reconciledTo: "2026-11-30" };
    expect(importProblems([at("2026-11-30", 4)], reconciled)).toEqual(["Line 4: 2026-11-30 is on or before the last reconciled date, 2026-11-30."]);
    expect(importProblems([at("2026-12-01")], reconciled)).toEqual([]);
  });
});

describe("demoStatementCsv edges (AC 5)", () => {
  it("with every entry in one group on one day leaves that group out as the newest and keeps only the charge", () => {
    const csv = demoStatementCsv(["a", "b", "c"].map((text, i) => ({ date: "2026-12-05", amountMinor: 100 * (i + 1), text, group: "pay" })));
    expect(parsed(csv).map((l) => [l.date, l.description, l.amountMinor])).toEqual([["2026-12-05", "BANK CHARGES", -25000]]);
  });

  it("with one group over two payout days keeps the older payout as one line", () => {
    const csv = demoStatementCsv([
      { date: "2026-12-01", amountMinor: 100, text: "Payout", group: "pay" },
      { date: "2026-12-01", amountMinor: 23, text: "Payout 2", group: "pay" },
      { date: "2026-12-02", amountMinor: 999, text: "Payout 3", group: "pay" },
    ]);
    expect(parsed(csv).map((l) => [l.date, l.description, l.amountMinor])).toEqual([
      ["2026-12-01", "Payout", 123],
      ["2026-12-01", "BANK CHARGES", -25000],
    ]);
  });

  it("with a single entry leaves it out and still parses back with the charge on its date", () => {
    const csv = demoStatementCsv([{ date: "2026-11-15", amountMinor: 1234567, text: "Deposit" }]);
    expect(csv.startsWith("Date,Description,Reference,Amount\r\n")).toBe(true);
    expect(parsed(csv)).toEqual([{ line: 2, date: "2026-11-15", description: "BANK CHARGES", amountMinor: -25000 }]);
  });
});
