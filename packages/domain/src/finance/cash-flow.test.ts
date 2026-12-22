import { describe, expect, it } from "vitest";

import { STARTER_CHART, type ChartAccount } from "./books";
import { cashFlow } from "./cash-flow";
import { trialBalance, type Journal } from "./journal";

const chart: ChartAccount[] = [...STARTER_CHART, { code: "1500", name: "Equipment", type: "asset", subType: "fixed-asset", normal: "debit" }];

const journal = (date: string, debit: string, credit: string, amount: number): Journal => ({
  number: `JE-${date}-${debit}-${credit}`,
  companyId: "co-in",
  date,
  periodId: "p",
  source: "manual",
  memo: "m",
  lines: [
    { account: debit, debit: amount, credit: 0 },
    { account: credit, debit: 0, credit: amount },
  ],
  by: "u",
  at: `${date}T05:00:00.000Z`,
});

const flow = (...journals: Journal[]) => cashFlow(trialBalance(journals, { companyId: "co-in", from: "2026-12-01", to: "2026-12-31" }, chart), chart);

describe("cashFlow", () => {
  it("puts each movement in its section and ties to the cash balances", () => {
    const got = flow(
      journal("2026-11-30", "1100", "3000", 1000), // before the range: opening cash
      journal("2026-12-02", "1100", "4000", 500), // cash sale
      journal("2026-12-03", "1300", "2000", 300), // buy on credit
      journal("2026-12-04", "1100", "3000", 200), // share capital
      journal("2026-12-05", "1500", "1100", 150), // equipment
    );
    expect(got).toMatchObject({ result: 500, inventory: -300, payable: 300, operating: 500, investing: -150, financing: 200, net: 550, openingCash: 1000, closingCash: 1550, difference: 0 });
  });

  it("shows a code the chart lacks as unclassified and still ties", () => {
    expect(flow(journal("2026-12-02", "9999", "1100", 40))).toMatchObject({ unclassified: -40, operating: -40, difference: 0 });
  });

  it("does not count an unknown expense code twice", () => {
    expect(flow(journal("2026-12-02", "6500", "1100", 40))).toMatchObject({ result: -40, unclassified: 0, operating: -40, difference: 0 });
  });

  it("reports the difference of books that do not balance", () => {
    const lopsided = { ...journal("2026-12-02", "1100", "4000", 100), lines: [{ account: "1100", debit: 100, credit: 0 }] };
    expect(flow(lopsided).difference).toBe(-100);
  });
});
