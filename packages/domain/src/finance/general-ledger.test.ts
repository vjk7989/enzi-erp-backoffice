import { describe, expect, it } from "vitest";

import { STARTER_CHART } from "./books";
import { generalLedger } from "./general-ledger";
import { trialBalance, type Journal } from "./journal";

const je = (number: string, date: string, debit: string, credit: string, amount: number, companyId = "co-in"): Journal => ({
  number,
  companyId,
  date,
  periodId: "p",
  source: "manual",
  memo: number,
  lines: [
    { account: debit, debit: amount, credit: 0 },
    { account: credit, debit: 0, credit: amount },
  ],
  by: "u",
  at: date,
});

const journals = [
  je("JE-3", "2026-05-02", "2000", "1100", 300),
  je("JE-1", "2026-03-31", "1100", "2000", 1000),
  je("JE-2", "2026-05-02", "1100", "2000", 500),
  je("JE-4", "2027-04-01", "1100", "2000", 9),
  je("JE-5", "2026-06-01", "9999", "1100", 70),
  je("JE-6", "2026-06-01", "1100", "3000", 40, "co-sg"),
];
const range = { companyId: "co-in", from: "2026-04-01", to: "2027-03-31" };
const gl = (account: string, over = {}) => generalLedger(journals, STARTER_CHART, { ...range, account, ...over });

describe("generalLedger", () => {
  it("opens with earlier movement and runs the balance in date then number order", () => {
    const l = gl("1100");
    expect(l.opening).toBe(1000);
    expect(l.rows.map((r) => [r.number, r.balance])).toEqual([
      ["JE-2", 1500],
      ["JE-3", 1200],
      ["JE-5", 1130],
    ]);
    expect(l.closing).toBe(1130);
  });

  it("reads a liability on the credit side and an unknown code on the debit side", () => {
    expect(gl("2000")).toMatchObject({ opening: 1000, closing: 1200 });
    expect(gl("9999")).toMatchObject({ opening: 0, closing: 70 });
  });

  it.each(["co-in", "co-sg"])("closes like the trial balance for every account of %s", (companyId) => {
    for (const row of trialBalance(journals, { ...range, companyId })) {
      expect(gl(row.code, { companyId }).closing).toBe(row.closing);
    }
  });

  it("is empty when from is after to", () => {
    expect(gl("1100", { from: "2026-07-01", to: "2026-06-01" })).toEqual({ opening: 0, rows: [], closing: 0 });
  });
});
