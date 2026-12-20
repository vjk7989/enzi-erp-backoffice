// E21.3 edges: the batch dispatch path with tax invoices (rulings b-d, R7, R8). Test data only; seeds are not changed.
import type { Actor } from "@enzi/domain/procurement/requisition";
import type { Carton, Transfer } from "@enzi/domain/stock/transfer";
import { combinedPickRows } from "@enzi/domain/warehouse/transfer-batch";
import { buildTransferDoc } from "@enzi/domain/warehouse/transfer-doc";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "../../stock/ledger/data";
import { styleRepo } from "../../stock/styles/data";
import { transferRepo } from "../../stock/transfers/data";
import { loadDocContext, makeTransferDoc, saveEwb, transferDocRepo } from "../transfer-docs/data";
import { confirmBatchPicked, dispatchBatch, saveCartons, transferBatchRepo, type PickedRow } from "./data";

const WH: Actor = { id: "usr-rajesh", name: "Warehouse user", role: "warehouse" };
const FOUNDER: Actor = { id: "usr-sujith", name: "Founder user", role: "founder" };
const STORE: Actor = { id: "usr-priya", name: "Store user", role: "store", locationId: "loc-store-bandra" } as Actor;
const ALLM = { pageSize: Number.MAX_SAFE_INTEGER };
const R7_NO_DOC = (tr: string) => new RegExp(`^${tr} is worth ₹[\\d,]+, over ₹50,000, so it needs an e-way bill\\. Open its tax invoice, make it, and enter the e-way bill before dispatch\\.$`);

const transfer = async (id: string) => (await transferRepo.get(id))!;
const fullCartons = (t: Transfer): Carton[] => [{ code: `${t.number}-C1`, lines: t.lines.filter((l) => (l.pickedQty ?? 0) > 0).map((l) => ({ skuId: l.skuId, qty: l.pickedQty! })) }];
const docs = async () => (await transferDocRepo.list(ALLM)).items;
const ledger = async () => (await ledgerRepo.list(ALLM)).items;
const batchStatus = async (id: string) => (await transferBatchRepo.get(id))!.status;
const snapshot = async () => JSON.stringify({ ledger: await ledger(), transfers: (await transferRepo.list(ALLM)).items });

async function pickedAndPacked(ids: readonly string[]) {
  const b = await transferBatchRepo.create({ number: "TB-000001", transferIds: [...ids], dispatchDay: "Fri", status: "open" } as never);
  const r = combinedPickRows(await Promise.all(ids.map(transfer)), await ledger(), "loc-bhiwandi", "co-in");
  const rows: PickedRow[] = r.rows.map((x) => ({ skuId: x.skuId, ...(x.binId ? { binId: x.binId } : {}), ...(x.lotId ? { lotId: x.lotId } : {}), needed: x.qty, picked: x.qty }));
  expect(await confirmBatchPicked({ batchId: b.id, rows, sales4w: [], user: WH })).toBeUndefined();
  for (const id of ids) expect(await saveCartons(id, fullCartons(await transfer(id)))).toBeUndefined();
  return b;
}
async function setCost(styleCode: string | null, cost: number) {
  for (const s of (await styleRepo.list(ALLM)).items) if (styleCode === null || s.code === styleCode) await styleRepo.update(s.id, { cost } as never);
}
/** What a picked transfer's invoice would total, without writing anything. */
async function totalOf(id: string) {
  const c = await loadDocContext();
  const built = buildTransferDoc({ transfer: await transfer(id), registrations: c.registrations, styles: c.styles, hsn: c.hsn, today: "2026-12-20", existingNumbers: [] });
  if (!built.ok) throw new Error(built.error);
  return built.doc.total;
}
/** TR-000005 stays at or under ₹50,000 and TR-000006 goes over, by raising the Pace tee cost in test data only. */
async function mixed() {
  const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6"]);
  await setCost("pace-tee", 2500);
  expect(await totalOf("tr-seed-5")).toBeLessThanOrEqual(50000);
  expect(await totalOf("tr-seed-6")).toBeGreaterThan(50000);
  return b;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-20T10:00:00+05:30"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("batch dispatch is all or nothing (AC2, ruling b, R8)", () => {
  it("a ≤ ₹50,000 transfer listed before a > ₹50,000 one with no doc: no doc for either, no movement, all stay picked, batch stays picked", async () => {
    const b = await mixed();
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toMatch(R7_NO_DOC("TR-000006"));
    expect(await docs()).toEqual([]);
    expect(await snapshot()).toBe(before);
    expect((await transfer("tr-seed-5")).status).toBe("picked");
    expect((await transfer("tr-seed-6")).status).toBe("picked");
    expect(await batchStatus(b.id)).toBe("picked");
  });

  it("a > ₹50,000 transfer with a doc but no e-way bill gives the R7 field sentence and nothing is written", async () => {
    const b = await mixed();
    expect((await makeTransferDoc("tr-seed-6", WH)).ok).toBe(true);
    const before = await snapshot();
    const docsBefore = await docs();
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe(
      "Enter the vehicle number, distance and e-way bill number on ST27-000001 before dispatch. It is over ₹50,000, so it needs an e-way bill.",
    );
    expect(await docs()).toEqual(docsBefore);
    expect(await snapshot()).toBe(before);
    expect(await batchStatus(b.id)).toBe("picked");
  });

  it("once the > ₹50,000 doc has its e-way bill, the batch dispatches and makes only the missing doc", async () => {
    const b = await mixed();
    expect((await makeTransferDoc("tr-seed-6", WH)).ok).toBe(true);
    expect((await saveEwb("tr-seed-6", { vehicleNo: "MH04AB1234", distanceKm: 100, ewbNo: "123456789012" }, WH)).ok).toBe(true);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const made = (await docs()).map((d) => [d.transferId, d.number]).sort();
    expect(made).toEqual([
      ["tr-seed-5", "ST27-000002"],
      ["tr-seed-6", "ST27-000001"],
    ]);
    expect(await batchStatus(b.id)).toBe("dispatched");
  });
});

describe("order of refusals (AC3, ruling c)", () => {
  it("an unpacked transfer listed after a > ₹50,000 one: the carton sentence wins and no doc is made", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6"]);
    await setCost(null, 10000);
    await transferRepo.update("tr-seed-6", { cartons: [] } as never);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Pack TR-000006 into cartons before dispatch.");
    expect(await docs()).toEqual([]);
    expect(await batchStatus(b.id)).toBe("picked");
  });

  it("a user without transfer.dispatch is refused by the permission sentence before the doc sentence, and no doc is made", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6"]);
    await setCost(null, 10000);
    const before = await snapshot();
    expect(await dispatchBatch({ batchId: b.id, user: STORE })).toBe("TR-000005: Only the warehouse or the founder can dispatch a transfer.");
    expect(await docs()).toEqual([]);
    expect(await snapshot()).toBe(before);
  });

  it("a user without transfer.dispatch on a ≤ ₹50,000 batch gets no auto-made doc either", async () => {
    const b = await pickedAndPacked(["tr-seed-5"]);
    expect(await dispatchBatch({ batchId: b.id, user: STORE })).toMatch(/^TR-000005: Only the warehouse or the founder can dispatch a transfer\.$/);
    expect(await docs()).toEqual([]);
    expect(await batchStatus(b.id)).toBe("picked");
  });
});

describe("same-GSTIN only batch (AC5)", () => {
  it("TR-000004 alone: no doc, stock moves, transfer and batch dispatched", async () => {
    const b = await pickedAndPacked(["tr-seed-4"]);
    const moves = (await ledger()).length;
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    expect(await docs()).toEqual([]);
    expect((await ledger()).length).toBeGreaterThan(moves);
    expect((await transfer("tr-seed-4")).status).toBe("dispatched");
    expect(await batchStatus(b.id)).toBe("dispatched");
  });

  it("TR-000004 over ₹50,000 still dispatches: the threshold only applies across GSTINs", async () => {
    const b = await pickedAndPacked(["tr-seed-4"]);
    await setCost(null, 10000);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    expect(await docs()).toEqual([]);
  });
});

describe("rule (d): docs written before the stock moves stay and are reused", () => {
  it("the ledger refuses after commit: docs stay on the picked transfers, then a retry reuses them with no new number", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    const spy = vi.spyOn(ledgerRepo, "append").mockRejectedValueOnce(new Error("disk full"));
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("The stock could not be moved.");
    spy.mockRestore();
    const first = (await docs()).map((d) => [d.transferId, d.number, d.id]).sort();
    expect(first.map((x) => x[1])).toEqual(["ST27-000001", "ST27-000002", "ST27-000003"]);
    for (const id of ["tr-seed-5", "tr-seed-6", "tr-seed-7"]) expect((await transfer(id)).status).toBe("picked");
    expect(await batchStatus(b.id)).toBe("picked");

    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    expect((await docs()).map((d) => [d.transferId, d.number, d.id]).sort()).toEqual(first);
    expect((await docs()).some((d) => d.number === "ST27-000004")).toBe(false);
    expect(await batchStatus(b.id)).toBe("dispatched");
  });

  it("a doc made earlier by another user is reused at dispatch and keeps its maker", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6"]);
    expect((await makeTransferDoc("tr-seed-6", FOUNDER)).ok).toBe(true);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const byId = Object.fromEntries((await docs()).map((d) => [d.transferId, d]));
    expect(Object.keys(byId).sort()).toEqual(["tr-seed-5", "tr-seed-6"]);
    expect(byId["tr-seed-6"]).toMatchObject({ number: "ST27-000001", madeBy: "Founder user" });
    expect(byId["tr-seed-5"]).toMatchObject({ number: "ST27-000002", madeBy: "Warehouse user" });
  });
});

describe("re-dispatch, maker, repeated clicks", () => {
  it("dispatching a dispatched batch again is refused by the existing sentence and makes no new doc", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    const after = await docs();
    const moves = (await ledger()).length;
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBe("Only a picked batch can be dispatched.");
    expect(await docs()).toEqual(after);
    expect((await ledger()).length).toBe(moves);
  });

  it("madeBy on every auto-made doc is the dispatching user's name", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    expect(await dispatchBatch({ batchId: b.id, user: WH })).toBeUndefined();
    expect((await docs()).map((d) => d.madeBy)).toEqual(["Warehouse user", "Warehouse user", "Warehouse user"]);
  });

  it("three dispatches at once: one goes through, two are refused, one doc per transfer and one set of movements", async () => {
    const b = await pickedAndPacked(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    const moves = (await ledger()).length;
    const results = await Promise.all([1, 2, 3].map(() => dispatchBatch({ batchId: b.id, user: WH })));
    expect(results.filter((r) => r === undefined)).toHaveLength(1);
    expect(results.filter((r) => r === "Only a picked batch can be dispatched.")).toHaveLength(2);
    const made = await docs();
    expect(made).toHaveLength(3);
    expect(new Set(made.map((d) => d.transferId)).size).toBe(3);
    const movedTogether = (await ledger()).length - moves;

    // The same batch dispatched once, from a clean start, moves exactly as many lines.
    localStorage.clear();
    const solo = await pickedAndPacked(["tr-seed-5", "tr-seed-6", "tr-seed-7"]);
    const soloBefore = (await ledger()).length;
    expect(await dispatchBatch({ batchId: solo.id, user: WH })).toBeUndefined();
    expect(movedTogether).toBe((await ledger()).length - soloBefore);
    expect(movedTogether).toBeGreaterThan(0);
  });
});
