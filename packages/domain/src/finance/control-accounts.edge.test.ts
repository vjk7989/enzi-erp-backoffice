// E31.5 edges: which accounts the system keeps, and the bank posting list that shares the rule.
import { describe, expect, it } from "vitest";

import { bankPostAccounts, isControlAccount } from "./bank-account";
import { STARTER_CHART } from "./books";

describe("control accounts (R4)", () => {
  it("are the inventory accounts and the eight listed codes, and nothing else in the starter chart", () => {
    expect(STARTER_CHART.filter(isControlAccount).map((a) => a.code).sort()).toEqual([
      "1200", "1250", "1300", "1310", "1320", "1330", "2000", "2100", "2300", "2400", "2410", "2500",
    ]);
  });

  it("an added inventory account counts by its sub-type; a neighbour of a listed code does not", () => {
    expect(isControlAccount({ code: "1340", subType: "inventory" })).toBe(true);
    expect(isControlAccount({ code: "1201", subType: "receivable" })).toBe(false);
    expect(isControlAccount({ code: "2001", subType: "payable" })).toBe(false);
    expect(isControlAccount({ code: "2101", subType: "payable" })).toBe(false);
  });

  it("the bank posting list is exactly what it was before the rule was shared, in the same order, plus 6010 and 6210 (E35.1), 4020 and 6600 (E25.4), without 1200", () => {
    expect(bankPostAccounts(STARTER_CHART).map((a) => a.code)).toEqual([
      "1400", "1410", "2150", "2160", "2170", "2200", "2210", "2220", "3000", "3100", "4000", "4010", "4050", "4100",
      "4200", "4900", "5000", "5010", "5100", "6000", "6100", "6200", "6900", "5300", "6010", "6210", "4020", "6600",
    ]);
  });
});
