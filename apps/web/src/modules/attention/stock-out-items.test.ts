import type { Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-11";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const priya: Person = { id: "u-p", name: "Priya", role: "store", locationId: "loc-bandra" };
const rajesh: Person = { id: "u-r", name: "Rajesh", role: "warehouse" };
const finance: Person = { id: "u-fi", name: "Farah", role: "finance" };
const users = [founder, priya, rajesh, finance];
const mv = (o: Partial<Movement>): Movement => ({ id: "m", at: "2026-12-01T10:00:00.000Z", skuId: "a", locationId: "loc-bandra", state: "ready", ownerId: "co", qty: 1, kind: "opening", by: "t", createdAt: "t", updatedAt: "t", ...o });
const stores = [{ id: "loc-bandra", name: "Bandra" }, { id: "loc-khan", name: "Khan Market" }];
const items = (movements: Movement[], user: Person) =>
  buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "", materialName: () => "", stock: { movements, stores, activeSkuIds: ["a", "b"] } } as AttentionData, user, TODAY);

const out = [mv({ qty: 2 }), mv({ qty: -2, kind: "adjustment" }), mv({ skuId: "b", qty: 1 }), mv({ skuId: "b", qty: -1, kind: "adjustment" }), mv({ skuId: "b", locationId: "loc-khan", qty: 4 })];

describe("stock-out item", () => {
  it("is one item per store, 'N SKUs out at <store>', due tomorrow, owned by that store's manager", () => {
    const all = items(out, founder);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ kind: "stock-out", title: "2 SKUs out at Bandra", ownerId: "u-p", dueAt: "2026-12-12" });
    expect(itemsFor(all, priya)).toHaveLength(1);
    expect(itemsFor(all, finance)).toEqual([]);
  });
  it("says 1 SKU, and falls back to the warehouse when the store has no manager", () => {
    const one = items([mv({ qty: 2 }), mv({ qty: -2, kind: "adjustment" })], founder)[0];
    expect(one.title).toBe("1 SKU out at Bandra");
    const khan = buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "", materialName: () => "", stock: { movements: [mv({ locationId: "loc-khan", qty: 1 }), mv({ locationId: "loc-khan", qty: -1 })], stores, activeSkuIds: ["a"] } } as AttentionData, founder, TODAY);
    expect(khan[0].ownerId).toBe("u-r");
  });
  it("goes to the founder when the store has no manager and there is no warehouse user", () => {
    const only = [founder, finance];
    const a = buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users: only, supplierName: () => "", materialName: () => "", stock: { movements: [mv({ qty: 1 }), mv({ qty: -1 })], stores, activeSkuIds: ["a"] } } as AttentionData, founder, TODAY);
    expect(a[0].ownerId).toBe("u-f");
  });
  it("is absent when nothing is out or no stock data is given", () => {
    expect(items([mv({ qty: 2 })], founder)).toEqual([]);
    expect(buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], users, supplierName: () => "", materialName: () => "" } as AttentionData, founder, TODAY)).toEqual([]);
  });
});
