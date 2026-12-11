// S2.2.3 edges: posting adjustments and running counts through the local repositories and the ledger (plan S2.2.3, P1-1, ADR-032).
import { ValidationError } from "@enzi/domain";
import { countLineKey } from "@enzi/domain/stock/count";
import { balances, onHand } from "@enzi/domain/stock/ledger";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { adjustmentRepo, postAdjustment, type AdjustmentDraft } from "./adjustments/data";
import { approveCount, cancelCount, countRepo, planCount, requestRecount, saveCounted, startCount, startReview, submitCount } from "./counts/data";
import { ledgerRepo } from "./ledger/data";
import locations from "@/src/data/seed/locations.json";

const ALL = { pageSize: 100000 };
const ledger = async () => (await ledgerRepo.list(ALL)).items;
const adjustments = async () => (await adjustmentRepo.list(ALL)).items;
const SKU = "sku-pace-tee-bone-m"; // 16 ready at Bandra in the seed, minus nothing (adjustments seed is records only)
const BANDRA = "loc-store-bandra";
const BHIWANDI = "loc-bhiwandi";
const SUJITH = { id: "usr-sujith", name: "Sujith" };
const ready = async (skuId = SKU, locationId = BANDRA) => onHand(await ledger(), { skuId, locationId, state: "ready" });
const later = (iso: string, ms = 1000) => new Date(Date.parse(iso) + ms).toISOString();

beforeEach(() => resetAll());

const draft = (lines: Partial<AdjustmentDraft["lines"][number]>[], over: Partial<AdjustmentDraft> = {}): AdjustmentDraft => ({
  reason: "damaged",
  note: "",
  by: "Sujith",
  lines: lines.map((l) => ({ skuId: SKU, locationId: BANDRA, state: "ready" as const, ownerId: "co-in", qty: -1, ...l })),
  ...over,
});

/** Posting must fail and leave both the adjustments and the ledger exactly as they were. */
const refusedCleanly = async (d: AdjustmentDraft) => {
  const before = { adj: (await adjustments()).length, mv: (await ledger()).length };
  await expect(postAdjustment(d)).rejects.toBeInstanceOf(ValidationError);
  expect((await adjustments()).length, "no adjustment record").toBe(before.adj);
  expect((await ledger()).length, "no movement").toBe(before.mv);
};

describe("adjustment posting edges (AC: one adjustment batch through the guard; a refused batch creates no record)", () => {
  it("the seed adjustments are records only: the ledger has no adjustment movements", async () => {
    expect((await adjustments()).map((a) => a.number)).toEqual(["ADJ-000001", "ADJ-000002"]);
    expect((await ledger()).filter((m) => m.kind === "adjustment")).toEqual([]);
  });

  it("qty 0 is refused with no record", async () => {
    await refusedCleanly(draft([{ qty: 0 }]));
  });

  it("no lines is refused with no record", async () => {
    await refusedCleanly(draft([]));
  });

  it("taking the balance below 0 is refused with no record; exactly to 0 is fine", async () => {
    const have = await ready();
    await refusedCleanly(draft([{ qty: -(have + 1) }]));
    await postAdjustment(draft([{ qty: -have }]));
    expect(await ready()).toBe(0);
  });

  it("a mixed batch where one line fails is refused with no record and no movement for the good line", async () => {
    await refusedCleanly(draft([{ qty: 5, skuId: "sku-pace-tee-ember-s" }, { qty: -999 }]));
  });

  it("two lines on the same balance that together go below 0 are refused", async () => {
    const have = await ready();
    await refusedCleanly(draft([{ qty: -have }, { qty: -1 }]));
  });

  it("taking from an unknown SKU or an unknown place is refused (no balance there)", async () => {
    await refusedCleanly(draft([{ skuId: "sku-does-not-exist" }]));
    await refusedCleanly(draft([{ locationId: "loc-does-not-exist" }]));
  });

  it("a data correction with a whitespace-only note is refused with no record", async () => {
    await refusedCleanly(draft([{ qty: 1 }], { reason: "data-correction", note: " \t\n " }));
  });

  it("a decimal quantity (≤ 3 places) posts and moves the balance exactly", async () => {
    const before = await ready();
    const a = await postAdjustment(draft([{ qty: 0.5 }]));
    expect(a.lines[0].qty).toBe(0.5);
    expect(await ready()).toBe(before + 0.5);
  });

  it("a quantity with 4 decimals is refused with NO adjustment record left behind", async () => {
    // postAdjustment saves the record before ledgerRepo.append runs MovementSchema (≤ 3 decimals, ADJ-032 addendum 2).
    await refusedCleanly(draft([{ qty: 1.0001 }]));
  });

  it("two adjustments posted at the same time cannot both take the last pieces, and leave no orphan record", async () => {
    const have = await ready();
    const results = await Promise.allSettled([postAdjustment(draft([{ qty: -have }])), postAdjustment(draft([{ qty: -have }]))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await ready()).toBe(0);
    const posted = (await ledger()).filter((m) => m.kind === "adjustment").map((m) => m.refId);
    const records = (await adjustments()).filter((a) => !a.id.startsWith("adj-seed")).map((a) => a.id);
    expect(records).toEqual(posted);
  });

  it("only warehouses and stores can be adjusted: a factory is refused with no record", async () => {
    const factory = locations.find((l) => l.kind === "factory")!.id;
    await refusedCleanly(draft([{ locationId: factory, qty: 1 }]));
  });

  it("an unknown SKU cannot be added to stock", async () => {
    await refusedCleanly(draft([{ skuId: "sku-does-not-exist", qty: 1 }]));
  });

  it("numbers run on with no gaps after a refused batch", async () => {
    await refusedCleanly(draft([{ qty: -999 }]));
    expect((await postAdjustment(draft([{ qty: 1 }]))).number).toBe("ADJ-000003");
    expect((await postAdjustment(draft([{ qty: 1 }]))).number).toBe("ADJ-000004");
  });

  it("saves the note trimmed and the movement reason with it; every movement points at the record", async () => {
    const a = await postAdjustment(draft([{ qty: 1 }, { qty: 2, skuId: "sku-pace-tee-ember-s", locationId: BHIWANDI }], { reason: "found", note: "  behind rack B  " }));
    expect(a.note).toBe("behind rack B");
    const mine = (await ledger()).filter((m) => m.refId === a.id);
    expect(mine).toHaveLength(2);
    expect(mine.every((m) => m.kind === "adjustment" && m.refType === "adjustment" && m.reason === "Found: behind rack B" && m.at === a.at)).toBe(true);
  });
});

const BHIWANDI_BINS = locations.find((l) => l.id === BHIWANDI)!.bins!;
const plan = (over: Partial<Parameters<typeof planCount>[0]> = {}) =>
  planCount({ type: "section", locationId: BANDRA, zones: [], bins: [], dueDate: "2026-12-12", counterId: "usr-priya", createdBy: "usr-sujith", ...over });
const counted = <L extends { expected: number }>(lines: L[], f: (l: L, i: number) => number | undefined = (l) => l.expected) =>
  lines.map((l, i) => ({ ...l, counted: f(l, i) }));
const corrections = async (refId: string) => (await ledger()).filter((m) => m.kind === "count-correction" && m.refId === refId);

describe("count freeze edges", () => {
  it("excludes stock that is not ready at the moment of freezing", async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    await ledgerRepo.append([
      { at, skuId: SKU, locationId: BANDRA, state: "ready", ownerId: "co-in", qty: -2, kind: "state-change", by: "t" },
      { at, skuId: SKU, locationId: BANDRA, state: "held", ownerId: "co-in", qty: 2, kind: "state-change", by: "t" },
    ]);
    const c = await plan();
    const s = await startCount(c.id, []);
    expect(s.lines.every((l) => l.state === "ready")).toBe(true);
    expect(s.lines.find((l) => l.skuId === SKU)!.expected).toBe(await ready());
  });

  it("a place with no ready stock starts with no lines, cannot be submitted, and can be cancelled", async () => {
    const c = await plan({ locationId: "loc-hq", counterId: "usr-rajesh" });
    const s = await startCount(c.id, []);
    expect(s.lines).toEqual([]);
    expect(s.frozenAt).toBeTruthy();
    await expect(submitCount(c.id, [])).rejects.toBeInstanceOf(ValidationError);
    expect((await cancelCount(c.id)).status).toBe("cancelled");
  });

  it("a section count of a zone with no stocked bins gives an empty sheet", async () => {
    const stocked = new Set(balances(await ledger(), { locationId: BHIWANDI, state: "ready" }).map((r) => r.binId));
    const empty = BHIWANDI_BINS.find((b) => !stocked.has(b.code));
    if (!empty) return; // every bin holds stock in this seed
    const c = await plan({ locationId: BHIWANDI, bins: [empty.code], counterId: "usr-rajesh" });
    expect((await startCount(c.id, BHIWANDI_BINS)).lines).toEqual([]);
  });

  it("a zone section at the warehouse counts only bins of that zone", async () => {
    const c = await plan({ locationId: BHIWANDI, zones: ["A"], counterId: "usr-rajesh" });
    const s = await startCount(c.id, BHIWANDI_BINS);
    const zoneOf = (code?: string) => BHIWANDI_BINS.find((b) => b.code === code)?.zone;
    expect(s.lines.every((l) => zoneOf(l.binId) === "A")).toBe(true);
  });

  it("an unknown count id is a ValidationError, not a crash", async () => {
    await expect(startCount("cnt-nope", [])).rejects.toBeInstanceOf(ValidationError);
    await expect(approveCount("cnt-nope", SUJITH)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("count sheet edges (blank vs 0)", () => {
  it("saving is only possible while counting", async () => {
    const c = await plan();
    await expect(saveCounted(c.id, [])).rejects.toBeInstanceOf(ValidationError);
    const s = await startCount(c.id, []);
    await submitCount(c.id, counted(s.lines));
    await expect(saveCounted(c.id, counted(s.lines))).rejects.toBeInstanceOf(ValidationError);
  });

  it("a blank line blocks submit; 0 on every line is a valid count and posts the whole stock away", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    await expect(submitCount(c.id, counted(s.lines, (l, i) => (i === 0 ? undefined : l.expected)))).rejects.toBeInstanceOf(ValidationError);
    expect((await countRepo.get(c.id))!.status).toBe("counting");
    await submitCount(c.id, counted(s.lines, () => 0));
    await approveCount(c.id, SUJITH);
    expect(await ready()).toBe(0);
    expect((await corrections(c.id)).length).toBe(s.lines.length);
  });

  it("a negative counted quantity is refused", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    await expect(saveCounted(c.id, counted(s.lines, () => -1))).rejects.toBeInstanceOf(ValidationError);
  });

  it("progress saved keeps blanks blank", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const saved = await saveCounted(c.id, counted(s.lines, (l, i) => (i === 0 ? 0 : undefined)));
    expect(saved.lines[0].counted).toBe(0);
    expect(saved.lines.slice(1).every((l) => l.counted === undefined)).toBe(true);
  });

  it("a decimal count posts the exact decimal correction", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    await submitCount(c.id, counted(s.lines, (l, i) => (i === 0 ? l.expected - 0.25 : l.expected)));
    await approveCount(c.id, SUJITH);
    expect((await corrections(c.id)).map((m) => m.qty)).toEqual([-0.25]);
  });
});

describe("approve edges (AC: one count-correction per differing line, refType count, against the frozen expected)", () => {
  const submitted = async (f: (l: { expected: number }, i: number) => number = (l, i) => (i === 0 ? l.expected - 1 : l.expected)) => {
    const c = await plan();
    const s = await startCount(c.id, []);
    await submitCount(c.id, counted(s.lines, f));
    return { c, s };
  };

  it("approving a fully matched count posts nothing and is approved", async () => {
    const { c } = await submitted((l) => l.expected);
    const n = (await ledger()).length;
    expect((await approveCount(c.id, SUJITH)).status).toBe("approved");
    expect((await ledger()).length).toBe(n);
  });

  it("approves from review too, and records who and when", async () => {
    const { c } = await submitted();
    await startReview(c.id);
    const done = await approveCount(c.id, SUJITH);
    expect(done).toMatchObject({ status: "approved", decidedBy: "usr-sujith" });
    expect(done.decidedAt).toBeTruthy();
    expect(await corrections(c.id)).toHaveLength(1);
  });

  it("approving twice (one after the other) posts once", async () => {
    const { c } = await submitted();
    await approveCount(c.id, SUJITH);
    await expect(approveCount(c.id, SUJITH)).rejects.toBeInstanceOf(ValidationError);
    expect(await corrections(c.id)).toHaveLength(1);
  });

  it("approving twice at the same time (double click) posts once", async () => {
    const { c } = await submitted();
    await Promise.allSettled([approveCount(c.id, SUJITH), approveCount(c.id, SUJITH)]);
    expect(await corrections(c.id)).toHaveLength(1);
  });

  it("approving after cancel is refused and posts nothing", async () => {
    const { c } = await submitted();
    await cancelCount(c.id);
    await expect(approveCount(c.id, SUJITH)).rejects.toBeInstanceOf(ValidationError);
    expect(await corrections(c.id)).toEqual([]);
  });

  it("approving a counting or planned count is refused", async () => {
    const c = await plan();
    await expect(approveCount(c.id, SUJITH)).rejects.toBeInstanceOf(ValidationError);
    await startCount(c.id, []);
    await expect(approveCount(c.id, SUJITH)).rejects.toBeInstanceOf(ValidationError);
    expect(await corrections(c.id)).toEqual([]);
  });

  it("a movement exactly at frozenAt is in the expected, not in 'since freeze', and is kept after approval", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const line = s.lines.find((l) => l.skuId === SKU)!;
    // A receipt stamped exactly at the freeze moment but written after the snapshot: it is not in the expected.
    await ledgerRepo.append([{ at: s.frozenAt!, skuId: SKU, locationId: BANDRA, state: "ready", ownerId: "co-in", qty: 4, kind: "receipt", by: "t" }]);
    await submitCount(c.id, counted(s.lines));
    const before = await ready();
    await approveCount(c.id, SUJITH);
    expect(await ready()).toBe(before);
    expect(line.expected).toBe(before - 4);
  });

  it("the approve postings show in the SKU's history (ledger by SKU) with refType count and the count's id", async () => {
    const { c, s } = await submitted();
    await approveCount(c.id, SUJITH);
    const history = (await ledger()).filter((m) => m.skuId === s.lines[0].skuId && m.locationId === BANDRA);
    expect(history.at(-1)).toMatchObject({ kind: "count-correction", qty: -1, refType: "count", refId: c.id, reason: "Stock taking results", by: "Sujith" });
  });

  it("approval leaves no balance below zero when stock was sold after the freeze", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const first = s.lines[0];
    await ledgerRepo.append([{ at: later(s.frozenAt!), skuId: first.skuId, locationId: BANDRA, state: "ready", ownerId: first.ownerId, qty: -first.expected, kind: "transfer-out", by: "t" }]);
    await submitCount(c.id, counted(s.lines));
    await approveCount(c.id, SUJITH);
    expect(onHand(await ledger(), { skuId: first.skuId, locationId: BANDRA, state: "ready" })).toBe(0);
  });
});

describe("recount edges (AC: child with only the rejected lines; parent posts nothing; expected re-read at start)", () => {
  const submittedDiff = async (diffs: number) => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const lines = counted(s.lines, (l, i) => (i < diffs ? l.expected + 1 : l.expected));
    await submitCount(c.id, lines);
    return { c, lines };
  };

  it("a recount with all lines rejected copies every line, uncounted, and the parent posts nothing", async () => {
    const { c, lines } = await submittedDiff(2);
    const n = (await ledger()).length;
    const child = await requestRecount(c.id, lines.map(countLineKey), { id: "usr-sujith" });
    expect(child.lines).toHaveLength(lines.length);
    expect(child.lines.every((l) => l.counted === undefined)).toBe(true);
    expect((await ledger()).length).toBe(n);
    await expect(approveCount(c.id, SUJITH)).rejects.toBeInstanceOf(ValidationError);
    await expect(cancelCount(c.id)).rejects.toBeInstanceOf(ValidationError);
  });

  it("the child re-reads the expected when it starts, so movements between are counted in", async () => {
    const { c, lines } = await submittedDiff(1);
    const child = await requestRecount(c.id, [countLineKey(lines[0])], { id: "usr-sujith" });
    await ledgerRepo.append([{ at: new Date(Date.now() - 1).toISOString(), skuId: lines[0].skuId, locationId: BANDRA, state: "ready", ownerId: lines[0].ownerId, qty: 3, kind: "receipt", by: "t" }]);
    const s = await startCount(child.id, []);
    expect(s.lines[0].expected).toBe(lines[0].expected + 3);
    expect(Date.parse(s.frozenAt!)).toBeGreaterThan(0);
  });

  it("works from review too", async () => {
    const { c, lines } = await submittedDiff(1);
    await startReview(c.id);
    const child = await requestRecount(c.id, [countLineKey(lines[0])], { id: "usr-sujith" });
    expect(child.parentId).toBe(c.id);
  });

  it("a recount of a recount: grandchild points at the child, carries only its rejected line, and approval posts against the grandchild", async () => {
    const { c, lines } = await submittedDiff(2);
    const child = await requestRecount(c.id, lines.slice(0, 2).map(countLineKey), { id: "usr-sujith" });
    const cs = await startCount(child.id, []);
    const clines = counted(cs.lines, (l) => l.expected - 1);
    await submitCount(child.id, clines);
    const grand = await requestRecount(child.id, [countLineKey(clines[1])], { id: "usr-sujith" });
    expect(grand).toMatchObject({ parentId: child.id, status: "planned" });
    expect(grand.lines.map((l) => l.skuId)).toEqual([clines[1].skuId]);
    expect((await countRepo.get(child.id))!).toMatchObject({ status: "recount-requested", recountId: grand.id });
    expect((await countRepo.get(c.id))!.recountId).toBe(child.id);
    const gs = await startCount(grand.id, []);
    await submitCount(grand.id, counted(gs.lines, (l) => l.expected - 2));
    await approveCount(grand.id, SUJITH);
    expect((await corrections(grand.id)).map((m) => m.qty)).toEqual([-2]);
    expect(await corrections(c.id)).toEqual([]);
    expect(await corrections(child.id)).toEqual([]);
  });

  it("recount numbers run on from the existing counts", async () => {
    const { c, lines } = await submittedDiff(1);
    const numbers = (await countRepo.list(ALL)).items.map((x) => x.number).sort();
    const child = await requestRecount(c.id, [countLineKey(lines[0])], { id: "usr-sujith" });
    expect(numbers).not.toContain(child.number);
    expect(child.number > numbers.at(-1)!).toBe(true);
  });

  it("a recount from a counting or planned count is refused and creates no child", async () => {
    const c = await plan();
    const n = (await countRepo.list(ALL)).total;
    await expect(requestRecount(c.id, ["x"], { id: "usr-sujith" })).rejects.toBeInstanceOf(ValidationError);
    expect((await countRepo.list(ALL)).total).toBe(n);
  });

  it("a recount whose keys match no line is refused and creates no empty child", async () => {
    const { c } = await submittedDiff(1);
    const n = (await countRepo.list(ALL)).total;
    await expect(requestRecount(c.id, ["no|such|line"], { id: "usr-sujith" })).rejects.toBeInstanceOf(ValidationError);
    expect((await countRepo.list(ALL)).total).toBe(n);
    expect((await countRepo.get(c.id))!.status).toBe("submitted");
  });
});

describe("cancel edges (AC: cancel from Planned, Counting, Submitted and Review; nothing posted)", () => {
  it("cancels from each open status and writes nothing", async () => {
    const n = (await ledger()).length;
    const a = await plan();
    await cancelCount(a.id);
    const b = await plan();
    await startCount(b.id, []);
    await cancelCount(b.id);
    const d = await plan();
    const s = await startCount(d.id, []);
    await submitCount(d.id, counted(s.lines, () => 0));
    await startReview(d.id);
    expect((await cancelCount(d.id)).status).toBe("cancelled");
    expect((await ledger()).length).toBe(n);
  });

  it("cannot cancel twice or start a cancelled count", async () => {
    const a = await plan();
    await cancelCount(a.id);
    await expect(cancelCount(a.id)).rejects.toBeInstanceOf(ValidationError);
    await expect(startCount(a.id, [])).rejects.toBeInstanceOf(ValidationError);
  });
});
