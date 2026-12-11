import { ATTENTION_KINDS } from "@enzi/domain/activity";
import type { Movement } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import { buildAttention, itemsFor, type AttentionData, type Person } from "./engine";

const TODAY = "2026-12-11";
const founder: Person = { id: "u-f", name: "Sujith", role: "founder" };
const auditor: Person = { id: "u-a", name: "Anil", role: "auditor" };
const designer: Person = { id: "u-d", name: "Kabir", role: "designer" };
const priya: Person = { id: "u-p", name: "Priya", role: "store", locationId: "loc-bandra" };
const omar: Person = { id: "u-o", name: "Omar", role: "store", locationId: "loc-khan" };
const rajesh: Person = { id: "u-r", name: "Rajesh", role: "warehouse" };
const finance: Person = { id: "u-fi", name: "Farah", role: "finance" };

const mv = (o: Partial<Movement>): Movement => ({ id: "m", at: "2026-12-01T10:00:00.000Z", skuId: "a", locationId: "loc-bandra", state: "ready", ownerId: "co", qty: 1, kind: "opening", by: "t", createdAt: "t", updatedAt: "t", ...o });
/** In and fully out again: the SKU was held at the store and is now at 0 ready. */
const ranOut = (skuId: string, locationId = "loc-bandra") => [mv({ skuId, locationId, qty: 2 }), mv({ skuId, locationId, qty: -2, kind: "adjustment" })];

const STORES = [{ id: "loc-bandra", name: "Bandra" }, { id: "loc-khan", name: "Khan Market" }];
const build = (o: { movements: Movement[]; users?: Person[]; stores?: { id: string; name: string }[]; activeSkuIds?: string[] }, user: Person = founder) =>
  buildAttention(
    {
      pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], supplierName: () => "", materialName: () => "",
      users: o.users ?? [founder, auditor, designer, priya, rajesh, finance],
      stock: { movements: o.movements, stores: o.stores ?? STORES, activeSkuIds: o.activeSkuIds ?? ["a", "b", "c"] },
    } as AttentionData,
    user,
    TODAY,
  ).filter((i) => i.kind === "stock-out");

describe("stock-out kind", () => {
  it("is a known attention kind (Needs attention can filter by it)", () => {
    expect(ATTENTION_KINDS).toContain("stock-out");
  });
});

describe("stock-out item shape", () => {
  it("severity warning, due today + 1, deep link to the stock-outs report, id per store", () => {
    const [i] = build({ movements: ranOut("a") });
    expect(i).toMatchObject({ id: "stock-out-loc-bandra", severity: "warning", dueAt: "2026-12-12", recordHref: "/stock/reports?report=stock-outs" });
    expect(i.actions.every((a) => !("href" in a) || a.href === "/stock/reports?report=stock-outs")).toBe(true);
  });
  it("due date rolls over a month and a year end", () => {
    const at = (today: string) =>
      buildAttention({ pos: [], rfqs: [], samples: [], requisitions: [], contractItems: [], supplierName: () => "", materialName: () => "", users: [founder, priya], stock: { movements: ranOut("a"), stores: STORES, activeSkuIds: ["a"] } } as AttentionData, founder, today).find((i) => i.kind === "stock-out");
    expect(at("2026-12-31")?.dueAt).toBe("2027-01-01");
    expect(at("2027-02-28")?.dueAt).toBe("2027-03-01");
  });
});

describe("when there is no item", () => {
  it("a store with no movements at all", () => {
    expect(build({ movements: [mv({ locationId: "loc-elsewhere", qty: -1 })] })).toEqual([]);
    expect(build({ movements: [] })).toEqual([]);
  });
  it("a SKU of a discontinued style (left out of the active SKUs)", () => {
    expect(build({ movements: ranOut("z") })).toEqual([]);
  });
  it("no stores given", () => {
    expect(build({ movements: ranOut("a"), stores: [] })).toEqual([]);
  });
  it("stock is ready again after a receipt", () => {
    expect(build({ movements: [...ranOut("a"), mv({ qty: 1, kind: "transfer-in" })] })).toEqual([]);
  });
});

describe("when there is an item", () => {
  it("a store with only held stock is out", () => {
    expect(build({ movements: [mv({ qty: 3, state: "held" })] })[0].title).toBe("1 SKU out at Bandra");
  });
  it("a reversal back to 0 is out", () => {
    expect(build({ movements: [mv({ qty: 3 }), mv({ qty: -3, kind: "reversal" })] })[0].title).toBe("1 SKU out at Bandra");
  });
  it("many stores, many SKUs: one item per store with its own count; singular and plural", () => {
    const items = build({ movements: [...ranOut("a"), ...ranOut("b"), ...ranOut("c"), ...ranOut("a", "loc-khan")], users: [founder, priya, omar, rajesh] });
    expect(items.map((i) => i.title).sort()).toEqual(["1 SKU out at Khan Market", "3 SKUs out at Bandra"]);
    expect(items.find((i) => i.recordId === "loc-khan")?.ownerId).toBe("u-o");
    expect(items.find((i) => i.recordId === "loc-bandra")?.ownerId).toBe("u-p");
    expect(items[0].body).toMatch(/\b(1 SKU|3 SKUs)\b/);
  });
  it("a store that is not in the list is never flagged even with history", () => {
    expect(build({ movements: ranOut("a", "loc-closed") })).toEqual([]);
  });
});

describe("owner", () => {
  it("the store's manager, not another store's manager", () => {
    expect(build({ movements: ranOut("a", "loc-khan"), users: [founder, priya, rajesh] })[0].ownerId).toBe("u-r");
  });
  it("falls back to the warehouse user when the store has no manager", () => {
    expect(build({ movements: ranOut("a", "loc-khan") })[0].ownerId).toBe("u-r");
  });
  it("a store with no manager and no warehouse user still gives an item, owned by the founder (never empty)", () => {
    const items = build({ movements: ranOut("a", "loc-khan"), users: [founder, auditor, finance] });
    expect(items).toHaveLength(1);
    expect(items[0].ownerId).toBe("u-f");
    expect(itemsFor(items, founder)).toHaveLength(1);
    expect(itemsFor(items, auditor)).toHaveLength(1);
    expect(itemsFor(items, finance)).toEqual([]);
  });
});

describe("who sees it on Today", () => {
  const items = build({ movements: [...ranOut("a"), ...ranOut("a", "loc-khan")], users: [founder, auditor, designer, priya, omar, rajesh, finance] });
  it("the founder and the auditor see every store's item", () => {
    expect(itemsFor(items, founder)).toHaveLength(2);
    expect(itemsFor(items, auditor)).toHaveLength(2);
  });
  it("a store manager sees only their own store's item", () => {
    expect(itemsFor(items, priya).map((i) => i.recordId)).toEqual(["loc-bandra"]);
    expect(itemsFor(items, omar).map((i) => i.recordId)).toEqual(["loc-khan"]);
  });
  it("a designer and finance see none; the warehouse sees none when every store has a manager", () => {
    expect(itemsFor(items, designer)).toEqual([]);
    expect(itemsFor(items, finance)).toEqual([]);
    expect(itemsFor(items, rajesh)).toEqual([]);
  });
});
