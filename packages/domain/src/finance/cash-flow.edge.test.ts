// E22.3 edges (R4, ADR-215): each section from one journal, ties on balanced books, Unclassified without double counting,
// clearing accounts as cash, empty range with no -0, and one company kept apart from the other.
import { describe, expect, it } from "vitest";

import { STARTER_CHART, type ChartAccount } from "./books";
import { cashFlow, type CashFlow } from "./cash-flow";
import { trialBalance, type Journal, type JournalLine } from "./journal";

const chart: ChartAccount[] = [
  ...STARTER_CHART,
  { code: "1500", name: "Equipment", type: "asset", subType: "fixed-asset", normal: "debit" },
  { code: "2700", name: "Term loan", type: "liability", subType: "long-term-liability", normal: "credit" },
];

const L = (account: string, debit: number, credit: number): JournalLine => ({ account, debit, credit });
let seq = 0;
const je = (date: string, lines: JournalLine[], companyId = "co-in"): Journal => ({
  number: `JE-${++seq}`,
  companyId,
  date,
  periodId: "p",
  source: "manual",
  memo: "m",
  lines,
  by: "u",
  at: `${date}T05:00:00.000Z`,
});
const pair = (date: string, debit: string, credit: string, amount: number, companyId = "co-in") => je(date, [L(debit, amount, 0), L(credit, 0, amount)], companyId);

const flow = (journals: Journal[], companyId = "co-in", from = "2026-12-01", to = "2026-12-31") =>
  cashFlow(trialBalance(journals, { companyId, from, to }, chart), chart);

const ZERO: CashFlow = {
  result: 0,
  receivable: 0,
  inventory: 0,
  currentAsset: 0,
  payable: 0,
  tax: 0,
  currentLiability: 0,
  unclassified: 0,
  operating: 0,
  fixedAsset: 0,
  investing: 0,
  longTermLiability: 0,
  equity: 0,
  financing: 0,
  net: 0,
  openingCash: 0,
  closingCash: 0,
  difference: 0,
};
const noNegativeZero = (got: CashFlow) => {
  for (const [key, value] of Object.entries(got)) expect(Object.is(value, -0), `${key} is -0`).toBe(false);
};

describe("cashFlow: one journal per section (AC 1)", () => {
  it("a cash sale raises operating and closing cash by the amount", () => {
    expect(flow([pair("2026-12-02", "1100", "4000", 700)])).toEqual({ ...ZERO, result: 700, operating: 700, net: 700, closingCash: 700 });
  });

  it("a sale with GST output: tax adds to operating, the whole receipt is operating cash", () => {
    const got = flow([je("2026-12-02", [L("1100", 118, 0), L("4000", 0, 100), L("2200", 0, 18)])]);
    expect(got).toMatchObject({ result: 100, tax: 18, operating: 118, net: 118, closingCash: 118, difference: 0 });
  });

  it("a buy on credit nets to 0 operating cash (inventory out, payable in)", () => {
    const got = flow([pair("2026-12-03", "1300", "2000", 300)]);
    expect(got).toMatchObject({ inventory: -300, payable: 300, operating: 0, net: 0, difference: 0 });
    expect(Object.is(got.operating, -0)).toBe(false);
  });

  it("a credit sale then its collection: receivable nets out and operating is the cash received", () => {
    const got = flow([pair("2026-12-02", "1250", "4000", 400), pair("2026-12-09", "1100", "1250", 250)]);
    expect(got).toMatchObject({ result: 400, receivable: -150, operating: 250, closingCash: 250, difference: 0 });
  });

  it("share capital is financing only", () => {
    expect(flow([pair("2026-12-04", "1100", "3000", 200)])).toMatchObject({ equity: 200, financing: 200, operating: 0, investing: 0, net: 200, difference: 0 });
  });

  it("a term loan is long-term financing", () => {
    expect(flow([pair("2026-12-04", "1100", "2700", 900)])).toMatchObject({ longTermLiability: 900, financing: 900, operating: 0, difference: 0 });
  });

  it("a fixed-asset debit paid in cash is investing only", () => {
    expect(flow([pair("2026-12-05", "1500", "1100", 150)])).toMatchObject({ fixedAsset: -150, investing: -150, operating: 0, financing: 0, net: -150, closingCash: -150, difference: 0 });
  });

  it("works with the default chart when none is given", () => {
    const rows = trialBalance([pair("2026-12-02", "1100", "4000", 50)], { companyId: "co-in", from: "2026-12-01", to: "2026-12-31" });
    expect(cashFlow(rows)).toMatchObject({ result: 50, operating: 50, difference: 0 });
  });
});

describe("cashFlow: ties (AC 1, ADR-215)", () => {
  it("a mixed balanced fixture with activity before the range ties to the cash balances (difference 0)", () => {
    const got = flow([
      pair("2026-11-15", "1100", "3000", 5000), // opening cash
      pair("2026-11-20", "1300", "2000", 800), // opening stock on credit
      pair("2026-12-02", "1120", "4000", 1200), // till sale
      pair("2026-12-03", "5000", "1300", 600), // COGS
      pair("2026-12-04", "2000", "1100", 500), // pay a supplier
      pair("2026-12-05", "1500", "1100", 1000), // equipment
      pair("2026-12-06", "1100", "2700", 2000), // loan
      pair("2026-12-07", "6100", "1140", 30), // gateway fee from clearing
    ]);
    expect(got).toMatchObject({ result: 570, inventory: 600, payable: -500, operating: 670, investing: -1000, financing: 2000, net: 1670, openingCash: 5000, closingCash: 6670, difference: 0 });
  });

  it("books that do not balance report the gap as the difference", () => {
    expect(flow([je("2026-12-02", [L("1100", 100, 0)])]).difference).toBe(-100);
  });
});

describe("cashFlow: Unclassified (AC 1)", () => {
  it("an unknown non-expense code credited with cash in is Unclassified + and still ties", () => {
    expect(flow([pair("2026-12-02", "1100", "9999", 40)])).toMatchObject({ unclassified: 40, operating: 40, result: 0, difference: 0 });
  });

  it("unknown 5999 (just below 6000) is Unclassified, not in the result", () => {
    expect(flow([pair("2026-12-02", "5999", "1100", 40)])).toMatchObject({ result: 0, unclassified: -40, operating: -40, difference: 0 });
  });

  it("unknown 6000-6899 codes are in the result and not counted again (6001 and 6899 edges)", () => {
    const got = flow([pair("2026-12-02", "6001", "1100", 40), pair("2026-12-03", "6899", "1100", 60)]);
    expect(got).toMatchObject({ result: -100, unclassified: 0, operating: -100, difference: 0 });
    expect(Object.is(got.unclassified, -0)).toBe(false);
  });
});

describe("cashFlow: cash accounts and empty ranges", () => {
  it("clearing accounts 1110-1140 count as cash: moving between them is no cash flow", () => {
    const got = flow([
      pair("2026-11-30", "1100", "3000", 1000),
      pair("2026-12-02", "1110", "1100", 100),
      pair("2026-12-03", "1120", "1110", 100),
      pair("2026-12-04", "1130", "1120", 100),
      pair("2026-12-05", "1140", "1130", 100),
    ]);
    expect(got).toMatchObject({ operating: 0, net: 0, openingCash: 1000, closingCash: 1000, difference: 0 });
  });

  it("a sale into each clearing account adds to closing cash", () => {
    const got = flow(["1110", "1120", "1130", "1140"].map((c) => pair("2026-12-02", c, "4000", 10)));
    expect(got).toMatchObject({ operating: 40, closingCash: 40, difference: 0 });
  });

  it("no rows: every line is 0 and none is -0", () => {
    const got = cashFlow([], chart);
    expect(got).toEqual(ZERO);
    noNegativeZero(got);
  });

  it("only activity before the range: the movement lines are 0 (not -0) and cash carries over", () => {
    const got = flow([pair("2026-11-10", "1250", "3000", 300), pair("2026-11-11", "1500", "1100", 50), pair("2026-11-12", "1300", "2000", 70), pair("2026-11-13", "1100", "9999", 20)]);
    expect(got).toMatchObject({ net: 0, openingCash: -30, closingCash: -30, difference: 0 });
    noNegativeZero(got);
  });
});

describe("cashFlow: companies", () => {
  it("co-sg journals do not reach the co-in cash flow, and the other way round", () => {
    const journals = [pair("2026-12-02", "1100", "4000", 100, "co-in"), pair("2026-12-02", "1100", "4000", 9000, "co-sg")];
    expect(flow(journals, "co-in")).toMatchObject({ operating: 100, closingCash: 100 });
    expect(flow(journals, "co-sg")).toMatchObject({ operating: 9000, closingCash: 9000 });
  });
});
