// S3.4.3 edge cases: storeSales4w window boundaries (local days), fallback window, returns, non-stores, owners, ties, purity.
import { describe, expect, it } from "vitest";
import { storeSales4w, suggestions, type Sales4w, type StockLevel } from "./levels";
import type { Movement } from "./ledger";

const SA = "loc-store-a";
const SB = "loc-store-b";
const W = "loc-bhiwandi";
const SKU = "sku-pace-tee-ember-m";
const TODAY = "2026-12-11";

/** An ISO instant at a local wall-clock time, so the tests hold in any machine time zone. */
const local = (day: string, hh = 12, mm = 0) => {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(y!, mo! - 1, d!, hh, mm).toISOString();
};
type Ev = Pick<Movement, "skuId" | "locationId" | "kind" | "qty" | "at"> & { ownerId?: string };
const ev = (kind: Movement["kind"], locationId: string, qty: number, at: string, skuId = SKU): Ev => ({ kind, locationId, qty, at, skuId });
const sorted = (rows: Sales4w[]) => [...rows].sort((a, b) => `${a.locationId}|${a.skuId}`.localeCompare(`${b.locationId}|${b.skuId}`));

let n = 0;
const stock = (skuId: string, locationId: string, qty: number, ownerId = "co-in"): Movement =>
  ({ id: `m${n++}`, at: "2026-11-01T00:00:00.000Z", skuId, locationId, state: "ready", ownerId, qty, kind: "opening", by: "t", createdAt: "", updatedAt: "" }) as Movement;
const lv = (locationId: string, min = 4, max = 10, skuId = SKU): StockLevel => ({ id: `l-${locationId}-${skuId}`, skuId, locationId, min, max, createdAt: "", updatedAt: "" });
const served = (out: ReturnType<typeof suggestions>) => Object.fromEntries(out.map((s) => [s.locationId, s.qty]));

describe("storeSales4w window boundaries (local days)", () => {
  it("day 28 (today minus 27) at 00:01 local is in; day 29 at 23:59 local is out", () => {
    const out = storeSales4w([ev("sale", SA, -2, local("2026-11-14", 0, 1)), ev("sale", SA, -5, local("2026-11-13", 23, 59)), ev("sale", SA, -1, local(TODAY))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 3 }]);
  });

  it("day 28 at 00:00 local exactly is in", () => {
    expect(storeSales4w([ev("sale", SA, -2, local("2026-11-14", 0, 0))], TODAY)).toEqual([{ skuId: SKU, locationId: SA, units: 2 }]);
  });

  it("today at 23:59 local is in; tomorrow at 00:01 local is out", () => {
    const out = storeSales4w([ev("sale", SA, -4, local(TODAY, 23, 59)), ev("sale", SA, -9, local("2026-12-12", 0, 1))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 4 }]);
  });

  it("the window spans a month end (28 days ending 1 Dec start on 4 Nov)", () => {
    const out = storeSales4w([ev("sale", SA, -1, local("2026-11-04", 0, 1)), ev("sale", SA, -10, local("2026-11-03", 23, 59)), ev("sale", SA, -1, local("2026-12-01"))], "2026-12-01");
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 2 }]);
  });

  it("a today before every sale falls back to the 28 days ending at the latest (future) sale", () => {
    // Recorded behaviour: with no sale in [today-27, today] the spec's fallback applies even when the latest sale is after today.
    const out = storeSales4w([ev("sale", SA, -3, local("2027-01-20")), ev("sale", SB, -1, local("2026-12-24", 0, 1)), ev("sale", SB, -7, local("2026-12-23", 23, 59))], TODAY);
    expect(sorted(out)).toEqual([
      { skuId: SKU, locationId: SA, units: 3 },
      { skuId: SKU, locationId: SB, units: 1 },
    ]);
  });
});

describe("storeSales4w fallback window", () => {
  it("an old latest sale: day 28 before it is in, day 29 is out", () => {
    const latest = "2026-06-30";
    const out = storeSales4w([ev("sale", SA, -2, local(latest, 23, 59)), ev("sale", SA, -3, local("2026-06-03", 0, 1)), ev("sale", SA, -50, local("2026-06-02", 23, 59))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 5 }]);
  });

  it("the latest sale across all stores and SKUs sets the end, not each store's own latest", () => {
    const out = storeSales4w([ev("sale", SA, -1, local("2026-09-30")), ev("sale", SB, -6, local("2026-08-01")), ev("sale", SB, -2, local("2026-09-10"), "sku-other")], TODAY);
    expect(sorted(out)).toEqual([
      { skuId: SKU, locationId: SA, units: 1 },
      { skuId: "sku-other", locationId: SB, units: 2 },
    ]);
  });

  it("a return in today's window does not count as a sale: the window still falls back, and the return drops out", () => {
    // Recorded behaviour: only `sale` keeps the current window; a lone recent return is outside the fallback window.
    const out = storeSales4w([ev("sale", SA, -4, local("2026-09-30")), ev("sale-return", SA, 1, local(TODAY))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 4 }]);
  });

  it("one recent sale anywhere keeps today's window for every store", () => {
    const out = storeSales4w([ev("sale", SA, -1, local(TODAY)), ev("sale", SB, -8, local("2026-09-30"))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 1 }]);
  });

  it("a non-store sale does not stop the fallback (only store sales count)", () => {
    const out = storeSales4w([ev("sale", W, -5, local(TODAY)), ev("sale", SA, -2, local("2026-09-30"))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 2 }]);
  });
});

describe("storeSales4w returns", () => {
  it("a return larger than the sales gives a negative net", () => {
    const out = storeSales4w([ev("sale", SA, -1, local("2026-12-01")), ev("sale-return", SA, 3, local("2026-12-05"))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: -2 }]);
  });

  it("a negative net ranks below a store that sold nothing", () => {
    const sales4w = storeSales4w([ev("sale", SA, -1, local("2026-12-01")), ev("sale-return", SA, 3, local("2026-12-05")), ev("sale", "loc-store-z", -1, local("2026-12-01"), "sku-other")], TODAY);
    const out = suggestions([lv(SA), lv(SB)], [stock(SKU, W, 6)], sales4w, W, "co-in");
    expect(served(out)).toEqual({ [SB]: 6, [SA]: 0 });
  });

  it("sales and returns that cancel out leave a zero row", () => {
    const out = storeSales4w([ev("sale", SA, -2, local("2026-12-01")), ev("sale-return", SA, 2, local("2026-12-02"))], TODAY);
    expect(out).toEqual([{ skuId: SKU, locationId: SA, units: 0 }]);
  });
});

describe("storeSales4w places and kinds", () => {
  it.each(["loc-bhiwandi", "loc-factory-tiruppur", "loc-storeroom", "LOC-STORE-A", "x-loc-store-a", "loc-store"])("ignores a sale at %s", (place) => {
    expect(storeSales4w([ev("sale", place, -5, local("2026-12-01"))], TODAY)).toEqual([]);
  });

  it.each(["opening", "transfer-out", "adjustment", "receipt"] as const)("ignores a %s at a store", (kind) => {
    expect(storeSales4w([ev(kind as Movement["kind"], SA, -5, local("2026-12-01"))], TODAY)).toEqual([]);
  });

  it("sums every owner into one row per store and SKU", () => {
    const rows = [{ ...ev("sale", SA, -2, local("2026-12-01")), ownerId: "co-in" }, { ...ev("sale", SA, -3, local("2026-12-02")), ownerId: "co-sg" }];
    expect(storeSales4w(rows, TODAY)).toEqual([{ skuId: SKU, locationId: SA, units: 5 }]);
  });

  it("empty input gives nothing", () => {
    expect(storeSales4w([], TODAY)).toEqual([]);
  });
});

describe("storeSales4w feeds the ranking", () => {
  it("a till sale today moves another store up for a scarce SKU", () => {
    const levels = [lv(SA), lv(SB)];
    const ledger = [stock(SKU, W, 6)];
    const past = [ev("sale", SA, -3, local("2026-12-01")), ev("sale", SB, -2, local("2026-12-01"))];
    expect(served(suggestions(levels, ledger, storeSales4w(past, TODAY), W, "co-in"))).toEqual({ [SA]: 6, [SB]: 0 });
    const after = [...past, ev("sale", SB, -2, local(TODAY, 23, 59))];
    expect(served(suggestions(levels, ledger, storeSales4w(after, TODAY), W, "co-in"))).toEqual({ [SA]: 0, [SB]: 6 });
  });

  it("a tie after real sales goes to the store listed first in the levels", () => {
    const ledger = [stock(SKU, W, 6)];
    const sales4w = storeSales4w([ev("sale", SA, -2, local("2026-12-01")), ev("sale", SB, -3, local("2026-12-01")), ev("sale-return", SB, 1, local("2026-12-02"))], TODAY);
    expect(served(suggestions([lv(SB), lv(SA)], ledger, sales4w, W, "co-in"))).toEqual({ [SB]: 6, [SA]: 0 });
    expect(served(suggestions([lv(SA), lv(SB)], ledger, sales4w, W, "co-in"))).toEqual({ [SA]: 6, [SB]: 0 });
  });

  it("a sale that falls out of the window (day 29) no longer ranks the store", () => {
    const ledger = [stock(SKU, W, 6)];
    const rows = [ev("sale", SA, -9, local("2026-11-13", 23, 59)), ev("sale", SB, -1, local("2026-11-14", 0, 1))];
    expect(served(suggestions([lv(SA), lv(SB)], ledger, storeSales4w(rows, TODAY), W, "co-in"))).toEqual({ [SA]: 0, [SB]: 6 });
  });
});

describe("storeSales4w purity", () => {
  it("never mutates its input and returns fresh rows each call", () => {
    const rows = [ev("sale", SA, -2, local("2026-12-01")), ev("sale-return", SA, 1, local("2026-12-02")), ev("sale", SB, -1, local("2026-09-01"))];
    const before = JSON.stringify(rows);
    const frozen = Object.freeze(rows.map((r) => Object.freeze({ ...r })));
    const first = storeSales4w(frozen, TODAY);
    expect(JSON.stringify(rows)).toBe(before);
    expect(frozen.every((r) => !("day" in r))).toBe(true);
    first[0]!.units = 999;
    expect(storeSales4w(frozen, TODAY)).toEqual([{ skuId: SKU, locationId: SA, units: 1 }]);
  });
});
