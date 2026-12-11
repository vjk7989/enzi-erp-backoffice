import { MovementSchema, balances, validateMovementBatch } from "@enzi/domain/stock/ledger";
import { putawayQueue } from "@enzi/domain/warehouse/putaway";
import { describe, expect, it } from "vitest";
import locations from "./locations.json";
import orderSeed from "./selling/order-movements.json";
import posSeed from "./selling/pos-movements.json";
import returnSeed from "./selling/return-movements.json";
import shippedSeed from "./selling/shipped-movements.json";
import openingSeed from "./stock/movements.json";
import historySeed from "./stock/sales-history-movements.json";
import receiptSeed from "./stock/receipt-movements.json";
import transferSeed from "./stock/transfer-movements.json";
import putawaySeed from "./warehouse/putaway-movements.json";

const stamp = { createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:00:00.000Z" };
const others = [...openingSeed, ...transferSeed, ...receiptSeed, ...orderSeed, ...shippedSeed, ...posSeed, ...returnSeed, ...historySeed].map((m) => MovementSchema.parse({ ...m, ...stamp }));
const put = putawaySeed.map((m) => MovementSchema.parse({ ...m, ...stamp }));
const BH = "loc-bhiwandi";
const bhiwandi = locations.find((l) => l.id === BH)!;
const zoneKind = (bin?: string) => bhiwandi.zones!.find((z) => z.code === bhiwandi.bins!.find((b) => b.code === bin)?.zone)?.kind;

describe("putaway seed", () => {
  it("is paired bin-moves at Bhiwandi, after every other seed movement and not after today", () => {
    expect(put.length).toBeGreaterThan(0);
    expect(new Set([...others, ...put].map((m) => m.id)).size).toBe(others.length + put.length);
    const lastOther = others.map((m) => m.at).sort().at(-1)!;
    for (const m of put) {
      expect(m.kind).toBe("bin-move");
      expect(m.locationId).toBe(BH);
      expect(m.at > lastOther && m.at <= "2026-12-11T23:59:59.999Z", m.at).toBe(true);
    }
    expect(put.reduce((n, m) => n + m.qty, 0)).toBe(0);
  });

  it("leaves a valid ledger with no negative balance", () => {
    expect(validateMovementBatch(others, put)).toEqual([]);
    expect(balances([...others, ...put]).filter((r) => r.negative)).toEqual([]);
  });

  it("puts ready into storage bins and held/rejected into returns, and touches nothing else", () => {
    for (const m of put.filter((x) => x.qty > 0)) {
      expect(["ready", "held", "rejected"]).toContain(m.state);
      expect(zoneKind(m.binId)).toBe(m.state === "ready" ? "storage" : "returns");
    }
  });

  it("keeps 100-150 ready pieces unbinned and no held or rejected", () => {
    const queue = putawayQueue([...others, ...put], BH);
    expect(queue.every((r) => r.state === "ready")).toBe(true);
    const left = queue.reduce((n, r) => n + r.qty, 0);
    expect(left >= 100 && left <= 150, String(left)).toBe(true);
  });
});
