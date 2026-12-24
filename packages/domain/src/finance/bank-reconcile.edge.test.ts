import { describe, expect, it } from "vitest";

import type { BankLine } from "./bank-match";
import { finishProblems, reconcileFigures, undoProblem, type BankReconciliation } from "./bank-reconcile";
import type { Journal } from "./journal";

const account = { id: "bank-in-main", companyId: "co-in", ledgerCode: "1100", startOn: "2026-11-01" };
let n = 0;
const journal = (number: string, date: string, amount: number, type = "settlement", extra: Partial<Journal> = {}): Journal => ({
  number, periodId: "p", companyId: "co-in", date, memo: number, by: "u", at: date,
  source: { type, id: number, key: `${type}:${number}` },
  lines: [
    { account: "1100", debit: Math.max(amount, 0), credit: Math.max(-amount, 0) },
    { account: "3000", debit: Math.max(-amount, 0), credit: Math.max(amount, 0) },
  ],
  ...extra,
});
const line = (date: string, amountMinor: number, journals?: string[], accountId = account.id): BankLine => ({
  id: `l-${++n}`, createdAt: "x", updatedAt: "x", accountId, importId: "i", line: n, date, description: "d", amountMinor,
  ...(journals && { match: { journals, by: "u", at: "x" } }),
});
const rec = (id: string, endDate: string, status: BankReconciliation["status"] = "finished", accountId = account.id): BankReconciliation => ({
  id, createdAt: "x", updatedAt: "x", accountId, endDate, closingMinor: 0, status, finishedBy: "u", finishedAt: "x",
});
/** The ledger balance of the bank code on a date, straight from the journals: what the book figure must tie to. */
const ledgerOn = (js: readonly Journal[], date: string) =>
  js.filter((j) => j.companyId === account.companyId && j.date <= date).flatMap((j) => j.lines).reduce((s, l) => (l.account === "1100" ? s + l.debit - l.credit : s), 0);

// E23 R9 worked example.
const journals = [
  journal("OPEN", "2026-11-01", 80_000_000, "opening-balance"),
  journal("S1", "2026-11-10", 497_769),
  journal("S2", "2026-11-10", 546_589),
  journal("S3", "2026-11-10", 390_462),
  journal("CHG", "2026-11-28", -25_000, "bank-line"),
  journal("DEP", "2026-11-29", 500_000, "deposit"),
];
const lines = [line("2026-11-11", 1_434_820, ["S1", "S2", "S3"]), line("2026-11-28", -25_000, ["CHG"])];
const statement = { endDate: "2026-11-30", closingMinor: 81_409_820 };
const today = "2026-12-24";

describe("reconcileFigures edges", () => {
  it("AC1: the worked example ties the book figure to the ledger on the end date", () => {
    const f = reconcileFigures(account, journals, lines, statement);
    expect(f).toMatchObject({ clearedMinor: 81_409_820, differenceMinor: 0, bookMinor: 81_909_820 });
    expect(f.bookMinor).toBe(ledgerOn(journals, statement.endDate));
  });

  it("starting balance takes a journal dated the day before startOn but not one dated on startOn", () => {
    const js = [journal("PRE", "2026-10-31", 1000, "deposit"), journal("ON", "2026-11-01", 2000, "deposit")];
    const f = reconcileFigures(account, js, [], { endDate: "2026-11-30", closingMinor: 1000 });
    expect(f).toMatchObject({ startingMinor: 1000, clearedMinor: 1000, differenceMinor: 0, bookMinor: 3000 });
    expect(f.notAtBank.map((e) => e.journal)).toEqual(["ON"]);
  });

  it("an opening-balance journal and its reversal net to a 0 starting balance and show no entry", () => {
    const js = [
      journal("OPEN", "2026-11-01", 80_000_000, "opening-balance"),
      journal("REV", "2026-11-15", -80_000_000, "x", { source: "manual", reversalOf: "OPEN" }),
    ];
    const f = reconcileFigures(account, js, [], { endDate: "2026-11-30", closingMinor: 0 });
    expect(f).toMatchObject({ startingMinor: 0, clearedMinor: 0, differenceMinor: 0, bookMinor: 0, notAtBank: [], bankAhead: [] });
  });

  it("a matched line dated on the end date is cleared; one dated the day after is not", () => {
    const js = [journal("A", "2026-11-30", 500, "deposit"), journal("B", "2026-11-30", 300, "deposit")];
    const ls = [line("2026-11-30", 500, ["A"]), line("2026-12-01", 300, ["B"])];
    const f = reconcileFigures(account, js, ls, { endDate: "2026-11-30", closingMinor: 500 });
    expect(f).toMatchObject({ clearedMinor: 500, differenceMinor: 0, bookMinor: 800, bankAhead: [] });
    expect(f.notAtBank.map((e) => e.journal)).toEqual(["B"]);
  });

  it("AC3: a negative closing 1 paisa off gives a -1 difference and a -0.01 sentence", () => {
    const js = [journal("PAY", "2026-11-05", -5000, "payment")];
    const ls = [line("2026-11-05", -5000, ["PAY"])];
    const s = { endDate: "2026-11-30", closingMinor: -5001 };
    expect(reconcileFigures(account, js, ls, s)).toMatchObject({ startingMinor: 0, clearedMinor: -5000, differenceMinor: -1, bookMinor: -5001 });
    expect(finishProblems(account, js, ls, [], s, { today })).toEqual(["The difference is -0.01; it must be 0."]);
  });

  it("AC4: bankAhead holds the 1 December entry shown on a 30 November line, and the book still ties", () => {
    const js = [...journals, journal("LATE", "2026-12-01", -1000, "expense"), journal("LATER", "2026-12-02", -400, "expense")];
    // LATER is matched to a line after the end date: neither ahead nor out on 30 November.
    const ls = [...lines, line("2026-11-30", -1000, ["LATE"]), line("2026-12-02", -400, ["LATER"])];
    const f = reconcileFigures(account, js, ls, { ...statement, closingMinor: 81_408_820 });
    expect(f).toMatchObject({ differenceMinor: 0, bookMinor: 81_909_820 });
    expect(f.bankAhead.map((e) => ({ journal: e.journal, amountMinor: e.amountMinor }))).toEqual([{ journal: "LATE", amountMinor: -1000 }]);
    expect(f.notAtBank.map((e) => e.journal)).toEqual(["DEP"]);
    expect(f.bookMinor).toBe(ledgerOn(js, "2026-11-30"));
  });

  it("ignores another account's lines and another company's journals", () => {
    const js = [...journals, journal("SG", "2026-11-12", 9999, "deposit", { companyId: "co-sg" })];
    const ls = [...lines, line("2026-11-12", 9999, ["SG"], "bank-sg-main"), line("2026-11-13", 7, undefined, "bank-sg-main")];
    const f = reconcileFigures(account, js, ls, statement);
    expect(f).toMatchObject({ startingMinor: 80_000_000, clearedMinor: 81_409_820, differenceMinor: 0, bookMinor: 81_909_820 });
    expect(f.notAtBank.map((e) => e.journal)).toEqual(["DEP"]);
    expect(finishProblems(account, js, ls, [rec("sg", "2026-12-15", "finished", "bank-sg-main")], statement, { today })).toEqual([]);
  });

  it("AC6: no figure is -0", () => {
    const cases = [
      reconcileFigures(account, [], [], { endDate: "2026-11-30", closingMinor: -0 }),
      reconcileFigures(account, [journal("IN", "2026-11-02", 500, "deposit"), journal("OUT", "2026-11-03", -500, "payment")],
        [line("2026-11-02", 500, ["IN"]), line("2026-11-03", -500, ["OUT"])], { endDate: "2026-11-30", closingMinor: -0 }),
      reconcileFigures(account, [journal("PRE", "2026-10-30", -300, "payment"), journal("PRE2", "2026-10-31", 300, "deposit")], [], { endDate: "2026-11-30", closingMinor: -0 }),
      reconcileFigures(account, journals, lines, statement),
    ];
    for (const f of cases) {
      for (const v of [f.startingMinor, f.clearedMinor, f.differenceMinor, f.bookMinor, ...f.notAtBank.map((e) => e.amountMinor), ...f.bankAhead.map((e) => e.amountMinor)]) {
        expect(Object.is(v, -0)).toBe(false);
      }
    }
  });
});

describe("finishProblems edges", () => {
  it("ignores unmatched lines dated after the end date", () => {
    const ls = [...lines, line("2026-12-01", 123), line("2026-12-05", -45)];
    expect(finishProblems(account, journals, ls, [], statement, { today })).toEqual([]);
    expect(reconcileFigures(account, journals, ls, statement).differenceMinor).toBe(0);
  });

  it("uses the singular for one unmatched line and the plural for two", () => {
    expect(finishProblems(account, journals, [...lines, line("2026-11-30", 1)], [], statement, { today })).toEqual(["1 statement line up to 2026-11-30 is not matched."]);
    expect(finishProblems(account, journals, [...lines, line("2026-11-29", 1), line("2026-11-30", 2)], [], statement, { today })).toEqual([
      "2 statement lines up to 2026-11-30 are not matched.",
    ]);
  });

  it("refuses an end date equal to the last reconciled date and accepts the day after", () => {
    expect(finishProblems(account, journals, lines, [rec("r1", "2026-11-30")], statement, { today })).toEqual([
      "The end date must be after 2026-11-30, the last reconciled date.",
    ]);
    expect(finishProblems(account, journals, lines, [rec("r1", "2026-11-29")], statement, { today })).toEqual([]);
    expect(finishProblems(account, journals, lines, [rec("r1", "2026-11-30")], { ...statement, endDate: "2026-12-01" }, { today })).toEqual([]);
  });

  it("the last reconciled date ignores undone records", () => {
    const all = [rec("r1", "2026-10-31"), rec("r2", "2026-11-30", "undone"), rec("r3", "2026-12-20", "undone")];
    expect(finishProblems(account, journals, lines, all, statement, { today })).toEqual([]);
  });

  it("accepts an end date of today and refuses tomorrow", () => {
    expect(finishProblems(account, journals, lines, [], statement, { today: "2026-11-30" })).toEqual([]);
    expect(finishProblems(account, journals, lines, [], statement, { today: "2026-11-29" })).toEqual(["The end date cannot be after today."]);
  });

  it("AC2: lists all four problems at once, in order", () => {
    const ls = [...lines, line("2026-12-30", 1), line("2026-12-31", 2)];
    expect(finishProblems(account, journals, ls, [rec("r1", "2026-12-31")], { endDate: "2026-12-31", closingMinor: 81_409_821 }, { today })).toEqual([
      "The difference is 0.01; it must be 0.",
      "2 statement lines up to 2026-12-31 are not matched.",
      "The end date must be after 2026-12-31, the last reconciled date.",
      "The end date cannot be after today.",
    ]);
  });
});

describe("undoProblem edges", () => {
  it("AC5: with two finished records only the newer can be undone, whatever the array order", () => {
    const all = [rec("r2", "2026-11-30"), rec("r1", "2026-10-31")];
    expect(undoProblem(all[0]!, all, { periodOpen: true })).toBeUndefined();
    expect(undoProblem(all[1]!, all, { periodOpen: true })).toBe("Only the latest reconciliation can be undone.");
  });

  it("an undone latest makes the previous finished one the latest; another account's record does not count", () => {
    const all = [rec("r1", "2026-10-31"), rec("r2", "2026-11-30", "undone"), rec("sg", "2026-12-15", "finished", "bank-sg-main")];
    expect(undoProblem(all[0]!, all, { periodOpen: true })).toBeUndefined();
    expect(undoProblem(all[1]!, all, { periodOpen: true })).toBe("This reconciliation is already undone.");
  });

  it("AC5: a closed month refuses the latest; an undone record says undone even in a closed month", () => {
    const all = [rec("r1", "2026-10-31"), rec("r2", "2026-11-30"), rec("r3", "2026-12-15", "undone")];
    expect(undoProblem(all[1]!, all, { periodOpen: false })).toBe("The month holding 2026-11-30 is closed.");
    expect(undoProblem(all[2]!, all, { periodOpen: false })).toBe("This reconciliation is already undone.");
    expect(undoProblem(all[0]!, all, { periodOpen: false })).toBe("Only the latest reconciliation can be undone.");
  });
});
