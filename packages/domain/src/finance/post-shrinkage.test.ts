import { describe, expect, it } from "vitest";

import { postShrinkage, type StockMovement } from "./post-stock";
import type { CostEvent } from "./valuation";

const ev = (companyId: string, skuId: string, qty: number, valueMinor: number): CostEvent => ({ companyId, skuId, date: "2026-01-01", seq: 1, kind: "receipt", qty, valueMinor });
const costs = [ev("co-in", "A", 10, 400000), ev("co-in", "B", 10, 250000), ev("co-in", "C", 10, 400000), ev("co-sg", "A", 10, 100000)];
const mv = (o: Partial<StockMovement>): StockMovement => ({ at: "2026-12-10T10:00:00+05:30", skuId: "A", qty: -2, ownerId: "co-in", kind: "adjustment", refType: "adjustment", refId: "adj-1", ...o });
const drafts = (r: ReturnType<typeof postShrinkage>) => {
  if (!("drafts" in r)) throw new Error(r.refusal);
  return r.drafts;
};

describe("postShrinkage", () => {
  it("a loss of 2 at 400.00 is Dr 5300 / Cr 1300 of 80000", () => {
    const [d] = drafts(postShrinkage([mv({})], costs, undefined, "stock-adjustment"));
    expect(d!.lines).toEqual([{ account: "5300", debit: 80000, credit: 0 }, { account: "1300", debit: 0, credit: 80000 }]);
    expect(d).toMatchObject({ memo: "Stock adjustment adj-1", date: "2026-12-10", companyId: "co-in" });
    expect(d!.source).toMatchObject({ key: "stock-adjustment:adj-1:co-in" });
  });
  it("a gain is the reverse", () => {
    const [d] = drafts(postShrinkage([mv({ qty: 2 })], costs, undefined, "stock-adjustment"));
    expect(d!.lines).toEqual([{ account: "1300", debit: 80000, credit: 0 }, { account: "5300", debit: 0, credit: 80000 }]);
  });
  it("a count nets +1 A and -3 B to a 35000 loss", () => {
    const rows = [mv({ kind: "count-correction", refType: "count", refId: "cnt-1", qty: 1 }), mv({ kind: "count-correction", refType: "count", refId: "cnt-1", skuId: "B", qty: -3 })];
    const [d] = drafts(postShrinkage(rows, costs, undefined, "stock-count"));
    expect(d!.lines).toEqual([{ account: "5300", debit: 35000, credit: 0 }, { account: "1300", debit: 0, credit: 35000 }]);
    expect(d!.memo).toBe("Stock count cnt-1");
  });
  it("a net of nothing posts nothing", () => {
    const rows = [mv({ refId: "cnt-2", qty: 1 }), mv({ refId: "cnt-2", skuId: "C", qty: -1 })];
    expect(postShrinkage(rows, costs, undefined, "stock-count")).toEqual({ drafts: [] });
  });
  it("names the missing cost", () => {
    expect(postShrinkage([mv({ skuId: "X", at: "2026-12-20T10:00:00+05:30" })], costs, undefined, "stock-adjustment")).toEqual({ refusal: "Stock adjustment adj-1: No cost for X on 2026-12-20" });
  });
  it("one draft per owner and reference, in the owner's currency costs", () => {
    const ds = drafts(postShrinkage([mv({}), mv({ ownerId: "co-sg" })], costs, undefined, "stock-adjustment"));
    expect(ds.map((d) => [d.companyId, d.lines[0]!.debit])).toEqual([["co-in", 80000], ["co-sg", 20000]]);
  });
});
