// S2.2.1 edges (plan Phase 2 Wave 2, benchmark P1-5, ADR-032): the pure stock-view helpers, from the diff + AC only.
import type { Location } from "@enzi/domain";
import { policy } from "@enzi/domain/policy";
import { balances, type BalanceRow, type NewMovement, type StockState } from "@enzi/domain/stock/ledger";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { describe, expect, it } from "vitest";
import locations from "@/src/data/seed/locations.json";
import movements from "@/src/data/seed/stock/movements.json";
import styles from "@/src/data/seed/stock/styles.json";
import {
  NOT_READY,
  PLACE_STATES,
  RUNNING_LOW,
  STATE_LABEL,
  accounting,
  availability,
  byState,
  isSellingPlace,
  notReady,
  placeChips,
  readyQty,
  sellableRows,
  sellingIds,
  sizeGrid,
  styleColours,
  whereItIs,
} from "./views";

const loc = (id: string, kind: string, name = id) => ({ id, kind, name }) as unknown as Location;
const W = loc("loc-w", "warehouse");
const S = loc("loc-s", "store");
const F = loc("loc-f", "factory");
const M = loc("loc-m", "mill");
const O = loc("loc-o", "office");
const ODD = loc("loc-odd", "pop-up"); // a kind the code has never heard of

const AT = "2026-12-10T09:00:00.000Z";
const mv = (over: Partial<NewMovement>): NewMovement => ({
  at: AT, skuId: "sku-a", locationId: "loc-w", state: "ready", ownerId: "co-in", qty: 1, kind: "opening", by: "t", ...over,
});
const rowsOf = (ms: NewMovement[]) => balances(ms) as BalanceRow[];

const style = (over: Partial<Style> = {}): Style =>
  ({
    id: "sty-x", code: "x", name: "X", category: "tops", gender: "unisex", season: "SS27",
    colours: [{ code: "red", name: "Red", swatch: "#f00" }], sizes: ["S", "M"], mrp: 100, cost: 50, hsn: "6109",
    status: "active", createdAt: AT, updatedAt: AT, ...over,
  }) as Style;

describe("which places count (accepted spec: ready-to-sell views count warehouses and stores only)", () => {
  it.each([
    [W, true],
    [S, true],
    [F, false],
    [M, false],
    [O, false],
    [ODD, false],
  ])("%o is a selling place: %s", (l, sells) => {
    expect(isSellingPlace(l)).toBe(sells);
  });

  it("an empty list of places gives no selling ids", () => {
    expect(sellingIds([])).toEqual([]);
  });

  it("the seed: warehouse + 4 stores sell; factories, mills and offices do not", () => {
    expect(sellingIds(locations as unknown as Location[]).sort()).toEqual(
      ["loc-bhiwandi", "loc-store-bandra", "loc-store-indira", "loc-store-jubilee", "loc-store-khan"].sort(),
    );
  });

  it("readyQty over no places is 0 even with stock", () => {
    expect(readyQty(rowsOf([mv({ qty: 9 })]), "sku-a", [])).toBe(0);
  });

  it("readyQty ignores factory ready stock when only selling places are passed", () => {
    const rows = rowsOf([mv({ qty: 4 }), mv({ locationId: "loc-f", qty: 50 })]);
    expect(readyQty(rows, "sku-a", sellingIds([W, F]))).toBe(4);
  });
});

describe("running low (RUNNING_LOW = 15, temporary until S2.3.1)", () => {
  const st = style({ sizes: ["S"] });
  const row = styleColours([st])[0];
  const flagAt = (qty: number) =>
    sizeGrid(qty === 0 ? [] : rowsOf([mv({ skuId: row.skus[0].id, qty })]), row, ["loc-w"])[0].flag;

  it("is 15", () => expect(RUNNING_LOW).toBe(15));
  it.each([
    [0, "out"],
    [1, "low"],
    [14, "low"],
    [15, "low"],
    [16, "ok"],
    [100, "ok"],
  ])("ready %i → %s", (qty, flag) => {
    expect(flagAt(qty)).toBe(flag);
  });

  it("a negative ready balance (bad data) is Out, not low", () => {
    expect(flagAt(-3)).toBe("out");
  });

  it("is per size: each size is flagged on its own", () => {
    const two = styleColours([style({ sizes: ["S", "M"] })])[0];
    const g = sizeGrid(rowsOf([mv({ skuId: two.skus[0].id, qty: 30 })]), two, ["loc-w"]);
    expect(g.map((x) => [x.sku.size, x.qty, x.flag])).toEqual([["S", 30, "ok"], ["M", 0, "out"]]);
  });

  it("factory-only ready stock shows Out on the grid", () => {
    const g = sizeGrid(rowsOf([mv({ skuId: row.skus[0].id, locationId: "loc-f", qty: 40 })]), row, sellingIds([W, S, F]));
    expect(g[0]).toMatchObject({ qty: 0, flag: "out" });
  });
});

describe("styles with no SKUs, or discontinued", () => {
  it("a style with no colours makes no rows", () => {
    expect(styleColours([style({ colours: [] })])).toEqual([]);
  });

  it("a style with no sizes gives a colour row with no SKUs and an empty grid", () => {
    const rows = styleColours([style({ sizes: [] })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].skus).toEqual([]);
    expect(sizeGrid([], rows[0], ["loc-w"])).toEqual([]);
  });

  it("no styles → no rows", () => expect(styleColours([])).toEqual([]));

  it("keys are style/colour, in style order then colour order", () => {
    const rows = styleColours([style({ id: "b", colours: [{ code: "z", name: "Z", swatch: "#000" }, { code: "a", name: "A", swatch: "#fff" }] as never }), style({ id: "a" })]);
    expect(rows.map((r) => r.key)).toEqual(["b/z", "b/a", "a/red"]);
  });

  it("a discontinued style still appears (records what the code does: no status filter)", () => {
    expect(styleColours([style({ status: "discontinued" })])).toHaveLength(1);
    const seedRows = styleColours(styles as unknown as Style[]);
    expect(seedRows.some((r) => r.style.status === "discontinued")).toBe(true);
  });
});

describe("placeChips and notReady", () => {
  it("one chip per place given, zero when nothing is ready there; other states do not count", () => {
    const rows = rowsOf([mv({ qty: 3 }), mv({ locationId: "loc-s", state: "held", qty: 5 })]);
    expect(placeChips(rows, ["sku-a"], [W, S]).map((p) => [p.place.id, p.qty])).toEqual([["loc-w", 3], ["loc-s", 0]]);
  });

  it("sums several SKUs; no SKUs → 0 everywhere", () => {
    const rows = rowsOf([mv({ qty: 3 }), mv({ skuId: "sku-b", qty: 4 })]);
    expect(placeChips(rows, ["sku-a", "sku-b"], [W])[0].qty).toBe(7);
    expect(placeChips(rows, [], [W])[0].qty).toBe(0);
  });

  it("not ready lists exactly on the way, awaiting inspection, held, rejected, rework, in that order, over EVERY place", () => {
    expect([...NOT_READY]).toEqual(["on-the-way", "awaiting-inspection", "held", "rejected", "rework"]);
    const rows = rowsOf([
      mv({ locationId: "loc-f", state: "held", qty: 2 }),
      mv({ locationId: "loc-w", state: "held", qty: 1 }),
      mv({ state: "rejected", qty: 4 }),
      mv({ state: "reserved", qty: 9 }),
    ]);
    expect(notReady(rows, "sku-a")).toEqual([
      { state: "on-the-way", qty: 0 },
      { state: "awaiting-inspection", qty: 0 },
      { state: "held", qty: 3 },
      { state: "rejected", qty: 4 },
      { state: "rework", qty: 0 },
    ]);
  });
});

describe("where it is", () => {
  const skus = skusOf(style());
  const [s1, s2] = skus;

  it("sums bins, lots and owners into one SKU x place x state line", () => {
    const rows = rowsOf([
      mv({ skuId: s1.id, binId: "A1", qty: 2 }),
      mv({ skuId: s1.id, binId: "B2", lotId: "L1", qty: 3 }),
      mv({ skuId: s1.id, ownerId: "co-sg", qty: 5 }),
    ]);
    expect(whereItIs(rows, skus, {})).toEqual([{ skuId: s1.id, locationId: "loc-w", state: "ready", qty: 10 }]);
  });

  it("lines that net to zero across owners disappear; negative lines stay", () => {
    const rows = [
      { skuId: s1.id, locationId: "loc-w", state: "ready", ownerId: "co-in", qty: 4, negative: false },
      { skuId: s1.id, locationId: "loc-w", state: "ready", ownerId: "co-sg", qty: -4, negative: true },
      { skuId: s2.id, locationId: "loc-w", state: "held", ownerId: "co-in", qty: -2, negative: true },
    ] as BalanceRow[];
    expect(whereItIs(rows, skus, {})).toEqual([{ skuId: s2.id, locationId: "loc-w", state: "held", qty: -2 }]);
  });

  it("each filter alone and all three together", () => {
    const rows = rowsOf([
      mv({ skuId: s1.id, qty: 1 }),
      mv({ skuId: s1.id, locationId: "loc-s", qty: 2 }),
      mv({ skuId: s2.id, state: "held", qty: 3 }),
      mv({ skuId: "sku-other-red-s", qty: 4 }),
    ]);
    expect(whereItIs(rows, skus, { locationId: "loc-s" }).map((r) => r.qty)).toEqual([2]);
    expect(whereItIs(rows, skus, { state: "held" }).map((r) => r.qty)).toEqual([3]);
    expect(whereItIs(rows, skus, { styleId: "sty-x" }).map((r) => r.qty).sort()).toEqual([1, 2, 3]);
    expect(whereItIs(rows, skus, { locationId: "loc-w", state: "ready", styleId: "sty-x" }).map((r) => r.qty)).toEqual([1]);
    expect(whereItIs(rows, skus, { locationId: "loc-nowhere" })).toEqual([]);
  });

  it("a SKU outside the catalogue shows without a style filter and drops out with one", () => {
    const rows = rowsOf([mv({ skuId: "sku-ghost-red-s", qty: 4 })]);
    expect(whereItIs(rows, skus, {})).toHaveLength(1);
    expect(whereItIs(rows, skus, { styleId: "sty-x" })).toEqual([]);
  });

  it("empty ledger → no lines", () => expect(whereItIs([], skus, {})).toEqual([]));
});

describe("by state", () => {
  it("has every state, zeros included, and an empty ledger is all zeros", () => {
    const z = byState([]);
    expect(Object.keys(z).sort()).toEqual(Object.keys(STATE_LABEL).sort());
    expect(Object.values(z).every((n) => n === 0)).toBe(true);
  });

  it("counts factories too (Where it is, By state and Accounting use every place)", () => {
    const rows = rowsOf([mv({ locationId: "loc-f", qty: 7 }), mv({ qty: 1 })]);
    expect(byState(rows).ready).toBe(8);
    expect(byState(rows, "loc-f").ready).toBe(7);
    expect(byState(rows, "loc-unknown").ready).toBe(0);
  });

  it("the seed: All places equals the sum of every place, for every state", () => {
    const rows = balances(movements as never) as BalanceRow[];
    const all = byState(rows);
    for (const s of Object.keys(STATE_LABEL) as StockState[]) {
      expect(locations.reduce((n, l) => n + byState(rows, l.id)[s], 0), s).toBe(all[s]);
    }
  });
});

describe("what can be sold: the buffer edge (2 by default)", () => {
  const sku = skusOf(style({ sizes: ["S"] }))[0];
  const at = (ready: number) => sellableRows(ready === 0 ? [] : rowsOf([mv({ skuId: sku.id, qty: ready })]), [sku], ["loc-w"]);

  it("buffer is 2", () => expect(policy("selling.onlineBuffer")).toBe(2));
  it("ready 0 → no line", () => expect(at(0)).toEqual([]));
  it.each([
    [1, 1, 0],
    [2, 2, 0],
    [3, 3, 1],
    [4, 4, 2],
  ])("ready %i → store %i, online %i", (ready, store, online) => {
    expect(at(ready)).toEqual([{ sku, locationId: "loc-w", ready, store, online }]);
  });

  it("negative ready (bad data) → no line", () => expect(at(-5)).toEqual([]));

  it("only held, rejected or on-the-way stock → nothing to sell", () => {
    const rows = rowsOf(["held", "rejected", "on-the-way", "reserved"].map((state) => mv({ skuId: sku.id, state: state as StockState, qty: 9 })));
    expect(sellableRows(rows, [sku], ["loc-w"])).toEqual([]);
  });

  it("no places or no SKUs → no lines", () => {
    const rows = rowsOf([mv({ skuId: sku.id, qty: 9 })]);
    expect(sellableRows(rows, [sku], [])).toEqual([]);
    expect(sellableRows(rows, [], ["loc-w"])).toEqual([]);
  });

  it("two owners' ready stock at one place add up into one line", () => {
    const rows = rowsOf([mv({ skuId: sku.id, qty: 1 }), mv({ skuId: sku.id, ownerId: "co-sg", qty: 2 })]);
    expect(sellableRows(rows, [sku], ["loc-w"])).toEqual([{ sku, locationId: "loc-w", ready: 3, store: 3, online: 1 }]);
  });
});

describe("accounting (every place, by place and by owner)", () => {
  const st = style({ cost: 50 });
  const skus = skusOf(st);
  const [s1] = skus;

  it("empty ledger → zero totals and empty maps", () => {
    const a = accounting([], skus, [st]);
    expect(a.total).toEqual({ qty: 0, value: 0 });
    expect(a.byLocation.size).toBe(0);
    expect(a.byOwner.size).toBe(0);
  });

  it("two owners at one place: one place line, two owner lines, totals agree", () => {
    const rows = rowsOf([mv({ skuId: s1.id, qty: 3 }), mv({ skuId: s1.id, ownerId: "co-sg", qty: 5 }), mv({ skuId: s1.id, locationId: "loc-f", ownerId: "co-sg", qty: 2 })]);
    const a = accounting(rows, skus, [st]);
    expect(a.byLocation.get("loc-w")).toEqual({ qty: 8, value: 400 });
    expect(a.byLocation.get("loc-f")).toEqual({ qty: 2, value: 100 });
    expect(a.byOwner.get("co-in")).toEqual({ qty: 3, value: 150 });
    expect(a.byOwner.get("co-sg")).toEqual({ qty: 7, value: 350 });
    expect(a.total).toEqual({ qty: 10, value: 500 });
  });

  it("counts every state, not just ready", () => {
    const rows = rowsOf((["on-the-way", "held", "rejected", "rework", "reserved", "awaiting-inspection"] as StockState[]).map((state) => mv({ skuId: s1.id, state, qty: 1 })));
    expect(accounting(rows, skus, [st]).total).toEqual({ qty: 6, value: 300 });
  });

  it("a cost of 0 gives value 0 but still counts pieces", () => {
    const zero = style({ cost: 0 });
    const a = accounting(rowsOf([mv({ skuId: s1.id, qty: 4 })]), skusOf(zero), [zero]);
    expect(a.total).toEqual({ qty: 4, value: 0 });
  });

  it("a missing cost (style unknown, or SKU outside the catalogue) is valued at 0, never NaN", () => {
    const rows = rowsOf([mv({ skuId: s1.id, qty: 4 }), mv({ skuId: "sku-ghost-red-s", qty: 2 })]);
    const noStyle = accounting(rows, skus, []);
    expect(noStyle.total).toEqual({ qty: 6, value: 0 });
    const known = accounting(rows, skus, [st]);
    expect(known.total).toEqual({ qty: 6, value: 200 });
    expect(Number.isNaN(known.byOwner.get("co-in")!.value)).toBe(false);
    const undefCost = accounting(rows, skus, [{ ...st, cost: undefined } as unknown as Style]);
    expect(undefCost.total.value).toBe(0);
  });

  it("negative rows subtract (bad data is not hidden)", () => {
    const rows = [
      { skuId: s1.id, locationId: "loc-w", state: "ready", ownerId: "co-in", qty: -2, negative: true },
    ] as BalanceRow[];
    expect(accounting(rows, skus, [st]).total).toEqual({ qty: -2, value: -100 });
  });
});

describe("availability: the 'Why N and not M' card", () => {
  const sku = "sku-a";
  const places = [W, S, F, ODD];

  it("no stock anywhere → no place rows, 0 and 0", () => {
    expect(availability([], sku, places)).toEqual({ places: [], sellable: 0, onHand: 0 });
  });

  it("no places at all → empty card", () => {
    expect(availability(rowsOf([mv({ qty: 5 })]), sku, [])).toEqual({ places: [], sellable: 0, onHand: 0 });
  });

  it("a SKU with only on-the-way stock: shows the place, nothing sellable, buffer 0", () => {
    const a = availability(rowsOf([mv({ state: "on-the-way", qty: 30 })]), sku, places);
    expect(a.places).toHaveLength(1);
    expect(a.places[0]).toMatchObject({ selling: true, buffer: 0, sellable: 0 });
    expect(a.places[0].counts["on-the-way"]).toBe(30);
    expect(a).toMatchObject({ sellable: 0, onHand: 30 });
  });

  it.each(["held", "rejected"] as StockState[])("a SKU with only %s stock: nothing sellable, the count is on hand", (state) => {
    const a = availability(rowsOf([mv({ state, qty: 7 })]), sku, places);
    expect(a.places[0].counts[state]).toBe(7);
    expect(a).toMatchObject({ sellable: 0, onHand: 7 });
  });

  it.each([
    [1, 1, 0],
    [2, 2, 0],
    [3, 2, 1],
    [10, 2, 8],
  ])("ready %i at a selling place → buffer %i, sellable %i (ready − buffer = sellable)", (ready, buffer, sell) => {
    const a = availability(rowsOf([mv({ qty: ready })]), sku, places);
    expect(a.places[0]).toMatchObject({ buffer, sellable: sell });
    expect(a.places[0].counts.ready - a.places[0].buffer).toBe(a.places[0].sellable);
  });

  it("ready 0 but held stock at the place → buffer 0, sellable 0", () => {
    const a = availability(rowsOf([mv({ state: "held", qty: 4 })]), sku, places);
    expect(a.places[0]).toMatchObject({ buffer: 0, sellable: 0 });
    expect(a.places[0].counts.ready).toBe(0);
  });

  it.each([F, M, O, ODD])("non-selling place %o: buffer 0 and sellable 0 even with lots ready", (l) => {
    const a = availability(rowsOf([mv({ locationId: l.id, qty: 50 })]), sku, [l]);
    expect(a.places[0]).toMatchObject({ selling: false, buffer: 0, sellable: 0 });
    expect(a).toMatchObject({ sellable: 0, onHand: 50 });
  });

  it("stock at a place not in the location list is left out of the card", () => {
    const a = availability(rowsOf([mv({ locationId: "loc-ghost", qty: 9 })]), sku, places);
    expect(a).toEqual({ places: [], sellable: 0, onHand: 0 });
  });

  it("reversals netting to 0 remove the place from the card", () => {
    const a = availability(rowsOf([mv({ qty: 5 }), mv({ qty: -5, kind: "reversal" }), mv({ locationId: "loc-s", qty: 3 })]), sku, places);
    expect(a.places.map((p) => p.place.id)).toEqual(["loc-s"]);
    expect(a).toMatchObject({ sellable: 1, onHand: 3 });
  });

  it("a negative ready history (bad data): the place shows, buffer 0, sellable 0, on hand goes negative", () => {
    const rows = [{ skuId: sku, locationId: "loc-w", state: "ready", ownerId: "co-in", qty: -3, negative: true }] as BalanceRow[];
    const a = availability(rows, sku, places);
    expect(a.places[0]).toMatchObject({ buffer: 0, sellable: 0 });
    expect(a.places[0].counts.ready).toBe(-3);
    expect(a).toMatchObject({ sellable: 0, onHand: -3 });
  });

  it("two owners at one place are summed in the card", () => {
    const a = availability(rowsOf([mv({ qty: 1 }), mv({ ownerId: "co-sg", qty: 2 })]), sku, places);
    expect(a.places[0]).toMatchObject({ buffer: 2, sellable: 1 });
    expect(a.places[0].counts.ready).toBe(3);
  });

  it("places keep the order of the location list and columns are the 7 states in the card order", () => {
    expect([...PLACE_STATES]).toEqual(["ready", "reserved", "held", "awaiting-inspection", "rejected", "rework", "on-the-way"]);
    const a = availability(rowsOf([mv({ locationId: "loc-f", qty: 1 }), mv({ locationId: "loc-s", qty: 1 }), mv({ qty: 1 })]), sku, places);
    expect(a.places.map((p) => p.place.id)).toEqual(["loc-w", "loc-s", "loc-f"]);
  });

  it("reserved stock is on hand but never sellable (ready is already net of reserved)", () => {
    const a = availability(rowsOf([mv({ qty: 5 }), mv({ state: "reserved", qty: 3 })]), sku, places);
    expect(a).toMatchObject({ sellable: 3, onHand: 8 });
  });

  it("seed Pace Tee Ember XS: Why 5 and not 82 (factory ready counts in on hand, not in sellable)", () => {
    const rows = balances(movements as never) as BalanceRow[];
    const a = availability(rows, "sku-pace-tee-ember-xs", locations as unknown as Location[]);
    expect(a).toMatchObject({ sellable: 5, onHand: 82 });
    expect(a.places.find((p) => p.place.id === "loc-store-jubilee")).toBeUndefined();
  });

  it("an unknown or empty SKU id gives an empty card", () => {
    const rows = balances(movements as never) as BalanceRow[];
    for (const id of ["", "sku-nope", " sku-pace-tee-ember-xs ", "SKU-PACE-TEE-EMBER-XS"]) {
      expect(availability(rows, id, locations as unknown as Location[]), JSON.stringify(id)).toEqual({ places: [], sellable: 0, onHand: 0 });
    }
  });
});
