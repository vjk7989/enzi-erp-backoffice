import { ValidationError } from "@enzi/domain";
import { balances, onHand } from "@enzi/domain/stock/ledger";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAll } from "@/src/data/local-store";
import { ledgerRepo } from "./ledger/data";
import { adjustmentRepo, postAdjustment } from "./adjustments/data";
import { approveCount, cancelCount, countRepo, planCount, requestRecount, saveCounted, startCount, submitCount } from "./counts/data";
import { countLineKey, differencePieces, movementsSince } from "@enzi/domain/stock/count";

const ALL = { pageSize: 100000 };
const ledger = async () => (await ledgerRepo.list(ALL)).items;
const SKU = "sku-pace-tee-bone-m"; // 16 ready at Bandra in the seed
const BANDRA = "loc-store-bandra";
const ready = async () => onHand(await ledger(), { skuId: SKU, locationId: BANDRA, state: "ready" });

beforeEach(() => resetAll());

describe("adjustment posting", () => {
  const draft = (qty: number, over = {}) => ({ reason: "damaged" as const, note: "", by: "Sujith", lines: [{ skuId: SKU, locationId: BANDRA, state: "ready" as const, ownerId: "co-in", qty }], ...over });

  it("posts the adjustment and one adjustment movement in the ledger, numbered from the seed", async () => {
    const before = await ready();
    const a = await postAdjustment(draft(-3));
    expect(a.number).toBe("ADJ-000003");
    expect(await ready()).toBe(before - 3);
    const mine = (await ledger()).filter((m) => m.refType === "adjustment" && m.refId === a.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "adjustment", qty: -3, by: "Sujith" });
  });

  it("refuses to take more than there is, and leaves no adjustment behind", async () => {
    const n = (await adjustmentRepo.list(ALL)).total;
    const m = (await ledger()).length;
    await expect(postAdjustment(draft(-17))).rejects.toBeInstanceOf(ValidationError);
    expect((await adjustmentRepo.list(ALL)).total).toBe(n);
    expect((await ledger()).length).toBe(m);
  });

  it("needs a note for a data correction", async () => {
    await expect(postAdjustment(draft(1, { reason: "data-correction", note: " " }))).rejects.toBeInstanceOf(ValidationError);
    const a = await postAdjustment(draft(1, { reason: "data-correction", note: "Opening count was one short" }));
    expect((await ledger()).find((m) => m.refId === a.id)?.reason).toBe("Data correction: Opening count was one short");
  });

  it("posts a batch of lines together or not at all", async () => {
    const lines = [...draft(2).lines, { ...draft(2).lines[0], qty: -99 }];
    const m = (await ledger()).length;
    await expect(postAdjustment({ ...draft(2), lines })).rejects.toBeInstanceOf(ValidationError);
    expect((await ledger()).length).toBe(m);
  });
});

describe("count lifecycle", () => {
  const plan = () => planCount({ type: "section", locationId: BANDRA, zones: [], bins: [], dueDate: "2026-12-12", counterId: "usr-priya", createdBy: "usr-sujith" });

  it("freezes the expected quantities from the ledger when counting starts", async () => {
    const c = await plan();
    expect(c.lines).toEqual([]);
    const s = await startCount(c.id, []);
    expect(s.status).toBe("counting");
    expect(s.frozenAt).toBeTruthy();
    const line = s.lines.find((l) => l.skuId === SKU)!;
    expect(line.expected).toBe(await ready());
    expect(s.lines.reduce((t, l) => t + l.expected, 0)).toBe(onHand(await ledger(), { locationId: BANDRA, state: "ready" }));
  });

  it("will not start twice and will not submit with an uncounted line", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    await expect(startCount(c.id, [])).rejects.toBeInstanceOf(ValidationError);
    await expect(submitCount(c.id, s.lines)).rejects.toBeInstanceOf(ValidationError);
  });

  it("submits, then approval posts one count-correction per differing line and nothing for matched ones", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const lines = s.lines.map((l, i) => ({ ...l, counted: i === 0 ? l.expected - 2 : i === 1 ? l.expected + 1 : l.expected }));
    await saveCounted(c.id, lines);
    const sub = await submitCount(c.id, lines);
    expect(sub.status).toBe("submitted");
    expect(differencePieces(sub.lines)).toBe(3);
    const before = (await ledger()).length;
    const done = await approveCount(c.id, { id: "usr-sujith", name: "Sujith" });
    expect(done.status).toBe("approved");
    const posted = (await ledger()).slice(before);
    expect(posted).toHaveLength(2);
    expect(posted.every((m) => m.kind === "count-correction" && m.refType === "count" && m.refId === c.id && m.reason === "Stock taking results")).toBe(true);
    expect(posted.map((m) => m.qty).sort()).toEqual([-2, 1]);
    await expect(approveCount(c.id, { id: "usr-sujith", name: "Sujith" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("keeps movements after the freeze: the correction is the difference to the frozen quantity", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const first = s.lines.find((l) => l.skuId === SKU)!;
    await ledgerRepo.append([{ at: new Date(Date.parse(s.frozenAt!) + 1000).toISOString(), skuId: SKU, locationId: BANDRA, state: "ready", ownerId: "co-in", qty: -1, kind: "transfer-out", by: "t" }]);
    expect(movementsSince(await ledger(), s, first)).toHaveLength(1);
    const lines = s.lines.map((l) => ({ ...l, counted: l === first ? l.expected - 1 : l.expected }));
    await submitCount(c.id, lines);
    const before = await ready();
    await approveCount(c.id, { id: "usr-sujith", name: "Sujith" });
    expect(await ready()).toBe(before - 1);
  });

  it("recount creates a child with only the chosen lines and posts nothing", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    const lines = s.lines.map((l, i) => ({ ...l, counted: i < 2 ? l.expected + 1 : l.expected }));
    await submitCount(c.id, lines);
    const before = (await ledger()).length;
    const child = await requestRecount(c.id, [countLineKey(lines[0])], { id: "usr-sujith" });
    expect((await ledger()).length).toBe(before);
    expect(child).toMatchObject({ status: "planned", parentId: c.id, counterId: "usr-priya", locationId: BANDRA });
    expect(child.lines).toHaveLength(1);
    expect(child.lines[0].skuId).toBe(lines[0].skuId);
    expect(child.lines[0].counted).toBeUndefined();
    const parent = (await countRepo.get(c.id))!;
    expect(parent).toMatchObject({ status: "recount-requested", recountId: child.id });
    const again = await startCount(child.id, []);
    expect(again.lines).toHaveLength(1);
  });

  it("refuses a recount with no lines", async () => {
    const c = await plan();
    const s = await startCount(c.id, []);
    await submitCount(c.id, s.lines.map((l) => ({ ...l, counted: l.expected })));
    await expect(requestRecount(c.id, [], { id: "usr-sujith" })).rejects.toBeInstanceOf(ValidationError);
  });

  it("cancel writes nothing and cannot follow approval", async () => {
    const c = await plan();
    const n = (await ledger()).length;
    expect((await cancelCount(c.id)).status).toBe("cancelled");
    expect((await ledger()).length).toBe(n);
    const d = await plan();
    const s = await startCount(d.id, []);
    await submitCount(d.id, s.lines.map((l) => ({ ...l, counted: l.expected })));
    await approveCount(d.id, { id: "usr-sujith", name: "Sujith" });
    await expect(cancelCount(d.id)).rejects.toBeInstanceOf(ValidationError);
    expect(balances(await ledger()).filter((r) => r.negative)).toEqual([]);
  });
});

describe("round 1 rules", () => {
  const one = (over = {}) => ({ reason: "found" as const, note: "", by: "Sujith", lines: [{ skuId: SKU, locationId: BANDRA, state: "ready" as const, ownerId: "co-in", qty: 1, ...over }] });
  const records = async () => (await adjustmentRepo.list(ALL)).total;

  it("a refused or racing adjustment leaves no record, and the record's id is on its movement", async () => {
    const n = await records();
    await expect(postAdjustment(one({ qty: 1.0001 }))).rejects.toBeInstanceOf(ValidationError);
    expect(await records()).toBe(n);
    const have = await ready();
    const r = await Promise.allSettled([postAdjustment(one({ qty: -have })), postAdjustment(one({ qty: -have }))]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await records()).toBe(n + 1);
    const rec = (await adjustmentRepo.list(ALL)).items.find((a) => !a.id.startsWith("adj-seed"))!;
    expect((await ledger()).filter((m) => m.kind === "adjustment").map((m) => m.refId)).toEqual([rec.id]);
  });

  it("refuses a factory and an unknown SKU, writing nothing", async () => {
    const n = await records();
    await expect(postAdjustment(one({ locationId: "loc-kavya" }))).rejects.toThrow(ValidationError);
    await expect(postAdjustment(one({ skuId: "sku-nope-x-s" }))).rejects.toThrow(ValidationError);
    expect(await records()).toBe(n);
  });

  it("approving twice at once posts once and refuses the second", async () => {
    const c = await planCount({ type: "section", locationId: BANDRA, zones: [], bins: [], dueDate: "2026-12-12", counterId: "usr-priya", createdBy: "usr-sujith" });
    const s = await startCount(c.id, []);
    await submitCount(c.id, s.lines.map((l, i) => ({ ...l, counted: i === 0 ? l.expected + 1 : l.expected })));
    const before = (await ledger()).length;
    const by = { id: "usr-sujith", name: "Sujith" };
    const r = await Promise.allSettled([approveCount(c.id, by), approveCount(c.id, by)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(String((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.fieldErrors._)).toContain("already approved");
    expect((await ledger()).length).toBe(before + 1);
  });

  it("refuses a recount whose keys match no line", async () => {
    const c = await planCount({ type: "section", locationId: BANDRA, zones: [], bins: [], dueDate: "2026-12-12", counterId: "usr-priya", createdBy: "usr-sujith" });
    const s = await startCount(c.id, []);
    await submitCount(c.id, s.lines.map((l) => ({ ...l, counted: l.expected + 1 })));
    const n = (await countRepo.list(ALL)).total;
    await expect(requestRecount(c.id, ["nope||co-in"], { id: "usr-sujith" })).rejects.toBeInstanceOf(ValidationError);
    expect((await countRepo.list(ALL)).total).toBe(n);
    expect((await countRepo.get(c.id))!.status).toBe("submitted");
  });
});
