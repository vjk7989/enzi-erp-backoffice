import { MovementSchema, balances, onHand, sellable, validateMovementBatch } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import companies from "./companies.json";
import locations from "./locations.json";
import movements from "./stock/movements.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const all = movements.map((m) => MovementSchema.parse({ ...m, ...stamp }));
const STYLES = ["pace-tee", "shift-hoodie", "flex-jogger", "base-layer", "drift-crew"];
const SKU = /^sku-(pace-tee|shift-hoodie|flex-jogger|base-layer|drift-crew)-([a-z]+)-(xs|s|m|l|xl|xxl)$/;
const ember = (size: string) => `sku-pace-tee-ember-${size}`;

describe("stock seed edges", () => {
  it("is non-empty and every row parses", () => {
    expect(all.length).toBeGreaterThan(0);
    expect(all.length).toBe(movements.length);
  });

  it("no balance is negative, at any grouping", () => {
    expect(balances(all).filter((r) => r.negative || r.qty < 0)).toEqual([]);
    for (const m of all) expect(Number.isInteger(m.qty) && m.qty > 0, m.id).toBe(true);
  });

  it("re-appending the seed as a batch onto nothing passes the batch check", () => {
    expect(validateMovementBatch([], movements as never)).toEqual([]);
  });

  it("every skuId matches sku-<style>-<colour>-<size> with an agreed style", () => {
    for (const m of all) expect(m.skuId, m.skuId).toMatch(SKU);
    const used = new Set(all.map((m) => SKU.exec(m.skuId)![1]));
    for (const s of used) expect(STYLES).toContain(s);
  });

  it("every locationId and ownerId exists in the seeds", () => {
    const locs = new Set(locations.map((l) => l.id));
    const cos = new Set(companies.map((c) => c.id));
    for (const m of all) {
      expect(locs.has(m.locationId), m.locationId).toBe(true);
      expect(cos.has(m.ownerId), m.ownerId).toBe(true);
    }
  });

  it("Console p3: Pace Tee Ember ready in India (ENZI India) by size XS 12, S 22, M 20, L 16, XL 13, XXL out", () => {
    const sizes = ["xs", "s", "m", "l", "xl", "xxl"];
    expect(sizes.map((s) => onHand(all, { skuId: ember(s), state: "ready", ownerId: "co-in" }))).toEqual([12, 22, 20, 16, 13, 0]);
  });

  it("Console p3: XXL is out at the warehouse and every store, in store and online", () => {
    for (const loc of ["loc-bhiwandi", ...new Set(all.map((m) => m.locationId).filter((l) => l.startsWith("loc-store-")))]) {
      expect(sellable(all, ember("xxl"), loc, { channel: "store" })).toBe(0);
      expect(sellable(all, ember("xxl"), loc, { channel: "online" })).toBe(0);
    }
  });

  it("Console p3: Hyderabad (Jubilee Hills) has no Pace Tee Ember ready", () => {
    const hyd = locations.find((l) => /Hyderabad/.test(l.name))!;
    expect(hyd).toBeDefined();
    const emberAll = all.filter((m) => m.skuId.startsWith("sku-pace-tee-ember-"));
    expect(onHand(emberAll, { locationId: hyd.id, state: "ready" })).toBe(0);
  });

  it("Console p3: 240 Pace Tee Ember arriving (on-the-way)", () => {
    const emberAll = all.filter((m) => m.skuId.startsWith("sku-pace-tee-ember-"));
    expect(onHand(emberAll, { state: "on-the-way" })).toBe(240);
  });

  it("covers the warehouse, 4 stores, on-the-way and awaiting inspection", () => {
    const locs = new Set(all.map((m) => m.locationId));
    expect(locs.has("loc-bhiwandi")).toBe(true);
    expect([...locs].filter((l) => l.startsWith("loc-store-")).length).toBe(4);
    const states = new Set(all.map((m) => m.state));
    expect(states.has("on-the-way")).toBe(true);
    expect(states.has("awaiting-inspection")).toBe(true);
  });
});
