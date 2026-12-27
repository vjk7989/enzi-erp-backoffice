import { describe, expect, it } from "vitest";

import { account, STARTER_CHART, type Book } from "./books";
import { chartFrom } from "./chart";
import { validateJournal, type TrialRow } from "./journal";
import { postShrinkage, type StockMovement } from "./post-stock";
import { profitAndLoss } from "./statements";
import type { CostEvent } from "./valuation";

// E9.1 edges (epic e9 §2.1 R2, §6 E9.1 AC 1, 2, 6). Costs: A ₹400.00, B ₹250.00, C ₹400.00, D ₹500.00 in co-in; A S$100.00 in co-sg; R is 3 units for ₹10.00 (average 333.33 paise).
const ev = (companyId: string, skuId: string, qty: number, valueMinor: number): CostEvent => ({ companyId, skuId, date: "2026-01-01", seq: 1, kind: "receipt", qty, valueMinor });
const costs = [
  ev("co-in", "A", 10, 400000),
  ev("co-in", "B", 10, 250000),
  ev("co-in", "C", 10, 400000),
  ev("co-in", "D", 10, 500000),
  ev("co-in", "R", 3, 1000),
  ev("co-sg", "A", 10, 100000),
];
const mv = (o: Partial<StockMovement>): StockMovement => ({ at: "2026-12-10T10:00:00+05:30", skuId: "A", qty: -2, ownerId: "co-in", kind: "adjustment", refType: "adjustment", refId: "adj-1", ...o });
const cnt = (o: Partial<StockMovement>): StockMovement => mv({ kind: "count-correction", refType: "count", refId: "cnt-1", ...o });
const drafts = (r: ReturnType<typeof postShrinkage>) => {
  if (!("drafts" in r)) throw new Error(r.refusal);
  return r.drafts;
};
const book = (companyId: string, currency: string): Book => ({
  companyId, currency, fiscalStartMonth: 4, status: "active", settings: [{ key: "transferMarkupPct", value: 10, status: "placeholder" }],
});
const loss = (v: number) => [{ account: "5300", debit: v, credit: 0 }, { account: "1300", debit: 0, credit: v }];
const gain = (v: number) => [{ account: "1300", debit: v, credit: 0 }, { account: "5300", debit: 0, credit: v }];

describe("R2.1 the 5300 account (AC 1)", () => {
  it("5300 Stock shrinkage is the seventh-last (1330 of E18.2, 6010 and 6210 of E35.1, then 1200, 4020 and 6600 of E25.4 follow), frozen, expense / cost-of-sales entry with a debit normal side", () => {
    expect(STARTER_CHART).toHaveLength(45);
    const last = STARTER_CHART.at(-7)!;
    expect(last).toEqual({ code: "5300", name: "Stock shrinkage", type: "expense", subType: "cost-of-sales", normal: "debit" });
    expect(Object.isFrozen(last)).toBe(true);
    expect(account("5300")).toBe(last);
    expect(chartFrom([])).toHaveLength(45);
  });
});

describe("R2.3 net value edges (AC 2)", () => {
  it("a net of exactly 0 across two SKUs with different costs posts nothing and refuses nothing", () => {
    // +2 of B (₹250) = 50000 gain; -1 of D (₹500) = 50000 loss.
    expect(postShrinkage([cnt({ skuId: "B", qty: 2 }), cnt({ skuId: "D", qty: -1 })], costs, undefined, "stock-count")).toEqual({ drafts: [] });
  });

  it("a +1 and a -1 of the same SKU in one adjustment net to 0", () => {
    expect(postShrinkage([mv({ qty: 1 }), mv({ qty: -1 })], costs, undefined, "stock-adjustment")).toEqual({ drafts: [] });
  });

  it("no rows give no drafts", () => {
    expect(postShrinkage([], costs, undefined, "stock-adjustment")).toEqual({ drafts: [] });
  });

  it("a gain and a loss mixed across SKUs net to one gain journal with two lines", () => {
    // +3 A = 120000, -2 B = 50000, -1 C = 40000: net +30000.
    const ds = drafts(postShrinkage([cnt({ qty: 3 }), cnt({ skuId: "B", qty: -2 }), cnt({ skuId: "C", qty: -1 })], costs, undefined, "stock-count"));
    expect(ds).toHaveLength(1);
    expect(ds[0]!.lines).toEqual(gain(30000));
    expect(ds[0]!.source).toEqual({ type: "stock-count", id: "cnt-1", key: "stock-count:cnt-1:co-in" });
    expect(validateJournal(ds[0]!, book("co-in", "INR"))).toBeUndefined();
  });

  it("rounding can leave a net of one paisa, which still posts: -2 R (667) and +2 R as two +1 rows (333 + 333)", () => {
    const ds = drafts(postShrinkage([mv({ skuId: "R", qty: -2 }), mv({ skuId: "R", qty: 1 }), mv({ skuId: "R", qty: 1 })], costs, undefined, "stock-adjustment"));
    expect(ds[0]!.lines).toEqual(loss(1));
  });

  it("fractional average costs round per row: one -2 row is 667, two -1 rows are 333 + 333 = 666", () => {
    const one = drafts(postShrinkage([mv({ skuId: "R", qty: -2 })], costs, undefined, "stock-adjustment"));
    expect(one[0]!.lines).toEqual(loss(667));
    const two = drafts(postShrinkage([mv({ skuId: "R", qty: -1 }), mv({ skuId: "R", qty: -1 })], costs, undefined, "stock-adjustment"));
    expect(two[0]!.lines).toEqual(loss(666));
    for (const d of [...one, ...two]) for (const l of d.lines) expect(Number.isInteger(l.debit + l.credit)).toBe(true);
  });

  it("a fractional quantity is valued at the average: -0.5 of A is 20000", () => {
    expect(drafts(postShrinkage([mv({ qty: -0.5 })], costs, undefined, "stock-adjustment"))[0]!.lines).toEqual(loss(20000));
  });

  it("the date is the latest local date of the rows, whatever their order; the memo is the label", () => {
    const ds = drafts(postShrinkage([mv({ at: "2026-12-12T10:00:00+05:30", qty: -1 }), mv({ at: "2026-12-08T10:00:00+05:30", skuId: "B", qty: -1 })], costs, undefined, "stock-adjustment"));
    expect(ds[0]).toMatchObject({ date: "2026-12-12", memo: "Stock adjustment adj-1", companyId: "co-in" });
    expect(ds[0]!.lines).toEqual(loss(65000));
  });
});

describe("R2.2 grouping by owner (AC 2, worked example co-sg)", () => {
  it("two owners on one count give two journals in their own books, each at its own costs and netted on its own", () => {
    // co-in: -1 A at ₹400.00 = loss 40000. co-sg: +1 A at S$100.00 = gain 10000. Not netted across owners.
    const ds = drafts(postShrinkage([cnt({ qty: -1 }), cnt({ ownerId: "co-sg", qty: 1 })], costs, undefined, "stock-count"));
    expect(ds.map((d) => [d.companyId, (d.source as { key: string }).key, d.memo])).toEqual([
      ["co-in", "stock-count:cnt-1:co-in", "Stock count cnt-1"],
      ["co-sg", "stock-count:cnt-1:co-sg", "Stock count cnt-1"],
    ]);
    expect(ds[0]!.lines).toEqual(loss(40000));
    expect(ds[1]!.lines).toEqual(gain(10000));
    expect(validateJournal(ds[0]!, book("co-in", "INR"))).toBeUndefined();
    expect(validateJournal(ds[1]!, book("co-sg", "SGD"))).toBeUndefined();
  });

  it("two references of one owner give two journals with their own keys", () => {
    const ds = drafts(postShrinkage([mv({ refId: "adj-1" }), mv({ refId: "adj-2", qty: 1 })], costs, undefined, "stock-adjustment"));
    expect(ds.map((d) => [(d.source as { key: string }).key, d.lines[0]!.account])).toEqual([["stock-adjustment:adj-1:co-in", "5300"], ["stock-adjustment:adj-2:co-in", "1300"]]);
  });
});

describe("R2.4 no cost (AC 2)", () => {
  it("gives the exact sentence for an adjustment", () => {
    expect(postShrinkage([mv({ refId: "adj-7", skuId: "sku-x", at: "2026-12-20T10:00:00+05:30" })], costs, undefined, "stock-adjustment")).toEqual({
      refusal: "Stock adjustment adj-7: No cost for sku-x on 2026-12-20",
    });
  });

  it("one SKU without cost refuses the whole count, even when the rest would net to 0", () => {
    const rows = [cnt({ refId: "cnt-9", qty: 1 }), cnt({ refId: "cnt-9", skuId: "C", qty: -1 }), cnt({ refId: "cnt-9", skuId: "sku-x", qty: -1 })];
    expect(postShrinkage(rows, costs, undefined, "stock-count")).toEqual({ refusal: "Stock count cnt-9: No cost for sku-x on 2026-12-10" });
  });

  it("a cost recorded only after the row date is no cost on that day", () => {
    expect(postShrinkage([mv({ at: "2025-12-31T10:00:00+05:30" })], costs, undefined, "stock-adjustment")).toEqual({
      refusal: "Stock adjustment adj-1: No cost for A on 2025-12-31",
    });
  });

  it("a row without a reference is refused", () => {
    expect(postShrinkage([mv({ refId: undefined })], costs, undefined, "stock-adjustment")).toHaveProperty("refusal");
  });
});

describe("R2.1 / FQ3 the P&L (AC 6)", () => {
  const row = (code: string, closing: number): TrialRow => ({ code, name: code, opening: 0, debit: 0, credit: 0, closing });

  it("5300 lands in Cost of goods sold, next to 5000, and lowers the gross margin", () => {
    const p = profitAndLoss([row("4000", 100000), row("5000", 30000), row("5300", 8000)]);
    expect(p).toMatchObject({ revenue: 100000, cogs: 38000, grossMargin: 62000, expenses: 0, ppv: 0 });
    expect(p.marginPct).toBe(62);
  });

  it("a shrinkage gain (a credit balance on 5300) lowers cost of goods sold, also with the live chart", () => {
    const p = profitAndLoss([row("4000", 100000), row("5000", 30000), row("5300", -5000)], chartFrom([]));
    expect(p).toMatchObject({ cogs: 25000, grossMargin: 75000, expenses: 0 });
  });
});
