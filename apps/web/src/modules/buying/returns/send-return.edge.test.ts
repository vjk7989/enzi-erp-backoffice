import { ReturnNoteSchema, acknowledgeReturn, sendRows, type ReturnNote, type SendRow } from "@enzi/domain/procurement/return-note";
import { balances, onHand, ownerChange, type NewMovement, type StockState } from "@enzi/domain/stock/ledger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ledgerRepo } from "@/src/modules/stock/ledger/data";
import { materialRepo } from "../materials/data";
import { receiptRepo } from "../receipts/data";
import { ALL_ROWS, returnRepo, sendReturnNow } from "./data";

const ID = "ret-grt-1";
const FAB = "mat-edge-fabric"; // not in any seed, so only these tests' stock counts
const LOC = "loc-edge";
const AT = "2026-12-10T09:00:00.000Z";
const ctx = (o: { at?: string; role?: "warehouse" | "qc" } = {}) => ({ user: { id: "w", name: "Rajesh", role: o.role ?? ("warehouse" as const) }, at: o.at ?? AT });

const opening = (qty: number, o: Partial<NewMovement> = {}): NewMovement => ({
  skuId: FAB, locationId: LOC, ownerId: "co-in", state: "rejected", qty, kind: "opening", refId: "edge", at: AT, by: "x", ...o,
});
const row = (qty: number, o: Partial<SendRow> = {}): SendRow => ({ skuId: FAB, state: "rejected", have: 1000, qty, ...o });
const line = (qty: number, materialId = FAB): ReturnNote["lines"][number] => ({ materialId, description: materialId, qty, uom: "m", rate: 100, taxPct: 5 });
const raise = (lines = [line(40)], poId = "po-in-000206", id = ID) => returnRepo.update(id, { type: "goods-return", status: "raised", poId, lines, history: [] });
const ledger = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
const left = async (o: { state?: StockState; ownerId?: string; lotId?: string; binId?: string; skuId?: string } = {}) => onHand(await ledger(), { skuId: FAB, locationId: LOC, ...o });
const sends = async () => (await ledger()).filter((m) => m.kind === "supplier-return");
const send = (rows: SendRow[], c = ctx(), id = ID) => sendReturnNow(id, rows, LOC, c);
const errorOf = (r: Awaited<ReturnType<typeof send>>) => (r.ok ? "" : r.error);

beforeEach(async () => {
  localStorage.clear();
  await raise();
});
afterEach(() => vi.restoreAllMocks());

describe("sendReturnNow: normal sends", () => {
  it("only the chosen bin and roll go down", async () => {
    const places = [{ binId: "B1", lotId: "R1" }, { binId: "B1", lotId: "R2" }, { binId: "B2", lotId: "R1" }];
    await ledgerRepo.append(places.map((p) => opening(30, p)));
    expect((await send([row(20, places[1])])).ok).toBe(true);
    expect(await Promise.all(places.map((p) => left(p)))).toEqual([30, 10, 30]);
  });

  it("garment sizes resolve to the material's SKUs, and half a piece is refused", async () => {
    const m = (await materialRepo.list({ pageSize: 10_000 })).items.find((x) => x.kind === "garment" && x.styleCode && x.colourCode)!;
    const sku = (size: string) => `sku-${m.styleCode}-${m.colourCode}-${size}`.toLowerCase();
    await raise([line(5, m.id)]);
    await ledgerRepo.append([opening(3, { skuId: sku("S") }), opening(3, { skuId: sku("XXL"), state: "held" })]);
    expect((await send([row(1.5, { skuId: sku("S") })])).ok).toBe(false);
    const r = await send([row(3, { skuId: sku("S") }), row(1, { skuId: sku("XXL"), state: "held" })]);
    expect(r.ok && r.patch.lines[0]!.qty).toBe(4);
    expect([await left({ skuId: sku("S") }), await left({ skuId: sku("XXL") })]).toEqual([0, 2]);
  });

  it("the sent date is the local day, not the UTC day", async () => {
    await ledgerRepo.append([opening(40)]);
    const r = await send([row(40)], ctx({ at: "2026-12-10T18:30:00.000Z" })); // midnight on the 11th in India
    expect(r.ok && r.patch.sent).toEqual({ on: "2026-12-11", locationId: LOC });
  });

  it("two notes for the same stock: the second is refused", async () => {
    await raise([line(40)], "po-in-000206", "ret-grt-2");
    await ledgerRepo.append([opening(50)]);
    const [a, b] = await Promise.all([send([row(40)]), send([row(40)], ctx(), "ret-grt-2")]);
    expect([a.ok, b.ok]).toEqual([true, false]);
    expect(await left()).toBe(10);
    expect((await returnRepo.get("ret-grt-2"))!.status).toBe("raised");
  });
});

describe("sendReturnNow: refusals write nothing", () => {
  const untouched = async (before: number) => {
    expect(await sends()).toEqual([]);
    expect(await left()).toBe(before);
    expect(await returnRepo.get(ID)).toMatchObject({ status: "raised", lines: [{ qty: 40 }], history: [] });
  };

  it("stock changed after the dialog opened: the fresh balance counts, not the one on screen", async () => {
    await ledgerRepo.append([opening(40)]);
    const rows = sendRows((await returnRepo.get(ID))!, [[FAB]], await ledger(), LOC, "co-in");
    expect(rows[0]).toMatchObject({ have: 40, qty: 40 });
    await ledgerRepo.append([opening(-10, { kind: "adjustment" })]);
    expect((await send(rows)).ok).toBe(false);
    await untouched(30);
  });

  it("the same row twice cannot take the ledger below zero, and nothing of the batch is written", async () => {
    await ledgerRepo.append([opening(30)]);
    expect(errorOf(await send([row(20), row(20)]))).toContain("Not enough stock");
    await untouched(30);
  });

  it("waiting, reserved, other-owner and other-place stock", async () => {
    await ledgerRepo.append([opening(50, { state: "awaiting-inspection" }), opening(50, { state: "reserved" }), opening(50, { ownerId: "co-sg" }), opening(50, { locationId: "loc-else" })]);
    for (const state of ["ready", "held", "rejected"] as const) expect((await send([row(10, { state })])).ok, state).toBe(false);
    for (const state of ["awaiting-inspection", "reserved"]) expect((await send([row(10, { state: state as "ready" })])).ok, state).toBe(false);
    await untouched(150);
  });

  it("no right, and a note that does not exist", async () => {
    await ledgerRepo.append([opening(40)]);
    expect((await send([row(40)], ctx({ role: "qc" }))).ok).toBe(false);
    expect((await send([row(40)], ctx(), "ret-nope")).ok).toBe(false);
    await untouched(40);
  });
});

describe("sendReturnNow: a half-saved send", () => {
  it("the retry completes the note from what left, on the day it left, without moving stock again", async () => {
    await raise([line(10), line(30), line(5, "mat-edge-b")]); // the first two share a SKU
    await ledgerRepo.append([opening(100), opening(100, { state: "held", lotId: "R1" })]);
    vi.spyOn(returnRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(send([row(8), row(7, { state: "held", lotId: "R1" })])).rejects.toThrow("disk full");
    expect((await returnRepo.get(ID))!.status).toBe("raised");

    const r = await send([row(40)], ctx({ at: "2026-12-14T09:00:00.000Z" }));
    expect(r.ok && r.patch).toMatchObject({ status: "sent", sent: { on: "2026-12-10", locationId: LOC } });
    expect(r.ok && r.patch.lines.map((l) => l.qty)).toEqual([10, 5]);
    expect(r.ok && r.patch.history.at(-1)!.text).toContain("45 raised, 15 sent.");
    expect(await sends()).toHaveLength(2);
    expect(await left()).toBe(185);
    expect((await send([row(8)])).ok).toBe(false);
  });
});

describe("goods cleared to ENZI India on a Singapore order", () => {
  const clear = (qty: number) => ownerChange({ skuId: FAB, locationId: LOC, state: "ready", fromOwner: "co-sg", toOwner: "co-in", qty, at: AT, by: "x", refId: "cus" });
  beforeEach(async () => {
    await raise([line(40)], "po-sg-000007");
    await ledgerRepo.append([opening(100, { ownerId: "co-sg", state: "ready" })]);
  });

  it("fully cleared: refused with the sentence, ENZI India's stock stays", async () => {
    await ledgerRepo.append(clear(100));
    expect(errorOf(await send([row(40, { state: "ready" })]))).toBe("These goods were cleared to ENZI India, so they cannot go back on this order.");
    expect(await left({ ownerId: "co-in" })).toBe(100);
  });

  it("partly cleared: what Singapore still owns can go, and no more", async () => {
    await ledgerRepo.append(clear(70));
    expect((await send([row(31, { state: "ready" })])).ok).toBe(false);
    const r = await send([row(30, { state: "ready" })]);
    expect(r.ok && r.patch.lines[0]!.qty).toBe(30);
    expect([await left({ ownerId: "co-sg" }), await left({ ownerId: "co-in" })]).toEqual([0, 70]);
  });
});

describe("stored notes and the ledger as a whole", () => {
  it("old notes load without a sent record, and a seeded debit note is acknowledged from raised", async () => {
    localStorage.clear();
    const notes = (await returnRepo.list(ALL_ROWS)).items;
    expect(notes.map((n) => [n.number, n.status, n.sent])).toEqual([
      ["CNR-000001", "acknowledged", undefined], ["CNR-000002", "settled", undefined],
      ["DN-000001", "raised", undefined], ["DN-000002", "raised", undefined],
      ["GRT-000001", "acknowledged", undefined], ["GRT-000002", "settled", undefined],
    ]);
    const dn = notes.find((n) => n.number === "DN-000001")!;
    expect(acknowledgeReturn(dn, { user: { id: "f", name: "Farah", role: "finance" }, at: AT }).ok).toBe(true);
  });

  it("a sent note is stored with its place, and sending everything leaves no negative row", async () => {
    await ledgerRepo.append([opening(39.5), opening(0.5, { state: "ready", binId: "B1" })]);
    const rows = sendRows((await returnRepo.get(ID))!, [[FAB]], await ledger(), LOC, "co-in");
    expect((await send(rows)).ok).toBe(true);
    expect(balances(await ledger(), { skuId: FAB })).toEqual([]);
    expect(ReturnNoteSchema.parse(await returnRepo.get(ID)).sent).toEqual({ on: "2026-12-10", locationId: LOC });
  });
});

describe("sendReturnNow: ordered in metres, kept in kilos (E40.3)", () => {
  it.each([
    { name: "in full, 0.002 kg short of 21.739", kg: 21.737, metres: 100 },
    { name: "in part", kg: 10, metres: 46 },
  ])("a half-finished send ends as an unbroken one does: $name", async ({ kg, metres }) => {
    const { id: _, createdAt: _c, updatedAt: _u, ...like } = (await receiptRepo.get("rcp-000007"))!;
    const receipt = await receiptRepo.create({
      ...like, number: "GRN-009041", status: "posted", poId: "po-in-000206",
      lines: [{ poLineId: "edge-l1", materialId: FAB, uom: "m", qty: 300, qc: "passed", stock: { qty: 65.217, uom: "kg" } }],
    });
    const lines = [{ ...line(100), poLineId: "edge-l1" }];
    for (const id of [ID, "ret-grt-2"]) {
      await raise(lines, "po-in-000206", id);
      await returnRepo.update(id, { receiptId: receipt.id });
    }
    await ledgerRepo.append([opening(65.217)]);
    const whole = await send([row(kg)], ctx(), "ret-grt-2");
    if (!whole.ok) throw new Error(whole.error);

    vi.spyOn(returnRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(send([row(kg)])).rejects.toThrow("disk full");
    expect(await returnRepo.get(ID)).toMatchObject({ status: "raised", lines: [{ qty: 100 }] });
    // finished a day later, whatever is typed
    const done = await send([], ctx({ at: "2026-12-11T09:00:00.000Z" }));
    if (!done.ok) throw new Error(done.error);
    expect(done.patch.lines).toEqual([{ ...lines[0], qty: metres }]);
    expect([done.patch.status, done.patch.lines, done.patch.sent]).toEqual([whole.patch.status, whole.patch.lines, whole.patch.sent]);
    expect((await sends()).filter((m) => m.refId === ID).map((m) => m.qty)).toEqual([-kg]);
  });
});
