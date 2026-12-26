// S4.2.4 edges for the batch steps in data.ts: confirmBatchPicked, saveCartons, dispatchBatch, and nextDispatch (plan S4.2.4 AC 1-4; ADR-035 #4).
import { balances, stateChange, type Movement } from "@enzi/domain/stock/ledger";
import { pickTransfer, type Carton, type Transfer } from "@enzi/domain/stock/transfer";
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { beforeEach, describe, expect, it } from "vitest";
import { ledgerRepo } from "../../stock/ledger/data";
import { transferRepo } from "../../stock/transfers/data";
import { skuLabel, styleRepo } from "../../stock/styles/data";
import { pickShortRepo } from "../pick-shorts/data";
import { nextDispatch } from "./batch-form";
import { confirmBatchPicked, dispatchBatch, saveCartons, transferBatchRepo, type PickedRow } from "./data";

const BH = "loc-bhiwandi";
const OWNER = "co-in";
const WH = { id: "usr-rajesh", name: "Rajesh Patil", role: "warehouse" as const };
const FOUNDER = { id: "usr-sujith", name: "Sujith", role: "founder" as const };
const ALL_IDS = ["tr-seed-4", "tr-seed-5", "tr-seed-6", "tr-seed-7", "tr-seed-8"];

/** The item as the sentences name it: style · colour · size, never the raw id. */
const label = async (skuId: string) => skuLabel(skuId, (await styleRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items);
const ledger = async () => (await ledgerRepo.list({ pageSize: Number.MAX_SAFE_INTEGER })).items;
const transfer = async (id: string) => (await transferRepo.get(id))!;
const transfersOf = async (ids: readonly string[]) => Promise.all(ids.map(transfer));
const makeBatch = (ids: readonly string[] = ALL_IDS) =>
  transferBatchRepo.create({ number: "TB-000001", transferIds: [...ids], dispatchDay: "Fri", status: "open" } as never);

/** The rows the screen would send: every bin row picked in full, any no-bin row picked as 0 with a reason. */
async function fullRows(ids: readonly string[]): Promise<PickedRow[]> {
  const r = combinedPickRows(await transfersOf(ids), await ledger(), BH, OWNER);
  return [
    ...r.rows.map((x) => ({ skuId: x.skuId, ...(x.binId ? { binId: x.binId } : {}), ...(x.lotId ? { lotId: x.lotId } : {}), needed: x.qty, picked: x.qty })),
    ...r.unfilled.map((u) => ({ skuId: u.skuId, needed: u.qty, picked: 0, reason: "not in stock" })),
  ];
}

/** Everything the steps can write, to prove "nothing was written". */
async function snapshot() {
  return JSON.stringify({
    ledger: await ledger(),
    transfers: (await transferRepo.list({ pageSize: 1000 })).items,
    shorts: (await pickShortRepo.list({ pageSize: 1000 })).items,
    batches: (await transferBatchRepo.list({ pageSize: 1000 })).items,
  });
}

const reservedFor = (stock: readonly Movement[], id: string) =>
  balances(stock.filter((m) => m.refType === "transfer" && m.refId === id), { state: "reserved" }).reduce((s, r) => s + r.qty, 0);
const pickedOf = (t: Transfer) => t.lines.reduce((s, l) => s + (l.pickedQty ?? 0), 0);
const fullCartons = (t: Transfer): Carton[] => [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }];

async function pickedBatch(ids: readonly string[] = ALL_IDS) {
  const b = await makeBatch(ids);
  const problem = await confirmBatchPicked({ batchId: b.id, rows: await fullRows(ids), sales4w: [], user: WH });
  if (problem) throw new Error(problem);
  return b;
}
async function packAll(ids: readonly string[], except: string[] = []) {
  for (const id of ids) if (!except.includes(id)) expect(await saveCartons(id, fullCartons(await transfer(id)))).toBeUndefined();
}

beforeEach(() => localStorage.clear());

describe("confirmBatchPicked: typed quantities (AC 2)", () => {
  const bad: [string, (needed: number) => unknown][] = [
    ["over needed", (n) => n + 1],
    ["negative", () => -1],
    ["fractional", () => 0.5],
    ["NaN (blank or 'abc' parsed)", () => Number.NaN],
    ["Infinity", () => Number.POSITIVE_INFINITY],
    ["a string 'abc'", () => "abc"],
    ["an empty string", () => ""],
  ];
  for (const [name, value] of bad) {
    it(`refuses a picked qty that is ${name}, naming the SKU, and writes nothing`, async () => {
      const b = await makeBatch();
      const rows = await fullRows(ALL_IDS);
      const first = rows[0]!;
      const before = await snapshot();
      const out = await confirmBatchPicked({ batchId: b.id, rows: [{ ...first, picked: value(first.needed) as number, reason: "x" }, ...rows.slice(1)], sales4w: [], user: WH });
      expect(out).toBe(`Pick between 0 and ${first.needed} pieces of ${await label(first.skuId)}.`);
      expect(out).not.toContain(first.skuId);
      expect(await snapshot()).toBe(before);
    });
  }

  it("accepts exactly needed (upper boundary) and needed - 1 with a reason (just short)", async () => {
    const b = await makeBatch();
    const rows = await fullRows(ALL_IDS);
    const first = rows[0]!;
    expect(first.needed).toBeGreaterThan(1);
    expect(await confirmBatchPicked({ batchId: b.id, rows: [{ ...first, picked: first.needed - 1, reason: "torn" }, ...rows.slice(1)], sales4w: [], user: WH })).toBeUndefined();
    const shorts = (await pickShortRepo.list()).items;
    expect(shorts).toHaveLength(1);
    expect(shorts[0]).toMatchObject({ skuId: first.skuId, qty: 1, reason: "torn", refType: "transfer-batch", refId: b.id, locationId: BH, by: WH.name });
    if (first.binId) expect(shorts[0]!.binId).toBe(first.binId);
  });

  it("-0 counts as 0 (lower boundary), not as negative", async () => {
    const b = await makeBatch(["tr-seed-5"]);
    const rows = await fullRows(["tr-seed-5"]);
    const out = await confirmBatchPicked({ batchId: b.id, rows: rows.map((r, i) => (i === 0 ? { ...r, picked: -0, reason: "empty bin" } : r)), sales4w: [], user: WH });
    expect(out).toBeUndefined();
    expect((await pickShortRepo.list()).items[0]).toMatchObject({ qty: rows[0]!.needed });
  });

  for (const reason of [undefined, "", "   ", "\t\n"]) {
    it(`a short row with reason ${JSON.stringify(reason)} is refused and nothing is written`, async () => {
      const b = await makeBatch();
      const rows = await fullRows(ALL_IDS);
      const before = await snapshot();
      const first = rows[0]!;
      const out = await confirmBatchPicked({ batchId: b.id, rows: [{ ...first, picked: first.needed - 1, ...(reason === undefined ? {} : { reason }) }, ...rows.slice(1)], sales4w: [], user: WH });
      expect(out).toBe(`Say why fewer than ${first.needed} pieces of ${await label(first.skuId)} were picked.`);
      expect(await snapshot()).toBe(before);
    });
  }

  it("the reason is stored trimmed on the pick short and on the short transfer line", async () => {
    const b = await makeBatch(["tr-seed-5"]);
    const rows = await fullRows(["tr-seed-5"]);
    const first = rows[0]!;
    await confirmBatchPicked({ batchId: b.id, rows: [{ ...first, picked: first.needed - 1, reason: "  torn bag  " }, ...rows.slice(1)], sales4w: [], user: WH });
    expect((await pickShortRepo.list()).items[0]!.reason).toBe("torn bag");
    const line = (await transfer("tr-seed-5")).lines.find((l) => l.skuId === first.skuId)!;
    expect(line.shortReason).toBe("torn bag");
  });

  it("all zero (everything short, with reasons) is refused naming a transfer; nothing is written", async () => {
    const b = await makeBatch();
    const rows = (await fullRows(ALL_IDS)).map((r) => ({ ...r, picked: 0, reason: "none found" }));
    const before = await snapshot();
    const out = await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH });
    expect(out).toMatch(/^TR-0000\d\d: Nothing was picked\. Cancel the transfer instead\.$/);
    expect(await snapshot()).toBe(before);
  });

  it("an empty row list is refused (nothing picked), nothing written", async () => {
    const b = await makeBatch(["tr-seed-5"]);
    const before = await snapshot();
    expect(await confirmBatchPicked({ batchId: b.id, rows: [], sales4w: [], user: WH })).toMatch(/TR-000005: /);
    expect(await snapshot()).toBe(before);
  });

  it("an unknown batch, and a batch already picked, are refused", async () => {
    expect(await confirmBatchPicked({ batchId: "tb-nope", rows: [], sales4w: [], user: WH })).toBe("We could not find this batch.");
    const b = await pickedBatch(["tr-seed-5"]);
    const before = await snapshot();
    expect(await confirmBatchPicked({ batchId: b.id, rows: await fullRows(["tr-seed-5"]), sales4w: [], user: WH })).toBe("This batch has already been picked.");
    expect(await snapshot()).toBe(before);
  });

  it("a user who cannot dispatch is refused by the transfer step, nothing written", async () => {
    const b = await makeBatch(["tr-seed-5"]);
    const before = await snapshot();
    const out = await confirmBatchPicked({ batchId: b.id, rows: await fullRows(["tr-seed-5"]), sales4w: [], user: { id: "usr-anil", name: "Anil", role: "auditor" } });
    expect(out).toMatch(/^TR-000005: Only the warehouse or the founder/);
    expect(await snapshot()).toBe(before);
  });
});

describe("confirmBatchPicked: one guarded step (AC 2)", () => {
  it("success: one reservation per row, every transfer picked, batch picked, ledger has no negative balance", async () => {
    const before = (await ledger()).length;
    const rows = await fullRows(ALL_IDS);
    const b = await makeBatch();
    expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: FOUNDER })).toBeUndefined();
    const stock = await ledger();
    const added = stock.length - before;
    expect(added % 2).toBe(0); // ready -> reserved pairs
    expect(added).toBeGreaterThanOrEqual(rows.length * 2);
    for (const t of await transfersOf(ALL_IDS)) {
      expect(t.status).toBe("picked");
      expect(pickedOf(t)).toBe(t.lines.reduce((s, l) => s + l.qty, 0));
      expect(reservedFor(stock, t.id)).toBe(pickedOf(t));
    }
    expect((await transferBatchRepo.get(b.id))?.status).toBe("picked");
    expect((await pickShortRepo.list()).total).toBe(0);
    expect(balances(stock).filter((x) => x.negative)).toEqual([]);
  });

  it("a transfer cancelled after the batch was made: refused naming it; ledger, transfers, pick shorts and batch unchanged", async () => {
    const b = await makeBatch();
    const rows = await fullRows(ALL_IDS);
    await transferRepo.update("tr-seed-4", { status: "cancelled" });
    const short = rows.map((r, i) => (i === 0 ? { ...r, picked: r.needed - 1, reason: "short" } : r));
    const before = await snapshot();
    expect(await confirmBatchPicked({ batchId: b.id, rows: short, sales4w: [], user: WH })).toBe("TR-000004: Only a requested transfer can be picked.");
    expect(await snapshot()).toBe(before);
  });

  it("a transfer picked elsewhere after the batch was made: refused naming it, nothing written", async () => {
    const b = await makeBatch();
    const rows = await fullRows(ALL_IDS);
    // Pick TR-000006 on its own, as the transfers screen would.
    const t6 = await transfer("tr-seed-6");
    const own = combinedPickRows([t6], await ledger(), BH, OWNER).rows.map((r) => ({ skuId: r.skuId, binId: r.binId, lotId: r.lotId, qty: r.qty }));
    const step = pickTransfer(t6, own, { user: WH, at: new Date().toISOString() });
    if (!step.ok) throw new Error(step.error);
    await ledgerRepo.append(step.movements);
    await transferRepo.update(t6.id, step.patch);
    const before = await snapshot();
    expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH })).toBe("TR-000006: Only a requested transfer can be picked.");
    expect(await snapshot()).toBe(before);
  });

  it("stock moved out of a bin between render and confirm: the ledger refuses, nothing written", async () => {
    const b = await makeBatch();
    const rows = await fullRows(ALL_IDS);
    const row = rows.find((r) => r.binId)!;
    // Someone holds the pieces of that bin after the list was drawn.
    await ledgerRepo.append(stateChange({ skuId: row.skuId, locationId: BH, binId: row.binId, ...(row.lotId ? { lotId: row.lotId } : {}), ownerId: OWNER, at: new Date().toISOString(), by: "QC", refId: "qc-1", from: "ready", to: "held", qty: row.needed }));
    const before = await snapshot();
    const out = await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH });
    expect(out).toMatch(/^Not enough stock: /);
    expect(out).toContain(row.skuId);
    expect(await snapshot()).toBe(before);
  });

  it("a no-bin row (stock that is not there) picked above 0 cannot reserve stock that does not exist", async () => {
    // Ask for far more than Bhiwandi holds so the list has an unfilled row.
    const t5 = await transfer("tr-seed-5");
    await transferRepo.update("tr-seed-5", { lines: t5.lines.map((l, i) => (i === 0 ? { ...l, qty: 100000 } : l)) });
    const b = await makeBatch(["tr-seed-5"]);
    const rows = await fullRows(["tr-seed-5"]);
    const none = rows.find((r) => r.reason === "not in stock")!;
    expect(none).toBeDefined();
    const before = await snapshot();
    const out = await confirmBatchPicked({ batchId: b.id, rows: rows.map((r) => (r === none ? { ...r, picked: 1, reason: "found one" } : r)), sales4w: [], user: WH });
    expect(out).toBeDefined();
    expect(await snapshot()).toBe(before);
  });

  it("two confirms at the same moment (double submit from two screens) reserve the stock once", async () => {
    const b = await makeBatch();
    const rows = await fullRows(ALL_IDS);
    const results = await Promise.all([
      confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH }),
      confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH }),
    ]);
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    const stock = await ledger();
    for (const t of await transfersOf(ALL_IDS)) expect(reservedFor(stock, t.id), t.number).toBe(pickedOf(t));
  });

  it("two confirms at the same moment on a one-transfer batch (spare stock left in the bins) reserve once and record shorts once", async () => {
    const b = await makeBatch(["tr-seed-5"]);
    const rows = (await fullRows(["tr-seed-5"])).map((r, i) => (i === 0 ? { ...r, picked: r.needed - 1, reason: "torn" } : r));
    const results = await Promise.all([
      confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH }),
      confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH }),
    ]);
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    expect(reservedFor(await ledger(), "tr-seed-5")).toBe(pickedOf(await transfer("tr-seed-5")));
    expect((await pickShortRepo.list()).total).toBe(1);
  });
});

describe("confirmBatchPicked: the lower 4-week seller loses first (ADR-035 #4)", () => {
  // TR-000005 (Khan, asked first) and TR-000007 (Jubilee, asked later) both want 6 of sku-pace-tee-bone-m.
  const SKU = "sku-pace-tee-bone-m";
  const IDS = ["tr-seed-5", "tr-seed-7"];
  const shortBy = (rows: PickedRow[], n: number) => {
    let left = n;
    return rows.map((r) => {
      if (r.skuId !== SKU || left === 0) return r;
      const cut = Math.min(left, r.picked);
      left -= cut;
      return { ...r, picked: r.picked - cut, reason: "torn" };
    });
  };
  const lineOf = async (id: string) => (await transfer(id)).lines.find((l) => l.skuId === SKU)!;

  it("Khan sells less, so Khan loses the 4 short pieces even though it asked first", async () => {
    const b = await makeBatch(IDS);
    const sales4w = [
      { skuId: SKU, locationId: "loc-store-khan", units: 1 },
      { skuId: SKU, locationId: "loc-store-jubilee", units: 20 },
    ];
    expect(await confirmBatchPicked({ batchId: b.id, rows: shortBy(await fullRows(IDS), 4), sales4w, user: WH })).toBeUndefined();
    expect(await lineOf("tr-seed-5")).toMatchObject({ pickedQty: 2, shortReason: "torn" });
    expect((await lineOf("tr-seed-7")).pickedQty).toBe(6);
    const stock = await ledger();
    for (const id of IDS) expect(reservedFor(stock, id)).toBe(pickedOf(await transfer(id)));
  });

  it("Jubilee sells less: Jubilee loses; with no sales the later request loses", async () => {
    const b = await makeBatch(IDS);
    const sales4w = [
      { skuId: SKU, locationId: "loc-store-khan", units: 9 },
      { skuId: SKU, locationId: "loc-store-jubilee", units: 3 },
    ];
    expect(await confirmBatchPicked({ batchId: b.id, rows: shortBy(await fullRows(IDS), 7), sales4w, user: WH })).toBeUndefined();
    expect((await lineOf("tr-seed-7")).pickedQty).toBe(0);
    expect((await lineOf("tr-seed-5")).pickedQty).toBe(5);
  });

  it("with no sales, TR-000007 (asked later) loses first", async () => {
    const b = await makeBatch(IDS);
    expect(await confirmBatchPicked({ batchId: b.id, rows: shortBy(await fullRows(IDS), 2), sales4w: [], user: WH })).toBeUndefined();
    expect((await lineOf("tr-seed-7")).pickedQty).toBe(4);
    expect((await lineOf("tr-seed-5")).pickedQty).toBe(6);
  });

  it("when the short wipes out every line of one transfer, the whole batch is refused naming it", async () => {
    const t7 = await transfer("tr-seed-7");
    await transferRepo.update("tr-seed-7", { lines: t7.lines.filter((l) => l.skuId === SKU) });
    const b = await makeBatch(IDS);
    const before = await snapshot();
    const out = await confirmBatchPicked({ batchId: b.id, rows: shortBy(await fullRows(IDS), 6), sales4w: [], user: WH });
    expect(out).toBe("TR-000007: Nothing was picked. Cancel the transfer instead.");
    expect(await snapshot()).toBe(before);
  });
});

describe("saveCartons (AC 3)", () => {
  it("exact split over two cartons is saved and dispatchable", async () => {
    await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const [a, ...rest] = t.lines;
    const cartons: Carton[] = [
      { code: "TR-000005-C1", lines: [{ skuId: a!.skuId, qty: 1 }] },
      { code: "TR-000005-C2", lines: [{ skuId: a!.skuId, qty: a!.pickedQty! - 1 }, ...rest.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! }))] },
    ];
    expect(await saveCartons(t.id, cartons)).toBeUndefined();
    expect((await transfer(t.id)).cartons).toEqual(cartons);
  });

  it("over packing by one piece across cartons is refused and nothing is saved", async () => {
    await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const l = t.lines[0]!;
    const out = await saveCartons(t.id, [
      { code: "TR-000005-C1", lines: [{ skuId: l.skuId, qty: l.pickedQty! }] },
      { code: "TR-000005-C2", lines: [{ skuId: l.skuId, qty: 1 }] },
    ]);
    expect(out).toBe(`The cartons hold more ${await label(l.skuId)} than the ${l.pickedQty} that were picked.`);
    expect(out).not.toContain(l.skuId);
    expect((await transfer(t.id)).cartons).toBeUndefined();
  });

  it("a negative line cannot hide over packing (the schema refuses it)", async () => {
    await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const l = t.lines[0]!;
    const out = await saveCartons(t.id, [
      { code: "TR-000005-C1", lines: [{ skuId: l.skuId, qty: l.pickedQty! + 1 }] },
      { code: "TR-000005-C2", lines: [{ skuId: l.skuId, qty: -1 }] },
    ]);
    expect(out).toBeDefined();
    expect((await transfer(t.id)).cartons).toBeUndefined();
  });

  it("under packing is saved, but dispatch then refuses naming the transfer and nothing moves", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const c = fullCartons(t);
    c[0]!.lines[0]!.qty -= 1;
    expect(await saveCartons(t.id, c)).toBeUndefined();
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe(`TR-000005: Put every picked piece of ${await label(t.lines[0]!.skuId)} into a carton before dispatch.`);
    expect(await snapshot()).toBe(before);
  });

  it("a lost reservation on one of two styles is refused by that item's name, with no code (E38.10)", async () => {
    const J = "sku-flex-jogger-charcoal-l";
    await transferRepo.update("tr-seed-4", { lines: [{ skuId: "sku-pace-tee-charcoal-m", qty: 5 }, { skuId: J, qty: 4 }] });
    const b = await pickedBatch(["tr-seed-4"]);
    const t = await transfer("tr-seed-4");
    expect(t.lines.map((l) => l.pickedQty)).toEqual([5, 4]);
    await transferRepo.update(t.id, { lines: t.lines.map((l) => (l.skuId === J ? { ...l, qty: 5, pickedQty: 5 } : l)) });
    await packAll([t.id]);
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("TR-000004: The picked pieces of Flex Jogger · Charcoal · L are not all held for this transfer.");
    expect(await snapshot()).toBe(before);
  });

  it("an item whose style was removed after the pick still gives a whole sentence, with its code (E38.10)", async () => {
    const b = await pickedBatch(["tr-seed-4"]);
    const c = fullCartons(await transfer("tr-seed-4"));
    c[0]!.lines[0]!.qty -= 1;
    expect(await saveCartons("tr-seed-4", c)).toBeUndefined();
    await styleRepo.remove("sty-pace-tee");
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("TR-000004: Put every picked piece of sku-pace-tee-charcoal-m into a carton before dispatch.");
  });

  it("a duplicate carton code is refused at save; nothing saved or moved, dispatch still asks to pack", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const [a, ...rest] = t.lines;
    const before = await snapshot();
    expect(
      await saveCartons(t.id, [
        { code: "TR-000005-C1", lines: [{ skuId: a!.skuId, qty: a!.pickedQty! }] },
        { code: "TR-000005-C1", lines: rest.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) },
      ]),
    ).toBe("Two cartons have the same code.");
    expect(await snapshot()).toBe(before);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Pack TR-000005 into cartons before dispatch.");
    expect(await snapshot()).toBe(before);
  });

  it("a badly formed code, another transfer's code, and a SKU not on the transfer are refused at save; nothing saved", async () => {
    await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const lines = t.lines.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! }));
    const before = await snapshot();
    for (const code of ["C1", "TR-000005-C", "TR-000005-Cx", "TR-000006-C1", "tr-000005-C1", " TR-000005-C1"]) {
      expect(await saveCartons(t.id, [{ code, lines }]), code).toBe("Carton codes look like TR-000005-C1.");
    }
    expect(await saveCartons(t.id, [{ code: "TR-000005-C1", lines: [...lines, { skuId: "sku-flex-jogger-charcoal-l", qty: 1 }] }])).toBe("A carton holds an item that is not on this transfer.");
    expect(await snapshot()).toBe(before);
  });

  it("two saves at the same moment: the last one wins whole, never a mix", async () => {
    await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const one = fullCartons(t);
    const [a, ...rest] = t.lines;
    const two: Carton[] = [
      { code: "TR-000005-C1", lines: [{ skuId: a!.skuId, qty: a!.pickedQty! }] },
      { code: "TR-000005-C2", lines: rest.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) },
    ];
    expect(await Promise.all([saveCartons(t.id, one), saveCartons(t.id, two)])).toEqual([undefined, undefined]);
    expect((await transfer(t.id)).cartons).toEqual(two);
  });

  it("a save racing a dispatch: either the save lands first and dispatch sends it, or the save is refused on the dispatched transfer", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    await packAll(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const [a, ...rest] = t.lines;
    const split: Carton[] = [
      { code: "TR-000005-C1", lines: [{ skuId: a!.skuId, qty: a!.pickedQty! }] },
      { code: "TR-000005-C2", lines: rest.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) },
    ];
    const [saved, sent] = await Promise.all([saveCartons(t.id, split), dispatchBatch({ batchId: b.id, user: WH })]);
    expect(sent).toBeUndefined();
    const after = await transfer(t.id);
    expect(after.status).toBe("dispatched");
    if (saved === undefined) expect(after.cartons).toEqual(split);
    else expect(saved).toBe("Cartons can only be changed on a picked transfer.");
    expect(reservedFor(await ledger(), t.id)).toBe(0);
  });

  it("dispatch racing a save that empties the cartons: dispatch never sends an unpacked transfer", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    await packAll(["tr-seed-5"]);
    const [dispatched, cleared] = await Promise.all([dispatchBatch({ batchId: b.id, user: WH }), saveCartons("tr-seed-5", [])]);
    const after = await transfer("tr-seed-5");
    if (dispatched === undefined) {
      expect(after.status).toBe("dispatched");
      expect(cleared).toBe("Cartons can only be changed on a picked transfer.");
      expect(after.cartons?.length).toBeGreaterThan(0);
    } else {
      expect(after.status).toBe("picked");
      expect(after.cartons).toEqual([]);
    }
  });

  it("a carton cannot hold a fraction of a piece", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    const t = await transfer("tr-seed-5");
    const [a, ...rest] = t.lines;
    const saved = await saveCartons(t.id, [
      { code: "TR-000005-C1", lines: [{ skuId: a!.skuId, qty: 0.5 }] },
      { code: "TR-000005-C2", lines: [{ skuId: a!.skuId, qty: a!.pickedQty! - 0.5 }, ...rest.map((l) => ({ skuId: l.skuId, qty: l.pickedQty! }))] },
    ]);
    const dispatched = saved === undefined ? await dispatchBatch({ batchId: b.id, user: WH }) : saved;
    expect(dispatched).toBeDefined();
  });

  it("saving no cartons removes them; dispatch then asks to pack again", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    await packAll(["tr-seed-5"]);
    expect(await saveCartons("tr-seed-5", [])).toBeUndefined();
    expect((await transfer("tr-seed-5")).cartons).toEqual([]);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Pack TR-000005 into cartons before dispatch.");
  });

  it("refuses an unknown, a requested, and a dispatched transfer", async () => {
    expect(await saveCartons("tr-nope", [])).toBe("We could not find this transfer.");
    expect(await saveCartons("tr-seed-6", [])).toBe("Cartons can only be changed on a picked transfer.");
    const b = await pickedBatch(["tr-seed-5"]);
    await packAll(["tr-seed-5"]);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const before = await snapshot();
    expect(await saveCartons("tr-seed-5", [])).toBe("Cartons can only be changed on a picked transfer.");
    expect(await snapshot()).toBe(before);
  });
});

describe("dispatchBatch (AC 4)", () => {
  it("before picked: refused, nothing written", async () => {
    const b = await makeBatch();
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Only a picked batch can be dispatched.");
    expect(await dispatchBatch({ batchId: "tb-nope", user: WH })).toBe("We could not find this batch.");
    expect(await snapshot()).toBe(before);
  });

  it("one transfer without cartons (not the first): refused naming it, nothing dispatched", async () => {
    const b = await pickedBatch();
    await packAll(ALL_IDS, ["tr-seed-7"]);
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Pack TR-000007 into cartons before dispatch.");
    expect(await snapshot()).toBe(before);
  });

  it("a user who cannot dispatch is refused, nothing written", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    await packAll(["tr-seed-5"]);
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: { id: "usr-priya", name: "Priya", role: "store" } })).toMatch(/^TR-000005: Only the warehouse or the founder/);
    expect(await snapshot()).toBe(before);
  });

  it("after dispatch: every transfer on the way to its store, nothing left reserved, the ledger has no negative balance", async () => {
    const b = await pickedBatch();
    await packAll(ALL_IDS);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const stock = await ledger();
    for (const t of await transfersOf(ALL_IDS)) {
      expect(t.status).toBe("dispatched");
      expect(reservedFor(stock, t.id)).toBe(0);
      const onTheWay = balances(stock.filter((m) => m.refType === "transfer" && m.refId === t.id), { locationId: t.toLocationId, state: "on-the-way" }).reduce((s, r) => s + r.qty, 0);
      expect(onTheWay, t.number).toBe(pickedOf(t));
    }
    expect((await transferBatchRepo.get(b.id))?.status).toBe("dispatched");
    expect(balances(stock).filter((x) => x.negative)).toEqual([]);
  });

  it("a short-picked batch dispatches only what was picked", async () => {
    const IDS = ["tr-seed-5", "tr-seed-7"];
    const b = await makeBatch(IDS);
    const rows = (await fullRows(IDS)).map((r, i) => (i === 0 ? { ...r, picked: r.needed - 1, reason: "torn" } : r));
    expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH })).toBeUndefined();
    await packAll(IDS);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const stock = await ledger();
    const sent = IDS.reduce((s, id) => s + balances(stock.filter((m) => m.refId === id), { state: "on-the-way" }).reduce((n, r) => n + r.qty, 0), 0);
    expect(sent).toBe(rows.reduce((s, r) => s + r.picked, 0));
  });

  it("a double dispatch at the same moment moves the stock once", async () => {
    const b = await pickedBatch();
    await packAll(ALL_IDS);
    const results = await Promise.all([dispatchBatch({ batchId: b.id, user: WH }), dispatchBatch({ batchId: b.id, user: WH })]);
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    const stock = await ledger();
    for (const t of await transfersOf(ALL_IDS)) {
      const onTheWay = balances(stock.filter((m) => m.refType === "transfer" && m.refId === t.id), { state: "on-the-way" }).reduce((s, r) => s + r.qty, 0);
      expect(onTheWay, t.number).toBe(pickedOf(t));
    }
    expect(balances(stock).filter((x) => x.negative)).toEqual([]);
  });

  it("a second dispatch after success is refused", async () => {
    const b = await pickedBatch(["tr-seed-5"]);
    await packAll(["tr-seed-5"]);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Only a picked batch can be dispatched.");
    expect(await snapshot()).toBe(before);
  });
});

describe("nextDispatch (AC 1)", () => {
  it.each([
    ["2026-12-15", "Tue", "2026-12-15"], // Tuesday counts itself
    ["2026-12-16", "Fri", "2026-12-18"], // Wednesday
    ["2026-12-17", "Fri", "2026-12-18"], // Thursday
    ["2026-12-18", "Fri", "2026-12-18"], // Friday counts itself
    ["2026-12-19", "Tue", "2026-12-22"], // Saturday
    ["2026-12-20", "Tue", "2026-12-22"], // Sunday
    ["2026-12-21", "Tue", "2026-12-22"], // Monday
    ["2026-12-30", "Fri", "2027-01-01"], // Wednesday across the year end
    ["2027-01-02", "Tue", "2027-01-05"], // Saturday after the year end
    ["2028-02-26", "Tue", "2028-02-29"], // leap day
  ] as const)("%s -> %s %s", (today, day, date) => {
    expect(nextDispatch(today)).toEqual({ day, date });
  });
});
