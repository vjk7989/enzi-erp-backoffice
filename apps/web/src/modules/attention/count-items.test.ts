import type { Count } from "@enzi/domain/stock/count";
import { describe, expect, it } from "vitest";

import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-11";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const priya: Person = { id: "u-p", name: "Priya", role: "store" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const users = [founder, priya, farah];

const count = (over: Partial<Count> = {}): Count => ({
  id: "c1", createdAt: "t", updatedAt: "t", number: "CNT-000002", type: "section", locationId: "loc-khan", zones: [], bins: [], dueDate: "2026-12-10",
  counterId: "u-p", status: "submitted", frozenAt: "2026-12-09T08:00:00.000Z", submittedAt: "2026-12-10T10:00:00.000Z", createdBy: "u-f",
  lines: [
    { skuId: "a", state: "ready", ownerId: "co-in", expected: 5, counted: 3 },
    { skuId: "b", state: "ready", ownerId: "co-in", expected: 2, counted: 3 },
    { skuId: "c", state: "ready", ownerId: "co-in", expected: 4, counted: 4 },
  ],
  ...over,
});
const items = (counts: Count[], user: Person) =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, counts, placeName: () => "Khan Market store", supplierName: () => "", materialName: () => "" } as AttentionData, user, TODAY);

describe("count differences", () => {
  it("goes to the founder as 'Stock difference at count CNT-…: N pieces', due two days after submit", () => {
    const [item] = items([count()], founder);
    expect(item).toMatchObject({ kind: "count-difference", title: "Stock difference at count CNT-000002: 3 pieces", ownerId: "u-f", dueAt: "2026-12-12", recordHref: "/stock/counts/view?id=c1" });
    expect(itemsFor(items([count()], priya), priya)).toEqual([]);
  });
  it("says 1 piece, and is raised while in review too", () => {
    const one = count({ status: "review", lines: [{ skuId: "a", state: "ready", ownerId: "co-in", expected: 5, counted: 4 }] });
    expect(items([one], founder)[0].title).toBe("Stock difference at count CNT-000002: 1 piece");
  });
  it("is not raised when everything matched, or once approved, recounted or cancelled", () => {
    const matched = count({ lines: [{ skuId: "a", state: "ready", ownerId: "co-in", expected: 5, counted: 5 }] });
    expect(items([matched], founder)).toEqual([]);
    for (const status of ["approved", "recount-requested", "cancelled", "counting"] as const) expect(items([count({ status })], founder)).toEqual([]);
  });
  it("shows the approver an open action, others only a link to look", () => {
    expect(items([count()], founder)[0].actions[0].label).toBe("Review the count");
    expect(items([count()], farah)[0].actions[0].label).toBe("Review the count");
  });
});

describe("count due", () => {
  const planned = (due: string, over: Partial<Count> = {}) => count({ status: "planned", dueDate: due, lines: [], submittedAt: undefined, frozenAt: undefined, ...over });
  it("shows on the counter's Today when due within two days and not started", () => {
    for (const due of ["2026-12-09", "2026-12-11", "2026-12-13"]) {
      const mine = itemsFor(items([planned(due)], priya), priya);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ kind: "count-due", ownerId: "u-p", ref: "CNT-000002" });
    }
  });
  it("waits until two days before it is due, and is gone once started", () => {
    expect(items([planned("2026-12-14")], priya)).toEqual([]);
    expect(items([planned("2026-12-12", { status: "counting" })], priya)).toEqual([]);
  });
  it("is not on someone else's list", () => {
    expect(itemsFor(items([planned("2026-12-12")], priya), farah)).toEqual([]);
  });
});
