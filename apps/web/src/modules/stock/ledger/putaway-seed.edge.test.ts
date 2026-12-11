import { MovementSchema, balances, binMove, validateMovementBatch } from "@enzi/domain/stock/ledger";
import { beforeEach, describe, expect, it } from "vitest";
import { resetAll } from "@/src/data/local-store";
import orderSeed from "@/src/data/seed/selling/order-movements.json";
import shippedSeed from "@/src/data/seed/selling/shipped-movements.json";
import posSeed from "@/src/data/seed/selling/pos-movements.json";
import returnSeed from "@/src/data/seed/selling/return-movements.json";
import openingSeed from "@/src/data/seed/stock/movements.json";
import historySeed from "@/src/data/seed/stock/sales-history-movements.json";
import receiptSeed from "@/src/data/seed/stock/receipt-movements.json";
import transferSeed from "@/src/data/seed/stock/transfer-movements.json";
import putawaySeed from "@/src/data/seed/warehouse/putaway-movements.json";
import { ledgerRepo } from "./data";

// S4.1.3 AC4: the empty putaway seed is registered (ADR-035 #10) and the seed ledger still validates with balances unchanged.
const AT = "2026-12-11T09:00:00.000Z";
const others = [...openingSeed, ...transferSeed, ...receiptSeed, ...orderSeed, ...shippedSeed, ...posSeed, ...returnSeed, ...historySeed] as never[];
const everything = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
const sortKey = (r: { skuId: string; locationId: string; binId?: string; state: string; ownerId: string }) =>
  [r.skuId, r.locationId, r.binId ?? "", r.state, r.ownerId].join("|");

beforeEach(() => resetAll());

describe("putaway seed in the ledger", () => {
  it("the putaway seed file is an empty array", () => {
    expect(Array.isArray(putawaySeed)).toBe(true);
    expect(putawaySeed).toHaveLength(0);
  });

  it("the repo holds exactly the other seeds: the empty putaway seed adds no row", async () => {
    expect((await ledgerRepo.list({ pageSize: 1_000_000 })).total).toBe(others.length);
  });

  it("every seed movement parses and no balance is negative", async () => {
    const all = await everything();
    for (const m of all) expect(MovementSchema.safeParse(m).success, m.id).toBe(true);
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
  });

  it("balances of the repo equal balances of the other seeds alone", async () => {
    const stamped = others.map((m: Record<string, unknown>) => ({ ...m, createdAt: AT, updatedAt: AT }));
    const a = balances(await everything()).sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
    const b = balances(stamped as never).sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
    expect(a).toEqual(b);
  });

  it("the seed passes the batch check as a whole", () => {
    expect(validateMovementBatch([], others)).toEqual([]);
  });

  it("a putaway of unbinned seed stock is accepted by the repo; one piece more is refused and writes nothing", async () => {
    const all = await everything();
    const row = balances(all).find((r) => r.binId === undefined && r.state === "ready" && !r.lotId && r.qty >= 1 && Number.isInteger(r.qty));
    if (!row) throw new Error("no unbinned ready seed stock");
    const before = all.length;
    const common = { skuId: row.skuId, locationId: row.locationId, ownerId: row.ownerId, state: row.state, at: AT, by: "t", refType: "putaway", toBin: "EDGE-BIN" };
    await expect(ledgerRepo.append(binMove({ ...common, qty: row.qty + 1, refId: "pa-over" }))).rejects.toThrow();
    expect((await everything()).length).toBe(before);
    const written = await ledgerRepo.append(binMove({ ...common, qty: row.qty, refId: "pa-ok" }));
    expect(written.map((m) => [m.binId, m.qty])).toEqual([[undefined, -row.qty], ["EDGE-BIN", row.qty]]);
    const after = balances(await everything(), { skuId: row.skuId, locationId: row.locationId, ownerId: row.ownerId, state: "ready" });
    expect(after.find((r) => r.binId === undefined && !r.lotId)).toBeUndefined();
  });
});
