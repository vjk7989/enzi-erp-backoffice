import { policy } from "@enzi/domain/policy";
import { type BalanceRow } from "@enzi/domain/stock/ledger";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { balances } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import locations from "@/src/data/seed/locations.json";
import movements from "@/src/data/seed/stock/movements.json";
import styles from "@/src/data/seed/stock/styles.json";
import { accounting, availability, byState, sellableRows, sellingIds, sizeGrid, styleColours, whereItIs } from "./views";

const rows = balances(movements as never) as BalanceRow[];
const all = styles as unknown as Style[];
const locs = locations as never[];
const selling = sellingIds(locs);
const ember = styleColours(all).find((c) => c.key === "sty-pace-tee/ember")!;

describe("seed figures (Console p3)", () => {
  it("Pace Tee Ember ready pieces per size at selling places", () => {
    const grid = sizeGrid(rows, ember, selling);
    expect(grid.map((g) => [g.sku.size, g.qty])).toEqual([["XS", 12], ["S", 22], ["M", 20], ["L", 16], ["XL", 13], ["XXL", 0]]);
    expect(grid.find((g) => g.sku.size === "XXL")!.flag).toBe("out");
    expect(grid.find((g) => g.sku.size === "XS")!.flag).toBe("low");
    expect(grid.find((g) => g.sku.size === "S")!.flag).toBe("ok");
  });

  it("factory stock is not counted as ready to sell", () => {
    expect(selling).not.toContain("loc-kavya");
    expect(selling).toContain("loc-store-jubilee");
  });

  it("Hyderabad has no Pace Tee Ember", () => {
    const xs = ember.skus.map((s) => s.id);
    expect(xs.every((id) => rows.filter((r) => r.skuId === id && r.locationId === "loc-store-jubilee" && r.state === "ready").length === 0)).toBe(true);
  });
});

describe("views", () => {
  it("where it is filters by place, state and style", () => {
    const sku = "sku-pace-tee-ember-xs";
    const bhiwandi = whereItIs(rows, all.flatMap(skusOf), { locationId: "loc-bhiwandi", state: "ready", styleId: "sty-pace-tee" });
    expect(bhiwandi.find((r) => r.skuId === sku)?.qty).toBe(6);
    expect(bhiwandi.every((r) => r.locationId === "loc-bhiwandi" && r.state === "ready")).toBe(true);
    expect(whereItIs(rows, all.flatMap(skusOf), { styleId: "sty-shift-hoodie" }).every((r) => r.skuId.startsWith("sku-shift-hoodie"))).toBe(true);
  });

  it("by state totals equal the sum of the places", () => {
    const total = byState(rows);
    const sum = locs.reduce((n, l: { id: string }) => n + byState(rows, l.id).ready, 0);
    expect(total.ready).toBe(sum);
    expect(byState(rows, "loc-bhiwandi")["awaiting-inspection"]).toBeGreaterThan(0);
  });

  it("sellable keeps the online buffer back", () => {
    const list = sellableRows(rows, ember.skus, selling);
    const khanXS = list.find((r) => r.sku.size === "XS" && r.locationId === "loc-store-khan")!;
    expect(khanXS).toMatchObject({ ready: 2, store: 2, online: 0 });
    const bhiwandiXS = list.find((r) => r.sku.size === "XS" && r.locationId === "loc-bhiwandi")!;
    expect(bhiwandiXS).toMatchObject({ ready: 6, store: 6, online: 6 - policy("selling.onlineBuffer") });
    expect(list.some((r) => r.sku.size === "XXL")).toBe(false);
  });

  it("accounting multiplies pieces by style cost and adds up", () => {
    const acc = accounting(rows, all.flatMap(skusOf), all);
    expect(acc.total.qty).toBe(rows.reduce((n, r) => n + r.qty, 0));
    expect([...acc.byLocation.values()].reduce((n, v) => n + v.value, 0)).toBeCloseTo(acc.total.value);
    expect([...acc.byOwner.values()].reduce((n, v) => n + v.value, 0)).toBeCloseTo(acc.total.value);
    expect(acc.byOwner.has("co-sg")).toBe(true);
  });
});

describe("availability card arithmetic", () => {
  const a = availability(rows, "sku-pace-tee-ember-xs", locs);
  it("ready minus buffer is sellable at every selling place; the total adds up", () => {
    for (const p of a.places.filter((x) => x.selling)) expect(p.counts.ready - p.buffer).toBe(p.sellable);
    expect(a.sellable).toBe(a.places.reduce((n, p) => n + p.sellable, 0));
  });
  it("on hand counts every state at every place", () => {
    // 12 ready + 20 awaiting + 30 on the way at Bhiwandi/stores, plus 20 ready at the factory
    expect(a.onHand).toBe(12 + 20 + 30 + 20);
  });
  it("a factory place sells nothing", () => {
    const kavya = a.places.find((p) => p.place.id === "loc-kavya")!;
    expect(kavya).toMatchObject({ selling: false, sellable: 0, buffer: 0 });
  });
});
