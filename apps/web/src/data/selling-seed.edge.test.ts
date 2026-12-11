// S3.1.2 edge (updated S3.2.3, S3.3.5, S3.3.4, S3.4.3): the selling movement seeds and the order domain against the real seed ledger.
import { balances, MovementSchema, validateMovementBatch, type Movement, type NewMovement } from "@enzi/domain/stock/ledger";
import { cancelLines, changeSize, reserve, WEB_LOCATION_ID, WEB_OWNER_ID } from "@enzi/domain/sales/order";
import { describe, expect, it } from "vitest";
import orderMoves from "./seed/selling/order-movements.json";
import orderSeed from "./seed/selling/orders.json";
import posMoves from "./seed/selling/pos-movements.json";
import posSales from "./seed/selling/pos-sales.json";
import returnMoves from "./seed/selling/return-movements.json";
import returnSeed from "./seed/selling/customer-returns.json";
import shippedMoves from "./seed/selling/shipped-movements.json";
import opening from "./seed/stock/movements.json";
import receiptMoves from "./seed/stock/receipt-movements.json";
import transferMoves from "./seed/stock/transfer-movements.json";
import historyMoves from "./seed/stock/sales-history-movements.json";
import putawayMoves from "./seed/warehouse/putaway-movements.json";

const AT = "2026-12-11T10:00:00.000Z";
const ctx = { at: AT, by: "edge" };
/** The store stamps seed records with createdAt/updatedAt when it loads them. */
const all = [...opening, ...transferMoves, ...receiptMoves, ...orderMoves, ...shippedMoves, ...posMoves, ...returnMoves, ...historyMoves].map((m) => ({
  ...m,
  createdAt: "t",
  updatedAt: "t",
})) as unknown as Movement[];
let n = 0;
const apply = (ledger: readonly Movement[], ms: readonly NewMovement[]) => [
  ...ledger,
  ...ms.map((m) => ({ ...m, id: `mv-edge-${++n}`, createdAt: AT, updatedAt: AT })),
];
const line = (skuId: string, qty: number) => ({ skuId, qty, unitPrice: 999, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 });
/** Ready co-in totals per SKU at Bhiwandi in the real seed. */
const readyBySku = () => {
  const m = new Map<string, number>();
  for (const r of balances(all, { locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "ready" })) m.set(r.skuId, (m.get(r.skuId) ?? 0) + r.qty);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

describe("edge: selling movement seeds", () => {
  it("the order seed is consistent (S3.2.3: every move parses and ties to a seeded order); the return seed (S3.4.1) holds 8 moves, each tied to a seeded return", () => {
    expect(orderMoves.length).toBeGreaterThan(0);
    const ids = new Set(orderSeed.map((o) => o.id));
    for (const m of orderMoves) {
      expect(MovementSchema.safeParse({ ...m, createdAt: "t", updatedAt: "t" }).success, m.id).toBe(true);
      expect([m.refType, ids.has(m.refId)], m.id).toEqual(["sales-order", true]);
    }
    expect(returnMoves).toHaveLength(8);
    const rets = new Set(returnSeed.map((r) => r.id));
    for (const m of returnMoves) {
      expect(MovementSchema.safeParse({ ...m, createdAt: "t", updatedAt: "t" }).success, m.id).toBe(true);
      expect([m.refType, rets.has(m.refId)], m.id).toEqual(["customer-return", true]);
    }
  });

  it("the pos seed is consistent (S3.3.5: every move parses, is a pos-sale out of the sale's store and ties to a seeded sale)", () => {
    expect(posMoves.length).toBeGreaterThan(0);
    const byNumber = new Map(posSales.map((s) => [s.number, s]));
    for (const m of posMoves) {
      expect(MovementSchema.safeParse({ ...m, createdAt: "t", updatedAt: "t" }).success, m.id).toBe(true);
      const sale = byNumber.get(m.refId);
      expect([m.refType, m.kind, sale?.storeId, m.at], m.id).toEqual(["pos-sale", "sale", m.locationId, sale?.at]);
      expect(m.qty).toBeLessThan(0);
    }
    for (const s of posSales) expect(posMoves.some((m) => m.refId === s.number), s.number).toBe(true);
    expect(new Set(posMoves.map((m) => m.id)).size).toBe(posMoves.length);
  });

  it("every seed movement still parses", () => {
    for (const m of all) expect(MovementSchema.safeParse(m).success, JSON.stringify(m)).toBe(true);
  });

  it("the seed ledger has no negative balance", () => {
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
  });

  it("the ledger repository seed has exactly opening + transfer + receipt + order + shipped (S3.3.4) + pos + sales-history moves (S3.4.3: 544 history moves) + putaway moves (S4.2.1)", async () => {
    const { ledgerRepo } = await import("@/src/modules/stock/ledger/data");
    const { total } = await ledgerRepo.list({ pageSize: 1_000_000 });
    expect(shippedMoves).toHaveLength(53);
    expect(historyMoves).toHaveLength(544);
    expect(total).toBe(opening.length + transferMoves.length + receiptMoves.length + orderMoves.length + shippedMoves.length + posMoves.length + returnMoves.length + historyMoves.length + putawayMoves.length);
    expect(putawayMoves.length).toBeGreaterThan(0);
  });
});

describe("edge: order steps on the real seed are never negative", () => {
  it("the seed has ready co-in stock at Bhiwandi to work with", () => {
    expect(readyBySku().length).toBeGreaterThan(1);
  });

  it("reserving more than every SKU holds passes the guard and keeps 2 back per SKU", () => {
    const skus = readyBySku().slice(0, 10);
    const lines = skus.map(([sku, qty]) => line(sku, Math.ceil(qty) + 5));
    const r = reserve({ id: "o-seed", lines }, all, ctx);
    if (!r.ok) throw new Error(r.error);
    expect(validateMovementBatch(all, r.movements)).toEqual([]);
    const after = apply(all, r.movements);
    for (const [sku, qty] of skus) {
      const left = balances(after, { skuId: sku, locationId: WEB_LOCATION_ID, ownerId: WEB_OWNER_ID, state: "ready" }).reduce((s, b) => s + b.qty, 0);
      expect(left).toBeCloseTo(Math.min(qty, 2), 3);
    }
  });

  it("reserve, change size, then cancel everything: each batch passes the guard and ends with nothing reserved", () => {
    const [[a], [b]] = readyBySku();
    const first = reserve({ id: "o-seed2", lines: [line(a, 1)] }, all, ctx);
    if (!first.ok) throw new Error(first.error);
    expect(validateMovementBatch(all, first.movements)).toEqual([]);
    const l1 = apply(all, first.movements);
    const swap = changeSize({ id: "o-seed2", lines: first.patch.lines }, 0, b, l1, ctx);
    if (!swap.ok) throw new Error(swap.error);
    expect(validateMovementBatch(l1, swap.movements)).toEqual([]);
    const l2 = apply(l1, swap.movements);
    const cancel = cancelLines({ id: "o-seed2", lines: swap.patch.lines }, [{ line: 0, qty: 1 }], l2, ctx);
    if (!cancel.ok) throw new Error(cancel.error);
    expect(validateMovementBatch(l2, cancel.movements)).toEqual([]);
    const l3 = apply(l2, cancel.movements);
    expect(balances(l3).filter((r) => r.negative)).toEqual([]);
    expect(balances(l3.filter((m) => m.refId === "o-seed2"))).toEqual([]);
  });
});
