import { describe, expect, it } from "vitest";
import {
  approvalMovements, canCountAt, canMoveCount, countLineKey, differencePieces, groupByBin, isComplete, isMatched, movementsSince,
  nextCountNumber, planProblems, recountDraft, snapshot, unmatchedLines, variance, type Count, type CountLine,
} from "./count";
import { validateMovementBatch, type Movement } from "./ledger";

const AT = "2026-12-10T09:00:00.000Z";
const mv = (over: Partial<Movement> = {}): Movement => ({
  id: "mv-1", at: AT, skuId: "sku-a", locationId: "loc-x", state: "ready", ownerId: "co-in", qty: 5, kind: "opening", by: "Seed", createdAt: AT, updatedAt: AT, ...over,
});
const line = (over: Partial<CountLine> = {}): CountLine => ({ skuId: "sku-a", state: "ready", ownerId: "co-in", expected: 5, ...over });

describe("count math", () => {
  it("variance is counted minus expected, undefined until counted", () => {
    expect(variance(line({ counted: 3 }))).toBe(-2);
    expect(variance(line({ counted: 7 }))).toBe(2);
    expect(variance(line())).toBeUndefined();
    expect(isMatched(line({ counted: 5 }))).toBe(true);
    expect(isMatched(line())).toBe(false);
  });

  it("totals the pieces that differ without sign and lists only unmatched counted lines", () => {
    const lines = [line({ counted: 3 }), line({ skuId: "b", counted: 8, expected: 5 }), line({ skuId: "c", counted: 5 }), line({ skuId: "d" })];
    expect(differencePieces(lines)).toBe(5);
    expect(unmatchedLines(lines).map((l) => l.skuId)).toEqual(["sku-a", "b"]);
    expect(isComplete({ lines })).toBe(false);
    expect(isComplete({ lines: lines.slice(0, 3) })).toBe(true);
    expect(isComplete({ lines: [] })).toBe(false);
  });
});

describe("freeze snapshot", () => {
  const ledger = [
    mv({ id: "1", qty: 5 }),
    mv({ id: "2", skuId: "sku-b", qty: 2, binId: "A-01" }),
    mv({ id: "3", skuId: "sku-c", qty: 4, state: "held" }),
    mv({ id: "4", skuId: "sku-d", qty: 9, locationId: "loc-other" }),
    mv({ id: "5", qty: 3, at: "2026-12-11T09:00:00.000Z" }),
  ];
  const plan = { locationId: "loc-x", zones: [] as string[], bins: [] as string[], lines: [] as CountLine[] };

  it("reads ready stock at the place from the ledger at that moment", () => {
    const s = snapshot(plan, ledger, AT);
    expect(s.frozenAt).toBe(AT);
    expect(s.lines.map((l) => [l.skuId, l.binId, l.expected])).toEqual([["sku-a", undefined, 5], ["sku-b", "A-01", 2]]);
  });

  it("limits a section to its zones and bins", () => {
    const bins = [{ code: "A-01", zone: "A" }, { code: "B-01", zone: "B" }];
    expect(snapshot({ ...plan, zones: ["A"] }, ledger, AT, bins).lines.map((l) => l.skuId)).toEqual(["sku-b"]);
    expect(snapshot({ ...plan, bins: ["B-01"] }, ledger, AT, bins).lines).toEqual([]);
  });

  it("re-reads only the given lines for a recount", () => {
    const s = snapshot({ ...plan, lines: [line({ counted: 1, expected: 99 })] }, ledger, "2026-12-12T00:00:00.000Z");
    expect(s.lines).toEqual([{ skuId: "sku-a", state: "ready", ownerId: "co-in", expected: 8 }]);
  });

  it("groups by bin with loose stock under No bin", () => {
    expect(groupByBin(snapshot(plan, ledger, AT).lines).map((g) => g.bin)).toEqual(["No bin", "A-01"]);
  });
});

describe("movements since the freeze", () => {
  const ledger = [
    mv({ id: "1", at: "2026-12-10T08:00:00.000Z" }),
    mv({ id: "2", at: AT }),
    mv({ id: "3", at: "2026-12-10T10:00:00.000Z", qty: -1, kind: "transfer-out" }),
    mv({ id: "4", at: "2026-12-10T09:30:00.000Z", locationId: "loc-y" }),
    mv({ id: "5", at: "2026-12-10T09:45:00.000Z", skuId: "sku-b" }),
    mv({ id: "6", at: "2026-12-10T09:15:00.000Z", qty: 2, kind: "receipt" }),
  ];
  it("lists later movements for that SKU and place, oldest first, excluding the freeze moment", () => {
    const out = movementsSince(ledger, { locationId: "loc-x", frozenAt: AT }, { skuId: "sku-a" });
    expect(out.map((m) => m.id)).toEqual(["6", "3"]);
  });
  it("is empty before the count has started", () => {
    expect(movementsSince(ledger, { locationId: "loc-x" }, { skuId: "sku-a" })).toEqual([]);
  });
});

describe("approval and recount", () => {
  const count = { id: "cnt-1", locationId: "loc-x", lines: [line({ counted: 3 }), line({ skuId: "b", counted: 5 }), line({ skuId: "c", counted: 6, binId: "A-01", expected: 4 })] };

  it("posts one count-correction per differing line for the variance", () => {
    const out = approvalMovements(count, "Sujith", AT);
    expect(out.map((m) => [m.skuId, m.qty, m.kind, m.refType, m.refId, m.reason])).toEqual([
      ["sku-a", -2, "count-correction", "count", "cnt-1", "Stock taking results"],
      ["c", 2, "count-correction", "count", "cnt-1", "Stock taking results"],
    ]);
    expect(out[1].binId).toBe("A-01");
  });

  it("is exempt from the negative guard", () => {
    expect(validateMovementBatch([mv({ qty: 1 })], approvalMovements({ id: "c", locationId: "loc-x", lines: [line({ counted: 0 })] }, "x", AT))).toEqual([]);
  });

  it("creates a recount for only the sent-back lines, uncounted and planned", () => {
    const parent = { ...count, type: "section" as const, zones: [], bins: [], counterId: "usr-priya" };
    const d = recountDraft(parent, [countLineKey(count.lines[0])], { dueDate: "2026-12-12", number: "CNT-000009", createdBy: "usr-sujith" });
    expect(d.lines).toEqual([{ skuId: "sku-a", state: "ready", ownerId: "co-in", expected: 5 }]);
    expect(d).toMatchObject({ parentId: "cnt-1", status: "planned", counterId: "usr-priya", locationId: "loc-x", type: "section" });
  });
});

describe("rules", () => {
  it("numbers CNT-000001", () => {
    expect(nextCountNumber(["CNT-000004", "ADJ-000009"])).toBe("CNT-000005");
  });
  it("moves along the statuses and stops at the end", () => {
    expect(canMoveCount("planned", "counting")).toBe(true);
    expect(canMoveCount("planned", "approved")).toBe(false);
    expect(canMoveCount("submitted", "recount-requested")).toBe(true);
    expect(canMoveCount("approved", "cancelled")).toBe(false);
    expect(canMoveCount("review", "cancelled")).toBe(true);
  });
  it("lets a store manager count only at their own store", () => {
    const priya = { role: "store" as const, locationId: "loc-store-bandra" };
    expect(canCountAt(priya, "loc-store-bandra")).toBe(true);
    expect(canCountAt(priya, "loc-store-khan")).toBe(false);
    expect(canCountAt({ role: "warehouse" }, "loc-bhiwandi")).toBe(true);
    expect(canCountAt({ role: "sourcing" }, "loc-bhiwandi")).toBe(false);
    expect(canCountAt({ role: "auditor" }, "loc-bhiwandi")).toBe(false);
  });
  it("checks a plan", () => {
    const ok = { locationId: "l", counterId: "u", dueDate: "2026-12-12", type: "section" as const, zones: [], bins: [] };
    expect(planProblems(ok)).toEqual([]);
    expect(planProblems({ ...ok, dueDate: "" })).toHaveLength(1);
    expect(planProblems({ ...ok, type: "full", zones: ["A"] })).toHaveLength(1);
  });
});
