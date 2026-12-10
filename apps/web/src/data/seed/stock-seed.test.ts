import { MovementSchema, balances, onHand } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import companies from "./companies.json";
import locations from "./locations.json";
import movements from "./stock/movements.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const all = movements.map((m) => MovementSchema.parse({ ...m, ...stamp }));
const sizes = ["xs", "s", "m", "l", "xl", "xxl"];
const sku = (size: string) => `sku-pace-tee-ember-${size}`;

describe("stock movements seed", () => {
  it("is valid, unique, dated 2026-11-15..2026-12-09, and references real companies and locations", () => {
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    for (const m of all) {
      expect(m.kind).toBe("opening");
      expect(m.at.slice(0, 10) >= "2026-11-15" && m.at.slice(0, 10) <= "2026-12-09", m.at).toBe(true);
      expect(locations.map((l) => l.id)).toContain(m.locationId);
      expect(companies.map((c) => c.id)).toContain(m.ownerId);
      expect(m.skuId).toMatch(/^sku-(pace-tee|shift-hoodie|flex-jogger|base-layer|drift-crew)-[a-z]+-(xs|s|m|l|xl|xxl)$/);
    }
  });

  it("has no negative balance", () => {
    expect(balances(all).filter((r) => r.negative)).toEqual([]);
  });

  it("keeps India stock with ENZI India and on-the-way and factory stock with ENZI Singapore", () => {
    const sg = all.filter((m) => m.ownerId === "co-sg");
    expect(sg.every((m) => m.state === "on-the-way" || m.locationId === "loc-kavya")).toBe(true);
    expect(all.filter((m) => m.ownerId === "co-in").every((m) => m.state !== "on-the-way" && m.locationId !== "loc-kavya")).toBe(true);
  });

  it("matches Console p3 for Pace Tee Ember", () => {
    const readyIn = (id: string) => onHand(all, { skuId: id, state: "ready", ownerId: "co-in" });
    expect(sizes.map((s) => readyIn(sku(s)))).toEqual([12, 22, 20, 16, 13, 0]);
    const ember = (f: object) => onHand(all.filter((m) => m.skuId.startsWith("sku-pace-tee-ember-")), f);
    const place = (id: string) => ember({ locationId: id, state: "ready" });
    expect([place("loc-bhiwandi"), place("loc-store-bandra"), place("loc-store-khan"), place("loc-store-indira"), place("loc-store-jubilee")]).toEqual([52, 15, 10, 6, 0]);
    expect(ember({ state: "awaiting-inspection" })).toBe(188);
    expect(ember({ state: "on-the-way" })).toBe(240);
    expect(ember({ locationId: "loc-kavya", state: "ready" })).toBe(172);
  });
});
