// S2.2.3 edges: adjustments and counts (with recount), domain rules (plan S2.2.3, benchmark P1-1 and §2.3, ADR-032 + addenda).
import { describe, expect, it } from "vitest";
import {
  AdjustmentLineSchema, adjustmentMovements, adjustmentProblems, nextAdjustmentNumber, ownerAt, type AdjustmentLine,
} from "./adjustment";
import {
  COUNT_STATUSES, approvalMovements, canCountAt, canMoveCount, countLineKey, differencePieces, groupByBin, isComplete, isMatched,
  movementsSince, nextCountNumber, planProblems, recountDraft, snapshot, unmatchedLines, variance, type CountLine, type CountStatus,
} from "./count";
import { MovementSchema, STOCK_STATES, balances, validateMovementBatch, type Movement, type NewMovement } from "./ledger";

const AT = "2026-12-10T09:00:00.000Z";
const AFTER = "2026-12-10T09:00:00.001Z";
const BEFORE = "2026-12-10T08:59:59.999Z";
let seq = 0;
const mv = (over: Partial<Movement> = {}): Movement => ({
  id: `mv-${++seq}`, at: BEFORE, skuId: "sku-a", locationId: "loc-x", state: "ready", ownerId: "co-in", qty: 5, kind: "opening", by: "Seed", createdAt: AT, updatedAt: AT, ...over,
});
const adj = (over: Partial<AdjustmentLine> = {}): AdjustmentLine => ({ skuId: "sku-a", locationId: "loc-x", state: "ready", ownerId: "co-in", qty: -1, ...over });
const line = (over: Partial<CountLine> = {}): CountLine => ({ skuId: "sku-a", state: "ready", ownerId: "co-in", expected: 5, ...over });
const post = (lines: AdjustmentLine[], reason: "damaged" | "found" | "data-correction" = "damaged", note = "") =>
  adjustmentMovements({ id: "adj-1", reason, note, lines, by: "Sujith", at: AT });
const whole = { zones: [] as string[], bins: [] as string[], lines: [] as CountLine[] };

describe("adjustment problems (AC: reasons, note for data correction, qty ±)", () => {
  it("refuses qty 0, NaN and Infinity on any line, but not a decimal", () => {
    for (const qty of [0, -0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(adjustmentProblems({ reason: "damaged", note: "", lines: [adj({ qty })] }), String(qty)).toEqual(["Every line needs a quantity other than zero."]);
    }
    expect(adjustmentProblems({ reason: "damaged", note: "", lines: [adj({ qty: 0.5 })] })).toEqual([]);
    expect(adjustmentProblems({ reason: "damaged", note: "", lines: [adj({ qty: -0.001 })] })).toEqual([]);
  });

  it("one bad line in a batch is enough to refuse it", () => {
    expect(adjustmentProblems({ reason: "found", note: "", lines: [adj({ qty: 3 }), adj({ qty: 0 })] })).toHaveLength(1);
  });

  it("treats a whitespace-only note (spaces, tab, newline) as no note for a data correction only", () => {
    for (const note of [" ", "\t", "\n", " \t\r\n "]) {
      expect(adjustmentProblems({ reason: "data-correction", note, lines: [adj()] }), JSON.stringify(note)).toEqual([
        "A data correction needs a note saying what was wrong.",
      ]);
    }
    for (const reason of ["damaged", "found", "theft-loss", "sample"] as const) expect(adjustmentProblems({ reason, note: "  ", lines: [adj()] })).toEqual([]);
  });

  it("lists every problem at once: no lines and no note", () => {
    expect(adjustmentProblems({ reason: "data-correction", note: "", lines: [] })).toHaveLength(2);
  });

  it("the line schema refuses qty 0 and non-finite quantities too", () => {
    expect(AdjustmentLineSchema.safeParse(adj({ qty: 0 })).success).toBe(false);
    expect(AdjustmentLineSchema.safeParse(adj({ qty: Number.POSITIVE_INFINITY })).success).toBe(false);
    expect(AdjustmentLineSchema.safeParse(adj({ qty: -2 })).success).toBe(true);
  });

  it("numbers skip other prefixes and gaps", () => {
    expect(nextAdjustmentNumber(["CNT-000009"])).toBe("ADJ-000001");
    expect(nextAdjustmentNumber(["ADJ-000002", "ADJ-000010", "ADJ-000003"])).toBe("ADJ-000011");
  });
});

describe("adjustment movements", () => {
  it("a whitespace note leaves the reason label alone; a real note is trimmed", () => {
    expect(post([adj()], "damaged", "   ")[0].reason).toBe("Damaged");
    expect(post([adj()], "found", "  behind rack  ")[0].reason).toBe("Found: behind rack");
  });

  it("keeps the line order, the sign and decimals, and has no binId key for loose stock", () => {
    const out = post([adj({ qty: 2.5 }), adj({ qty: -1, binId: "A-01-01" })]);
    expect(out.map((m) => m.qty)).toEqual([2.5, -1]);
    expect("binId" in out[0]).toBe(false);
    expect(out[1].binId).toBe("A-01-01");
    expect(out.every((m) => m.kind === "adjustment" && m.refType === "adjustment" && m.refId === "adj-1" && m.at === AT)).toBe(true);
  });

  it("no lines makes no movements", () => {
    expect(post([])).toEqual([]);
  });

  it("each movement passes the ledger schema, a 4-decimal quantity does not", () => {
    const ok = post([adj({ qty: -1.125 })])[0];
    expect(MovementSchema.safeParse({ ...ok, id: "x", createdAt: AT, updatedAt: AT }).success).toBe(true);
    const bad = post([adj({ qty: 1.0001 })])[0];
    expect(MovementSchema.safeParse({ ...bad, id: "x", createdAt: AT, updatedAt: AT }).success).toBe(false);
  });
});

describe("adjustment negative guard (AC: one batch through the ledger guard)", () => {
  const ledger = [mv({ qty: 5 })];

  it("taking exactly what is there is fine, one more is refused", () => {
    expect(validateMovementBatch(ledger, post([adj({ qty: -5 })]))).toEqual([]);
    expect(validateMovementBatch(ledger, post([adj({ qty: -5.001 })]))).toHaveLength(1);
  });

  it("two lines on the same balance are judged together", () => {
    expect(validateMovementBatch(ledger, post([adj({ qty: -3 }), adj({ qty: -3 })]))).toHaveLength(1);
    expect(validateMovementBatch(ledger, post([adj({ qty: 4 }), adj({ qty: -9 })]))).toEqual([]);
  });

  it("a mixed batch where one line fails is refused as a whole", () => {
    const batch = post([adj({ qty: 2, skuId: "sku-b" }), adj({ qty: -6 })]);
    const problems = validateMovementBatch(ledger, batch);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/sku-a/);
  });

  it("taking from an unknown SKU or place (no balance) is refused", () => {
    expect(validateMovementBatch(ledger, post([adj({ skuId: "sku-nope" })]))).toHaveLength(1);
    expect(validateMovementBatch(ledger, post([adj({ locationId: "loc-nope" })]))).toHaveLength(1);
  });

  it("taking ready stock does not touch held stock of the same SKU", () => {
    const l = [mv({ qty: 5, state: "held" })];
    expect(validateMovementBatch(l, post([adj({ qty: -1 })]))).toHaveLength(1);
    expect(validateMovementBatch(l, post([adj({ qty: -1, state: "held" })]))).toEqual([]);
  });
});

describe("ownerAt (AC: owner from the existing balance, else co-in)", () => {
  it("ignores a zero or negative balance and falls back", () => {
    expect(ownerAt([mv({ ownerId: "co-sg", qty: 2 }), mv({ ownerId: "co-sg", qty: -2, kind: "adjustment" })], { skuId: "sku-a", locationId: "loc-x", state: "ready" }, "co-in")).toBe("co-in");
  });

  it("looks only at the same bin and state", () => {
    const l = [mv({ ownerId: "co-sg", binId: "A-01" }), mv({ ownerId: "co-sg", state: "held" })];
    expect(ownerAt(l, { skuId: "sku-a", locationId: "loc-x", state: "ready" }, "co-in")).toBe("co-in");
    expect(ownerAt(l, { skuId: "sku-a", locationId: "loc-x", binId: "A-02", state: "ready" }, "co-in")).toBe("co-in");
    expect(ownerAt(l, { skuId: "sku-a", locationId: "loc-x", binId: "A-01", state: "ready" }, "co-in")).toBe("co-sg");
  });

  it("an empty ledger gives the fallback", () => {
    expect(ownerAt([], { skuId: "sku-a", locationId: "loc-x", state: "ready" }, "co-in")).toBe("co-in");
  });
});

describe("variance and chips (AC: counted − expected, Matched/Unmatched)", () => {
  it("counted 0 is a count (a full shortfall), blank is not", () => {
    expect(variance(line({ counted: 0 }))).toBe(-5);
    expect(isMatched(line({ counted: 0 }))).toBe(false);
    expect(variance(line({ counted: undefined }))).toBeUndefined();
    expect(isMatched(line({ counted: undefined }))).toBe(false);
    expect(unmatchedLines([line({ counted: undefined })])).toEqual([]);
    expect(isMatched(line({ expected: 0, counted: 0 }))).toBe(true);
  });

  it("is exact on decimals: no floating-point residue", () => {
    expect(variance(line({ expected: 0.1, counted: 0.3 }))).toBe(0.2);
    expect(variance(line({ expected: 2.3, counted: 2.1 }))).toBe(-0.2);
    expect(isMatched(line({ expected: 0.3, counted: 0.1 + 0.2 }))).toBe(true);
    expect(differencePieces([line({ expected: 0.1, counted: 0.3 }), line({ expected: 0.2, counted: 0.1 })])).toBe(0.3);
  });

  it("differencePieces of no lines, or only uncounted lines, is 0", () => {
    expect(differencePieces([])).toBe(0);
    expect(differencePieces([line(), line({ skuId: "b" })])).toBe(0);
  });

  it("a surplus and a shortage do not cancel out", () => {
    expect(differencePieces([line({ counted: 7 }), line({ skuId: "b", counted: 3 })])).toBe(4);
  });

  it("isComplete: counted 0 counts, a blank line does not", () => {
    expect(isComplete({ lines: [line({ counted: 0 })] })).toBe(true);
    expect(isComplete({ lines: [line({ counted: 0 }), line({ skuId: "b" })] })).toBe(false);
  });
});

describe("freeze snapshot (AC: expected = ready qty per SKU × bin × state at frozenAt)", () => {
  it("leaves out every state other than ready", () => {
    const ledger = STOCK_STATES.map((state, i) => mv({ skuId: `sku-${state}`, state, qty: i + 1 }));
    const s = snapshot({ locationId: "loc-x", ...whole }, ledger, AT);
    expect(s.lines.map((l) => [l.skuId, l.state])).toEqual([["sku-ready", "ready"]]);
  });

  it("a reservation (ready → reserved) lowers the expected ready quantity", () => {
    const ledger = [mv({ qty: 5 }), mv({ qty: -2, kind: "sale-reservation" as Movement["kind"] }), mv({ qty: 2, state: "reserved", kind: "sale-reservation" as Movement["kind"] })];
    expect(snapshot({ locationId: "loc-x", ...whole }, ledger, AT).lines).toEqual([line({ expected: 3 })]);
  });

  it("a place with no ready stock gives no lines", () => {
    expect(snapshot({ locationId: "loc-x", ...whole }, [mv({ state: "held" }), mv({ locationId: "loc-y" })], AT).lines).toEqual([]);
    expect(snapshot({ locationId: "loc-x", ...whole }, [], AT).lines).toEqual([]);
  });

  it("drops balances that net to zero or below", () => {
    const ledger = [mv({ qty: 2 }), mv({ qty: -2, kind: "adjustment" }), mv({ skuId: "sku-b", qty: -1, kind: "adjustment" })];
    expect(snapshot({ locationId: "loc-x", ...whole }, ledger, AT).lines).toEqual([]);
  });

  it("a movement exactly at the freeze moment is in the expected, one a millisecond later is not", () => {
    const ledger = [mv({ qty: 5 }), mv({ qty: 1, at: AT, kind: "receipt" }), mv({ qty: 10, at: AFTER, kind: "receipt" })];
    expect(snapshot({ locationId: "loc-x", ...whole }, ledger, AT).lines[0].expected).toBe(6);
  });

  it("splits a SKU by bin and by owner", () => {
    const ledger = [mv({ binId: "A-01" }), mv({ binId: "A-02", qty: 1 }), mv({ binId: "A-01", ownerId: "co-sg", qty: 2 })];
    const s = snapshot({ locationId: "loc-x", ...whole }, ledger, AT);
    expect(s.lines.map((l) => [l.binId, l.ownerId, l.expected])).toEqual(
      expect.arrayContaining([["A-01", "co-in", 5], ["A-02", "co-in", 1], ["A-01", "co-sg", 2]]),
    );
    expect(s.lines).toHaveLength(3);
  });

  it("an empty section scope (a zone with no stocked bins) gives no lines", () => {
    const bins = [{ code: "A-01", zone: "A" }, { code: "R-01", zone: "R" }];
    expect(snapshot({ locationId: "loc-x", ...whole, zones: ["R"] }, [mv({ binId: "A-01" })], AT, bins).lines).toEqual([]);
  });

  it("a section scope leaves out loose (no-bin) stock and bins of unknown zone", () => {
    const bins = [{ code: "A-01", zone: "A" }];
    const ledger = [mv(), mv({ binId: "A-01", skuId: "sku-b" }), mv({ binId: "Z-99", skuId: "sku-c" })];
    expect(snapshot({ locationId: "loc-x", ...whole, zones: ["A"] }, ledger, AT, bins).lines.map((l) => l.skuId)).toEqual(["sku-b"]);
  });

  it("a scope of zones plus bins takes the union", () => {
    const bins = [{ code: "A-01", zone: "A" }, { code: "B-01", zone: "B" }, { code: "B-02", zone: "B" }];
    const ledger = [mv({ binId: "A-01" }), mv({ binId: "B-01", skuId: "sku-b" }), mv({ binId: "B-02", skuId: "sku-c" })];
    expect(snapshot({ locationId: "loc-x", ...whole, zones: ["A"], bins: ["B-02"] }, ledger, AT, bins).lines.map((l) => l.skuId)).toEqual(["sku-a", "sku-c"]);
  });

  it("a recount re-reads its lines: a line whose stock is gone or negative expects 0, counted is dropped", () => {
    const ledger = [mv({ qty: 1 }), mv({ qty: -3, kind: "count-correction" })];
    const s = snapshot({ locationId: "loc-x", ...whole, lines: [line({ counted: 4 }), line({ skuId: "sku-gone", counted: 1 })] }, ledger, AT);
    expect(s.lines).toEqual([line({ expected: 0 }), line({ skuId: "sku-gone", expected: 0 })]);
  });

  it("a recount does not pick up new SKUs that arrived since the parent", () => {
    const ledger = [mv(), mv({ skuId: "sku-new" })];
    expect(snapshot({ locationId: "loc-x", ...whole, lines: [line()] }, ledger, AT).lines.map((l) => l.skuId)).toEqual(["sku-a"]);
  });

  it("groupByBin of no lines is empty", () => {
    expect(groupByBin([])).toEqual([]);
  });
});

describe("movements since the freeze (AC: pure ledger query, same SKU and place, at > frozenAt)", () => {
  const ledger = [
    mv({ id: "at", at: AT, qty: 1, kind: "receipt" }),
    mv({ id: "after", at: AFTER, qty: -1, kind: "transfer-out" }),
    mv({ id: "held", at: AFTER, qty: 2, state: "held", kind: "receipt" }),
    mv({ id: "bin", at: AFTER, qty: 2, binId: "A-01", kind: "receipt" }),
    mv({ id: "else", at: AFTER, locationId: "loc-y" }),
  ];
  it("excludes a movement exactly at frozenAt and includes one 1 ms later", () => {
    const ids = movementsSince(ledger, { locationId: "loc-x", frozenAt: AT }, line()).map((m) => m.id);
    expect(ids).not.toContain("at");
    expect(ids).toContain("after");
    expect(ids).not.toContain("else");
  });
  it("is by SKU and place, whatever the state or bin", () => {
    expect(movementsSince(ledger, { locationId: "loc-x", frozenAt: AT }, line()).map((m) => m.id).sort()).toEqual(["after", "bin", "held"]);
  });
  it("orders same-time movements by id, so the panel is stable", () => {
    const out = movementsSince([mv({ id: "b", at: AFTER }), mv({ id: "a", at: AFTER })], { locationId: "loc-x", frozenAt: AT }, line());
    expect(out.map((m) => m.id)).toEqual(["a", "b"]);
  });
  it("an empty frozenAt string counts as not started", () => {
    expect(movementsSince(ledger, { locationId: "loc-x", frozenAt: "" }, line())).toEqual([]);
  });
});

describe("approval postings (AC: one count-correction per differing line, against the frozen expected)", () => {
  const count = (lines: CountLine[]) => ({ id: "cnt-1", locationId: "loc-x", lines });

  it("all matched posts nothing", () => {
    expect(approvalMovements(count([line({ counted: 5 }), line({ skuId: "b", expected: 0, counted: 0 })]), "S", AT)).toEqual([]);
  });

  it("no lines posts nothing", () => {
    expect(approvalMovements(count([]), "S", AT)).toEqual([]);
  });

  it("an uncounted line is never posted", () => {
    expect(approvalMovements(count([line()]), "S", AT)).toEqual([]);
  });

  it("counted 0 posts the whole expected away; a decimal variance posts exact to 3 decimals", () => {
    const out = approvalMovements(count([line({ counted: 0 }), line({ skuId: "b", expected: 0.1, counted: 0.3 })]), "S", AT);
    expect(out.map((m) => m.qty)).toEqual([-5, 0.2]);
    for (const m of out) expect(MovementSchema.safeParse({ ...m, id: "x", createdAt: AT, updatedAt: AT }).success).toBe(true);
  });

  it("carries the place, bin, state and owner of the line; no binId key for loose stock", () => {
    const [loose, binned] = approvalMovements(count([line({ counted: 4 }), line({ skuId: "b", binId: "A-01", ownerId: "co-sg", counted: 9 })]), "Sujith", AT);
    expect("binId" in loose).toBe(false);
    expect(binned).toMatchObject({ locationId: "loc-x", binId: "A-01", ownerId: "co-sg", state: "ready", qty: 4, by: "Sujith", at: AT });
  });

  it("a later sale is kept: book = frozen + later + correction = counted + later", () => {
    const frozen = [mv({ qty: 10 })];
    const later = mv({ at: AFTER, qty: -3, kind: "transfer-out" });
    const corr = approvalMovements(count([line({ expected: 10, counted: 8 })]), "S", "2026-12-10T12:00:00.000Z");
    const book = balances([...frozen, later, ...corr.map((m, i) => ({ ...m, id: `c${i}`, createdAt: AT, updatedAt: AT }))], { skuId: "sku-a", locationId: "loc-x", state: "ready" });
    expect(book[0].qty).toBe(5);
  });

  it("a correction may drive a balance below zero without the guard stopping it (exempt)", () => {
    const batch: NewMovement[] = approvalMovements(count([line({ expected: 5, counted: 0 })]), "S", AT);
    expect(validateMovementBatch([mv({ qty: 2 })], batch)).toEqual([]);
  });
});

describe("recount draft (AC: child with only the rejected lines, counted cleared)", () => {
  const parent = {
    id: "cnt-1", type: "section" as const, locationId: "loc-x", zones: ["A"], bins: ["B-01"], counterId: "usr-rajesh",
    lines: [line({ counted: 3 }), line({ skuId: "b", counted: 7 }), line({ skuId: "c", counted: 5, binId: "A-01" })],
  };
  const fields = { dueDate: "2026-12-12", number: "CNT-000010", createdBy: "usr-sujith" };

  it("all lines rejected: every line comes over, none keeps its counted value", () => {
    const d = recountDraft(parent, parent.lines.map(countLineKey), fields);
    expect(d.lines).toHaveLength(3);
    expect(d.lines.every((l) => !("counted" in l))).toBe(true);
    expect(d).toMatchObject({ zones: ["A"], bins: ["B-01"], status: "planned", parentId: "cnt-1", number: "CNT-000010", dueDate: "2026-12-12" });
    expect(d.frozenAt).toBeUndefined();
    expect(d.submittedAt).toBeUndefined();
  });

  it("does not change the parent's lines", () => {
    recountDraft(parent, [countLineKey(parent.lines[0])], fields);
    expect(parent.lines[0].counted).toBe(3);
  });

  it("a recount of a recount points at its own parent, not the grandparent", () => {
    const child = { ...recountDraft(parent, parent.lines.map(countLineKey), fields), id: "cnt-2" };
    const grand = recountDraft({ ...child, lines: child.lines.map((l) => ({ ...l, counted: 1 })) }, [countLineKey(child.lines[1])], { ...fields, number: "CNT-000011" });
    expect(grand.parentId).toBe("cnt-2");
    expect(grand.lines.map((l) => l.skuId)).toEqual(["b"]);
  });

  it("a key that matches no line gives no lines", () => {
    expect(recountDraft(parent, ["nope"], fields).lines).toEqual([]);
  });

  it("the line key tells bins and owners apart", () => {
    expect(countLineKey(line({ binId: "A-01" }))).not.toBe(countLineKey(line()));
    expect(countLineKey(line({ ownerId: "co-sg" }))).not.toBe(countLineKey(line()));
  });
});

describe("statuses (AC: Planned → Counting → Submitted → Review → Recount-requested → Approved, or Cancelled)", () => {
  const allowed: Record<CountStatus, CountStatus[]> = {
    planned: ["counting", "cancelled"],
    counting: ["submitted", "cancelled"],
    submitted: ["review", "approved", "recount-requested", "cancelled"],
    review: ["approved", "recount-requested", "cancelled"],
    "recount-requested": [],
    approved: [],
    cancelled: [],
  };
  it("allows exactly the spec's moves, and nothing else", () => {
    for (const from of COUNT_STATUSES) for (const to of COUNT_STATUSES) expect(canMoveCount(from, to), `${from} → ${to}`).toBe(allowed[from].includes(to));
  });
  it("no status moves to itself (approving twice is refused)", () => {
    for (const s of COUNT_STATUSES) expect(canMoveCount(s, s), s).toBe(false);
  });
});

describe("who may count (AC: stock.count; store role only at its own locationId)", () => {
  it("founder and warehouse count anywhere; finance, sourcing, designer, qc and auditor never", () => {
    for (const role of ["founder", "warehouse"] as const) expect(canCountAt({ role }, "loc-store-khan"), role).toBe(true);
    for (const role of ["finance", "sourcing", "designer", "qc", "auditor"] as const) expect(canCountAt({ role }, "loc-bhiwandi"), role).toBe(false);
  });
  it("a store manager without a store, or at another store, may not count", () => {
    expect(canCountAt({ role: "store" }, "loc-store-bandra")).toBe(false);
    expect(canCountAt({ role: "store", locationId: "loc-store-bandra" }, "loc-store-khan")).toBe(false);
    expect(canCountAt({ role: "store", locationId: "loc-store-bandra" }, "loc-bhiwandi")).toBe(false);
  });
  it("an inactive user may not count, even at their own store", () => {
    expect(canCountAt({ role: "store", locationId: "loc-store-bandra", status: "inactive" }, "loc-store-bandra")).toBe(false);
    expect(canCountAt({ role: "founder", status: "inactive" }, "loc-bhiwandi")).toBe(false);
  });
});

describe("plan problems", () => {
  const ok = { locationId: "l", counterId: "u", dueDate: "2026-12-12", type: "section" as const, zones: [] as string[], bins: [] as string[] };
  it("a blank plan lists place, counter and due date", () => {
    expect(planProblems({ ...ok, locationId: "", counterId: "", dueDate: "" })).toHaveLength(3);
  });
  it("refuses a malformed date and a full count with bins", () => {
    expect(planProblems({ ...ok, dueDate: "2026-1-1" })).toEqual(["Choose a due date."]);
    expect(planProblems({ ...ok, dueDate: "12/12/2026" })).toEqual(["Choose a due date."]);
    expect(planProblems({ ...ok, type: "full", bins: ["A-01"] })).toEqual(["A full count covers the whole place."]);
  });
  it("a section count with zones, or a full count of the whole place, is fine", () => {
    expect(planProblems({ ...ok, zones: ["A"] })).toEqual([]);
    expect(planProblems({ ...ok, type: "full" })).toEqual([]);
  });
  it("numbers ignore ADJ numbers", () => {
    expect(nextCountNumber([])).toBe("CNT-000001");
    expect(nextCountNumber(["ADJ-000050"])).toBe("CNT-000001");
  });
});
