// E22.2 edges (R3): closing ties to the trial balance on a book-like fixture for co-in and co-sg, credit-normal accounts,
// an unknown code on the debit side, from > to, inclusive range ends, reversal + original, date-then-number order, no -0.
import { describe, expect, it } from "vitest";

import { STARTER_CHART, type ChartAccount } from "./books";
import { generalLedger } from "./general-ledger";
import { reverseJournal, trialBalance, type Journal, type JournalLine } from "./journal";

const L = (account: string, debit: number, credit: number): JournalLine => ({ account, debit, credit });
const je = (number: string, companyId: string, date: string, lines: JournalLine[], memo = number): Journal => ({
  number,
  companyId,
  date,
  periodId: "p",
  source: "manual",
  memo,
  lines,
  by: "u",
  at: `${date}T05:00:00.000Z`,
});

const FY = { from: "2026-04-01", to: "2027-03-31" };

// A small book per company touching every kind of account: cash, payables, tax, equity, income, contra-income, expense,
// plus a line on a code the chart does not have, a journal before the year and one after it.
const BOOK: Journal[] = [
  je("JE-IN-2526-000001", "co-in", "2026-03-31", [L("1100", 100_000, 0), L("3000", 0, 100_000)]),
  je("JE-IN-2627-000001", "co-in", "2026-04-01", [L("1300", 40_000, 0), L("1400", 7_200, 0), L("2000", 0, 47_200)]),
  je("JE-IN-2627-000002", "co-in", "2026-06-15", [L("1100", 23_600, 0), L("4000", 0, 20_000), L("2200", 0, 1_800), L("2210", 0, 1_800)]),
  je("JE-IN-2627-000003", "co-in", "2026-06-15", [L("5000", 12_000, 0), L("1300", 0, 12_000)]),
  je("JE-IN-2627-000004", "co-in", "2026-07-01", [L("4050", 2_000, 0), L("1100", 0, 2_000)]),
  je("JE-IN-2627-000005", "co-in", "2026-08-01", [L("2000", 47_200, 0), L("1100", 0, 47_200)]),
  je("JE-IN-2627-000006", "co-in", "2026-09-01", [L("7777", 500, 0), L("1100", 0, 500)]),
  je("JE-IN-2627-000007", "co-in", "2027-03-31", [L("6100", 300, 0), L("1140", 0, 300)]),
  je("JE-IN-2728-000001", "co-in", "2027-04-01", [L("1100", 9, 0), L("4000", 0, 9)]),
  je("JE-SG-2627-000001", "co-sg", "2026-05-01", [L("1100", 500_000, 0), L("3000", 0, 500_000)]),
  je("JE-SG-2627-000002", "co-sg", "2026-05-20", [L("1320", 80_000, 0), L("2500", 0, 80_000)]),
  je("JE-SG-2627-000003", "co-sg", "2026-11-11", [L("1120", 15_000, 0), L("4000", 0, 15_000)]),
  je("JE-SG-2627-000004", "co-sg", "2026-12-22", [L("2500", 30_000, 0), L("1100", 0, 30_000)]),
];

const gl = (account: string, over: Partial<{ companyId: string; from: string; to: string }> = {}, journals: readonly Journal[] = BOOK, chart: readonly ChartAccount[] = STARTER_CHART) =>
  generalLedger(journals, chart, { companyId: "co-in", ...FY, account, ...over });

describe("closing ties to the trial balance (AC 1)", () => {
  it.each([
    ["co-in", FY.from, FY.to],
    ["co-sg", FY.from, FY.to],
    ["co-in", "2026-06-15", "2026-07-01"],
  ])("every account of %s from %s to %s: opening and closing equal the trial balance row", (companyId, from, to) => {
    const rows = trialBalance(BOOK, { companyId, from, to });
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) {
      const l = gl(row.code, { companyId, from, to });
      expect([row.code, l.opening, l.closing]).toEqual([row.code, row.opening, row.closing]);
      expect(l.rows.reduce((n, r) => n + r.debit, 0)).toBe(row.debit);
      expect(l.rows.reduce((n, r) => n + r.credit, 0)).toBe(row.credit);
    }
  });

  it("only reads the asked company's journals", () => {
    expect(gl("1100", { companyId: "co-sg" })).toMatchObject({ opening: 0, closing: 470_000 });
    expect(gl("1100", { companyId: "co-xx" })).toEqual({ opening: 0, rows: [], closing: 0 });
  });
});

describe("normal side (AC 1)", () => {
  it("reads liabilities, equity and income on the credit side, so a credit raises the balance", () => {
    expect(gl("3000")).toMatchObject({ opening: 100_000, closing: 100_000 });
    expect(gl("2200").rows.map((r) => r.balance)).toEqual([1_800]);
    const pay = gl("2000");
    expect(pay.rows.map((r) => [r.debit, r.credit, r.balance])).toEqual([
      [0, 47_200, 47_200],
      [47_200, 0, 0],
    ]);
    expect(pay.closing).toBe(0);
  });

  it("reads sales returns (contra-income) on the debit side", () => {
    expect(gl("4050").closing).toBe(2_000);
  });

  it("reads a code the chart does not have on the debit side", () => {
    expect(gl("7777")).toMatchObject({ opening: 0, closing: 500, rows: [{ number: "JE-IN-2627-000006", debit: 500, credit: 0, balance: 500 }] });
    // and an empty chart reads every account, even a liability code, on the debit side
    expect(gl("2000", {}, BOOK, []).closing).toBe(0);
    expect(gl("2000", { to: "2026-07-31" }, BOOK, []).closing).toBe(-47_200);
  });

  it("an account with no lines at all is zero throughout", () => {
    expect(gl("6900")).toEqual({ opening: 0, rows: [], closing: 0 });
  });
});

describe("range (AC 1)", () => {
  it("from > to is empty with zero opening and closing, even when the account moved", () => {
    expect(gl("1100", { from: "2026-07-01", to: "2026-06-30" })).toEqual({ opening: 0, rows: [], closing: 0 });
  });

  it("both range ends are inclusive; the day before goes to opening and the day after is left out", () => {
    const l = gl("1100", { from: "2026-03-31", to: "2026-03-31" });
    expect(l).toMatchObject({ opening: 0, closing: 100_000 });
    expect(l.rows.map((r) => r.number)).toEqual(["JE-IN-2526-000001"]);

    const y = gl("1100");
    expect(y.opening).toBe(100_000); // 31 Mar is before 1 Apr
    expect(y.rows.map((r) => r.number)).not.toContain("JE-IN-2728-000001"); // 1 Apr 2027 is after the year
    expect(gl("1140").rows.map((r) => r.date)).toEqual(["2027-03-31"]); // the last day is in
  });

  it("from = to on a day with no entries keeps the balance as opening and closing", () => {
    expect(gl("1100", { from: "2026-06-16", to: "2026-06-16" })).toEqual({ opening: 123_600, rows: [], closing: 123_600 });
  });
});

describe("rows", () => {
  it("are in date then number order whatever order the journals come in", () => {
    const js = [
      je("JE-IN-2627-000010", "co-in", "2026-05-02", [L("1100", 10, 0), L("4000", 0, 10)]),
      je("JE-IN-2627-000002", "co-in", "2026-05-02", [L("1100", 2, 0), L("4000", 0, 2)]),
      je("JE-IN-2627-000009", "co-in", "2026-05-01", [L("1100", 9, 0), L("4000", 0, 9)]),
    ];
    const l = gl("1100", {}, js);
    expect(l.rows.map((r) => r.number)).toEqual(["JE-IN-2627-000009", "JE-IN-2627-000002", "JE-IN-2627-000010"]);
    expect(l.rows.map((r) => r.balance)).toEqual([9, 11, 21]);
  });

  it("carry date, number, memo and source of their journal", () => {
    const src = { type: "receipt", id: "rcp-1", key: "receipt:rcp-1" };
    const j = { ...je("JE-IN-2627-000001", "co-in", "2026-05-01", [L("1300", 5, 0), L("2100", 0, 5)], "GRN 1"), source: src } as Journal;
    expect(gl("2100", {}, [j]).rows).toEqual([{ date: "2026-05-01", number: "JE-IN-2627-000001", memo: "GRN 1", source: src, debit: 0, credit: 5, balance: 5 }]);
  });

  it("two lines on the same account in one journal give two rows", () => {
    const j = je("JE-IN-2627-000001", "co-in", "2026-05-01", [L("1100", 7, 0), L("1100", 3, 0), L("4000", 0, 10)]);
    expect(gl("1100", {}, [j]).rows.map((r) => r.balance)).toEqual([7, 10]);
  });

  it("show a reversal and its original, and the account nets to zero", () => {
    const original = je("JE-IN-2627-000001", "co-in", "2026-06-01", [L("6100", 1_250, 0), L("2000", 0, 1_250)], "Gateway fee");
    const made = reverseJournal(original, "2026-06-05", "u", "wrong vendor", [original]);
    if (!made.ok) throw new Error(made.error);
    const reversal: Journal = { ...made.patch.journal, number: "JE-IN-2627-000002", periodId: "p" };
    const l = gl("2000", {}, [reversal, original]);
    expect(l.rows.map((r) => [r.number, r.debit, r.credit, r.balance])).toEqual([
      ["JE-IN-2627-000001", 0, 1_250, 1_250],
      ["JE-IN-2627-000002", 1_250, 0, 0],
    ]);
    expect(l.rows[1]!.memo).toBe("Reversal of JE-IN-2627-000001: wrong vendor");
    expect(l.closing).toBe(0);
  });

  it("never gives -0 for a credit-normal account that nets to zero or a zero line", () => {
    const js = [
      je("JE-IN-2627-000001", "co-in", "2026-03-01", [L("1100", 0, 0), L("2000", 0, 0)]),
      je("JE-IN-2627-000002", "co-in", "2026-05-01", [L("1100", 40, 0), L("2000", 0, 40)]),
      je("JE-IN-2627-000003", "co-in", "2026-05-02", [L("2000", 40, 0), L("1100", 0, 40)]),
    ];
    const l = gl("2000", {}, js);
    expect(Object.is(l.opening, -0)).toBe(false);
    expect(Object.is(l.closing, -0)).toBe(false);
    for (const r of l.rows) expect(Object.is(r.balance, -0)).toBe(false);
    const empty = gl("2000", { from: "2027-01-01", to: "2026-01-01" }, js);
    expect(Object.is(empty.opening, -0) || Object.is(empty.closing, -0)).toBe(false);
  });

  it("empty journals give an empty ledger", () => {
    expect(gl("1100", {}, [])).toEqual({ opening: 0, rows: [], closing: 0 });
  });
});
