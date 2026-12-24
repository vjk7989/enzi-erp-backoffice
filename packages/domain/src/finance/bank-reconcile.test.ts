import { describe, expect, it } from "vitest";

import type { BankLine } from "./bank-match";
import { BankReconciliationSchema, finishProblems, reconcileFigures, undoProblem, type BankReconciliation } from "./bank-reconcile";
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
const line = (date: string, amountMinor: number, journals?: string[]): BankLine => ({
  id: `l-${++n}`, createdAt: "x", updatedAt: "x", accountId: account.id, importId: "i", line: n, date, description: "d", amountMinor,
  ...(journals && { match: { journals, by: "u", at: "x" } }),
});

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
const rec = (id: string, endDate: string, status: BankReconciliation["status"] = "finished"): BankReconciliation => ({
  id, createdAt: "x", updatedAt: "x", accountId: account.id, endDate, closingMinor: 0, status, finishedBy: "u", finishedAt: "x",
});
const today = "2026-12-24";

describe("reconcileFigures", () => {
  it("gives the worked example", () => {
    const f = reconcileFigures(account, journals, lines, statement);
    expect(f).toMatchObject({ startingMinor: 80_000_000, clearedMinor: 81_409_820, differenceMinor: 0, bookMinor: 81_909_820, bankAhead: [] });
    expect(f.notAtBank.map((e) => e.journal)).toEqual(["DEP"]);
    expect(finishProblems(account, journals, lines, [], statement, { today })).toEqual([]);
  });

  it("works with an overdrawn closing", () => {
    const out = [journal("PAY", "2026-11-05", -5000, "payment")];
    const f = reconcileFigures(account, out, [line("2026-11-05", -5000, ["PAY"])], { endDate: "2026-11-30", closingMinor: -5000 });
    expect(f).toMatchObject({ clearedMinor: -5000, differenceMinor: 0, bookMinor: -5000 });
  });

  it("keeps the book tie when the bank is a day ahead of the books", () => {
    const all = [...journals, journal("LATE", "2026-12-01", -1000, "expense")];
    const f = reconcileFigures(account, all, [...lines, line("2026-11-30", -1000, ["LATE"])], { ...statement, closingMinor: 81_408_820 });
    expect(f).toMatchObject({ differenceMinor: 0, bookMinor: 81_909_820 });
    expect(f.bankAhead.map((e) => e.journal)).toEqual(["LATE"]);
  });

  it("keeps an entry that was reversed only after the end date", () => {
    const all = [...journals, journal("PAY", "2026-11-30", -700, "payment"), journal("REV", "2026-12-02", 700, "x", { source: "manual", reversalOf: "PAY" })];
    expect(reconcileFigures(account, all, lines, statement).bookMinor).toBe(81_909_120);
  });

  it("has no -0", () => {
    const f = reconcileFigures(account, [], [], { endDate: "2026-11-30", closingMinor: -0 });
    for (const v of [f.startingMinor, f.clearedMinor, f.differenceMinor, f.bookMinor]) expect(Object.is(v, 0)).toBe(true);
  });
});

describe("finishProblems", () => {
  it("lists every sentence", () => {
    expect(finishProblems(account, journals, [...lines, line("2026-12-30", 1)], [rec("r1", "2026-12-31")], { endDate: "2026-12-31", closingMinor: 0 }, { today })).toEqual([
      "The difference is -814098.20; it must be 0.",
      "1 statement line up to 2026-12-31 is not matched.",
      "The end date must be after 2026-12-31, the last reconciled date.",
      "The end date cannot be after today.",
    ]);
  });
});

describe("undoProblem", () => {
  const all = [rec("r1", "2026-10-31"), rec("r2", "2026-11-30"), rec("r3", "2026-12-15", "undone")];
  it("allows only the latest finished one in an open month", () => {
    expect(undoProblem(all[1]!, all, { periodOpen: true })).toBeUndefined();
    expect(undoProblem(all[0]!, all, { periodOpen: true })).toBe("Only the latest reconciliation can be undone.");
    expect(undoProblem(all[2]!, all, { periodOpen: true })).toBe("This reconciliation is already undone.");
    expect(undoProblem(all[1]!, all, { periodOpen: false })).toBe("The month holding 2026-11-30 is closed.");
    expect(BankReconciliationSchema.safeParse(all[1]).success).toBe(true);
  });
});
