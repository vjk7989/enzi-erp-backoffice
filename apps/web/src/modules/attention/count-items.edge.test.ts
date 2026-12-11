// S2.2.3 edges: count attention items, owners and deadlines (plan S2.2.3, discovery 11.2, benchmark P1-1).
import type { Count } from "@enzi/domain/stock/count";
import { ATTENTION_KINDS } from "@enzi/domain/activity";
import { describe, expect, it } from "vitest";

import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-11";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const founder2: Person = { id: "u-f2", name: "Second", role: "founder" };
const priya: Person = { id: "u-p", name: "Priya", role: "store" };
const rajesh: Person = { id: "u-r", name: "Rajesh", role: "warehouse" };
const farah: Person = { id: "u-fa", name: "Farah", role: "finance" };
const anil: Person = { id: "u-a", name: "Anil", role: "auditor" };
const kabir: Person = { id: "u-k", name: "Kabir", role: "designer" };
const everyone = [founder, founder2, priya, rajesh, farah, anil, kabir];

const L = (expected: number, counted?: number, skuId = "a") => ({ skuId, state: "ready" as const, ownerId: "co-in", expected, ...(counted === undefined ? {} : { counted }) });
const count = (over: Partial<Count> = {}): Count => ({
  id: "c1", createdAt: "t", updatedAt: "t", number: "CNT-000002", type: "section", locationId: "loc-khan", zones: [], bins: [], dueDate: "2026-12-10",
  counterId: "u-p", status: "submitted", frozenAt: "2026-12-09T08:00:00.000Z", submittedAt: "2026-12-10T10:00:00.000Z", createdBy: "u-f",
  lines: [L(5, 3), L(2, 3, "b")],
  ...over,
});
const planned = (due: string, over: Partial<Count> = {}) => count({ status: "planned", dueDate: due, lines: [], submittedAt: undefined, frozenAt: undefined, ...over });
const build = (counts: Count[], user: Person = founder, extra: Partial<AttentionData> = {}, users = everyone) =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, counts, placeName: () => "Khan Market store", supplierName: () => "", materialName: () => "", ...extra } as AttentionData, user, TODAY);

describe("count-difference (AC: to the founder approver, deadline submit + 2 days)", () => {
  it("is a known attention kind", () => {
    expect(ATTENTION_KINDS).toContain("count-difference");
    expect(ATTENTION_KINDS).toContain("count-due");
  });

  it("goes to the first founder, not to finance even when finance is looking", () => {
    const [item] = build([count()], farah);
    expect(item.ownerId).toBe("u-f");
    expect(itemsFor(build([count()], founder2), founder2).map((i) => i.ownerId)).not.toContain("u-f2");
  });

  it("counter, warehouse and designer do not get it on their own list", () => {
    for (const u of [priya, rajesh, kabir]) expect(itemsFor(build([count()], u), u), u.role).toEqual([]);
  });

  it("the deadline crosses a month and a year end", () => {
    expect(build([count({ submittedAt: "2026-11-29T10:00:00.000Z" })])[0].dueAt).toBe("2026-12-01");
    expect(build([count({ submittedAt: "2026-12-31T10:00:00.000Z" })])[0].dueAt).toBe("2027-01-02");
  });

  it("the deadline does not move when the count goes from submitted to review", () => {
    expect(build([count({ status: "review" })])[0].dueAt).toBe(build([count()])[0].dueAt);
  });

  it("only a count with a submit time raises it", () => {
    expect(build([count({ submittedAt: undefined })])).toEqual([]);
  });

  it("is not raised when the only unmatched lines are uncounted", () => {
    expect(build([count({ lines: [L(5), L(2, 2, "b")] })])).toEqual([]);
  });

  it("totals a surplus and a shortage without netting, and decimals exactly", () => {
    expect(build([count({ lines: [L(5, 6), L(5, 4, "b")] })])[0].title).toBe("Stock difference at count CNT-000002: 2 pieces");
    expect(build([count({ lines: [L(0.1, 0.3)] })])[0].title).toBe("Stock difference at count CNT-000002: 0.2 pieces");
  });

  it("says counted 0 of 5 is 5 pieces", () => {
    expect(build([count({ lines: [L(5, 0)] })])[0].title).toBe("Stock difference at count CNT-000002: 5 pieces");
  });

  it("links to the count, names the place and the lines, and is a warning", () => {
    const [item] = build([count({ id: "cnt/1 x" })]);
    expect(item).toMatchObject({ recordHref: "/stock/counts/view?id=cnt%2F1%20x", severity: "warning", pill: "Count difference", ref: "CNT-000002" });
    expect(item.detail).toBe("Khan Market store · 2 lines counted");
    expect(item.id).toBe("count-cnt/1 x-difference");
  });

  it("without a place name function says 'the place'", () => {
    const [item] = build([count()], founder, { placeName: undefined });
    expect(item.body).toMatch(/^The count at the place /);
  });

  it("an auditor and a designer get a look-only action", () => {
    for (const u of [anil, kabir]) expect(build([count()], u)[0].actions[0].label, u.role).toBe("Open the count");
  });

  it("with no founder among the users it is still raised without crashing", () => {
    expect(build([count()], farah, {}, [farah, priya])).toHaveLength(1);
  });

  it("a recount child and its parent: only the open one is raised", () => {
    const parent = count({ id: "p", status: "recount-requested", recountId: "k" });
    const child = count({ id: "k", number: "CNT-000004", parentId: "p" });
    expect(build([parent, child]).map((i) => i.recordId)).toEqual(["k"]);
  });
});

describe("count-due (AC: due within 2 days and not started, to the counter)", () => {
  it("boundary: today + 2 is in, today + 3 is out", () => {
    expect(build([planned("2026-12-13")], priya)).toHaveLength(1);
    expect(build([planned("2026-12-14")], priya)).toEqual([]);
  });

  it("is a warning once overdue, routine before; due today is routine", () => {
    expect(build([planned("2026-12-10")], priya)[0].severity).toBe("warning");
    expect(build([planned("2026-12-11")], priya)[0].severity).toBe("info");
    expect(build([planned("2026-12-13")], priya)[0].severity).toBe("info");
  });

  it("its deadline is the due date", () => {
    expect(build([planned("2026-12-12")], priya)[0].dueAt).toBe("2026-12-12");
  });

  it("goes to the counter, wherever the count is", () => {
    expect(build([planned("2026-12-12", { counterId: "u-r" })], rajesh)[0].ownerId).toBe("u-r");
  });

  it("an unknown counter falls back to the warehouse user", () => {
    expect(build([planned("2026-12-12", { counterId: "u-gone" })], founder)[0].ownerId).toBe("u-r");
  });

  it("is gone once counting started, submitted, cancelled, approved or sent for recount", () => {
    for (const status of ["counting", "submitted", "review", "cancelled", "approved", "recount-requested"] as const) {
      expect(build([planned("2026-12-10", { status, lines: [] })], priya).filter((i) => i.kind === "count-due"), status).toEqual([]);
    }
  });

  it("names the place in the title and the number and due date in the detail", () => {
    const [item] = build([planned("2026-12-12")], priya);
    expect(item.title).toBe("Count Khan Market store");
    expect(item.detail).toMatch(/^CNT-000002 · due /);
    expect(item.recordHref).toBe("/stock/counts/view?id=c1");
  });

  it("a planned recount due today shows up for its counter", () => {
    expect(build([planned("2026-12-11", { parentId: "p", lines: [L(5)] })], priya)).toHaveLength(1);
  });
});

describe("mix", () => {
  it("no counts, or counts undefined, gives no count items", () => {
    expect(build([])).toEqual([]);
    expect(build(undefined as unknown as Count[])).toEqual([]);
  });

  it("a difference and a count due sort by deadline", () => {
    const items = build([count({ submittedAt: "2026-12-11T10:00:00.000Z" }), planned("2026-12-12", { id: "c2", number: "CNT-000005" })]);
    expect(items.map((i) => i.kind)).toEqual(["count-due", "count-difference"]);
  });
});
