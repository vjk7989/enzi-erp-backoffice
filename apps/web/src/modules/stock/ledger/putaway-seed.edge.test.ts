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

// S4.1.3 AC4: the putaway seed is registered (ADR-035 #10) and the seed ledger still validates.
// S4.2.1: the seed is now filled with paired bin-moves at Bhiwandi; place-level balances stay the same, only bins differ.
const AT = "2026-12-11T09:00:00.000Z";
const others = [...openingSeed, ...transferSeed, ...receiptSeed, ...orderSeed, ...shippedSeed, ...posSeed, ...returnSeed, ...historySeed] as never[];
const everything = async () => (await ledgerRepo.list({ pageSize: 1_000_000 })).items;
/** Balances summed over bins: per SKU × place × state × owner × lot, zero rows dropped. */
const placeLevel = (rows: { skuId: string; locationId: string; state: string; ownerId: string; lotId?: string; qty: number }[]) => {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = [r.skuId, r.locationId, r.state, r.ownerId, r.lotId ?? ""].join("|");
    m.set(k, (m.get(k) ?? 0) + r.qty);
  }
  return [...m.entries()].filter(([, q]) => Math.abs(q) > 1e-9).map(([k, q]) => [k, Math.round(q * 1000) / 1000] as const).sort((a, b) => a[0].localeCompare(b[0]));
};

beforeEach(() => resetAll());

describe("putaway seed in the ledger", () => {
  it("the putaway seed file is a non-empty array of paired, net-zero bin-moves at Bhiwandi", () => {
    expect(Array.isArray(putawaySeed)).toBe(true);
    expect(putawaySeed.length).toBeGreaterThan(0);
    type Row = { refId: string; kind: string; locationId: string; qty: number; binId?: string; skuId: string; state: string; ownerId: string; at: string };
    const byRef = new Map<string, Row[]>();
    for (const m of putawaySeed as Row[]) byRef.set(m.refId, [...(byRef.get(m.refId) ?? []), m]);
    for (const [refId, pair] of byRef) {
      expect(pair, refId).toHaveLength(2);
      const [out, into] = [...pair].sort((a, b) => a.qty - b.qty);
      expect([out.kind, into.kind, out.locationId, into.locationId], refId).toEqual(["bin-move", "bin-move", "loc-bhiwandi", "loc-bhiwandi"]);
      expect(out.qty + into.qty, refId).toBe(0);
      expect(out.binId, refId).toBeUndefined();
      expect(into.binId, refId).toBeTruthy();
      expect([into.skuId, into.state, into.ownerId, into.at], refId).toEqual([out.skuId, out.state, out.ownerId, out.at]);
    }
  });

  it("the repo holds exactly the other seeds plus the putaway seed", async () => {
    expect((await ledgerRepo.list({ pageSize: 1_000_000 })).total).toBe(others.length + putawaySeed.length);
  });

  it("every seed movement parses and no balance is negative", async () => {
    const all = await everything();
    for (const m of all) expect(MovementSchema.safeParse(m).success, m.id).toBe(true);
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
  });

  it("place-level balances of the repo equal those of the other seeds alone (only bins differ)", async () => {
    const stamped = others.map((m: Record<string, unknown>) => ({ ...m, createdAt: AT, updatedAt: AT }));
    expect(placeLevel(balances(await everything()))).toEqual(placeLevel(balances(stamped as never)));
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
