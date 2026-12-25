// E31.10 edges (rule R8, spec "E31.10"): the split of late landed cost and its journal lines. Quantities are thousandths, money is minor units.
import { describe, expect, it } from "vitest";

import type { Book } from "./books";
import { validateJournal } from "./journal";
import type { LandedCost } from "./landed-cost";
import { postLandedCost, splitLanded, type LandedSplit } from "./post-buying";

const book = (value: boolean, status: "confirmed" | "placeholder"): Book => ({
  companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [{ key: "importIgstRecoverable", value, status }],
});
const lc = (charges: LandedCost["charges"]) => ({ id: "lc1", number: "LC-1", receiptId: "r1", charges, lineWeights: {}, status: "posted", history: [] }) as unknown as LandedCost;
const post = (charges: LandedCost["charges"], b: Book, split?: (payer: string, i: number, n: number) => LandedSplit) => {
  const r = postLandedCost({ books: [b], rates: [], date: "2026-12-05", lc: lc(charges), split });
  if ("refusal" in r) throw new Error(r.refusal);
  expect(r.drafts).toHaveLength(1);
  expect(validateJournal(r.drafts[0]!, b)).toBeUndefined();
  return r.drafts[0]!;
};
const shape = (d: { lines: { account: string; debit: number; credit: number }[] }) => d.lines.map((l) => [l.account, l.debit, l.credit]);
const FREIGHT = { kind: "freight", amount: 1000, currency: "INR", payerCompanyId: "co-in" } as const;
const IGST = { kind: "import-igst", amount: 900, currency: "INR", payerCompanyId: "co-in" } as const;

describe("splitLanded", () => {
  it.each([
    // amount, q, held, customsOut -> inventory, customs, sold
    ["nothing costed in yet", 500, 0, 5000, 2000, [500, 0, 0]],
    ["held is exactly what was costed", 500, 3000, 3000, 0, [500, 0, 0]],
    ["one thousandth is gone", 100_000, 1000, 999, 0, [99_900, 0, 100]],
    ["held is below zero", 500, 3000, -1000, 0, [0, 0, 500]],
    ["more cleared than is gone", 900, 3000, 2000, 5000, [600, 300, 0]],
    ["one paisa over three equal parts", 1, 3000, 1000, 1000, [1, 0, 0]],
    ["two paise over three equal parts", 2, 3000, 1000, 1000, [1, 1, 0]],
    ["an amount of zero", 0, 3000, 1000, 1000, [0, 0, 0]],
  ])("%s", (_name, amount, q, held, customsOut, want) => {
    const s = splitLanded(amount, q, held, customsOut);
    expect([s.inventory, s.customs, s.sold]).toEqual(want);
    expect(s.inventory + s.customs + s.sold).toBe(amount);
  });
});

describe("postLandedCost with a split", () => {
  it("gives each charge its own index and converted amount, and leaves out zero lines", () => {
    const calls: unknown[] = [];
    const d = post([FREIGHT, { ...FREIGHT, amount: 7 }], book(true, "confirmed"), (...a) => {
      calls.push(a);
      return a[1] === 0 ? { inventory: 0, customs: 0, sold: a[2] } : { inventory: 3, customs: 4, sold: 0 };
    });
    expect(calls).toEqual([["co-in", 0, 1000], ["co-in", 1, 7]]);
    expect(shape(d)).toEqual([["5000", 1000, 0], ["2150", 0, 1000], ["1300", 3, 0], ["5010", 4, 0], ["2150", 0, 7]]);
  });

  it("splits import IGST only when it is confirmed as not recoverable", () => {
    const third = (_p: string, _i: number, n: number) => ({ inventory: n - n / 3, customs: 0, sold: n / 3 });
    const whole = [["1410", 900, 0], ["2160", 0, 900]];
    expect(shape(post([IGST], book(true, "confirmed"), third))).toEqual(whole);
    expect(shape(post([IGST], book(true, "placeholder"), third))).toEqual(whole);
    expect(shape(post([IGST], book(false, "placeholder"), third))).toEqual(whole);
    expect(shape(post([IGST], book(false, "confirmed"), third))).toEqual([["1300", 600, 0], ["5000", 300, 0], ["2160", 0, 900]]);
    // without a split it stays whole, as before
    expect(shape(post([IGST], book(false, "confirmed")))).toEqual([["1300", 900, 0], ["2160", 0, 900]]);
  });
});
