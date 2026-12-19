import { describe, expect, it } from "vitest";
import posSeed from "../../../../apps/web/src/data/seed/selling/pos-movements.json";
import returnSeed from "../../../../apps/web/src/data/seed/selling/return-movements.json";
import openingSeed from "../../../../apps/web/src/data/seed/stock/movements.json";
import historySeed from "../../../../apps/web/src/data/seed/stock/sales-history-movements.json";
import receiptSeed from "../../../../apps/web/src/data/seed/stock/receipt-movements.json";
import transferSeed from "../../../../apps/web/src/data/seed/stock/transfer-movements.json";
import putawaySeed from "../../../../apps/web/src/data/seed/warehouse/putaway-movements.json";
import { salesVelocity, sizeCurve, sizeSplitText, splitBySizes } from "./size-curve";

const TODAY = "2026-12-19";
const seed = [...openingSeed, ...transferSeed, ...receiptSeed, ...posSeed, ...returnSeed, ...putawaySeed, ...historySeed] as never[];
const rows = (today = TODAY) => salesVelocity(seed, today);
const pick = (sku: string, store: string, today = TODAY) => {
  const v = rows(today).find((r) => r.skuId === sku && r.locationId === `loc-store-${store}`);
  return v && `${v.units}/${v.inStockDays}`;
};

const L = "sku-pace-tee-ember-l";
const XXL = "sku-pace-tee-ember-xxl";
const mv = (kind: string, qty: number, at: string, state = "ready", skuId = "sku-a-b-m", locationId = "loc-store-x") =>
  ({ kind, qty, at, state, skuId, locationId }) as never;

describe("salesVelocity on the seed ledger", () => {
  it("gives the worked Pace Tee ember L rows", () => {
    expect(["jubilee", "indira", "khan", "bandra"].map((s) => pick(L, s))).toEqual(["10/10", "17/28", "26/28", "33/21"]);
  });
  it("gives the worked XXL rows", () => {
    expect(["jubilee", "indira", "khan", "bandra"].map((s) => pick(XXL, s)).sort()).toEqual(["2/10", "3/10", "5/10", "6/10"]);
  });
  it("ranks Jubilee above Khan by rate", () => {
    const rate = (s: string) => rows().find((r) => r.skuId === L && r.locationId === `loc-store-${s}`)!.rate;
    expect(rate("jubilee")).toBe(1);
    expect(rate("jubilee")).toBeGreaterThan(rate("khan"));
  });
  it("falls back to the 28 days ending on the latest sale", () => {
    expect(pick(L, "bandra", "2027-02-01")).toBe("33/21");
  });
  it("has no NaN or Infinity and no material rows", () => {
    for (const r of rows()) {
      expect(Number.isFinite(r.rate)).toBe(true);
      expect(r.skuId.startsWith("mat-")).toBe(false);
    }
  });
});

describe("salesVelocity day rule", () => {
  it("counts a day with an opening and a sale on the same day", () => {
    const v = salesVelocity([mv("opening", 5, "2026-12-19T03:00:00.000Z"), mv("sale", -5, "2026-12-19T05:00:00.000Z")], TODAY);
    expect(v).toEqual([{ locationId: "loc-store-x", skuId: "sku-a-b-m", units: 5, inStockDays: 1, rate: 5 }]);
  });
  it("gives rate 0 for returns only", () => {
    const v = salesVelocity([mv("sale-return", 2, "2026-12-10T05:00:00.000Z")], TODAY);
    expect(v[0].units).toBe(-2);
    expect(v[0].rate).toBe(0);
  });
  it("skips material ids", () => {
    expect(salesVelocity([mv("sale", -1, "2026-12-10T05:00:00.000Z", "ready", "mat-x")], TODAY)).toEqual([]);
  });
  it("ignores a sale outside the window when another sale is inside it", () => {
    const v = salesVelocity(
      [mv("opening", 9, "2026-10-01T05:00:00.000Z"), mv("sale", -3, "2026-10-05T05:00:00.000Z"), mv("sale", -1, "2026-12-19T05:00:00.000Z")],
      TODAY,
    );
    expect(v[0].units).toBe(1);
    expect(v[0].inStockDays).toBe(28);
  });
  it("includes both ends of the window", () => {
    const v = salesVelocity([mv("opening", 9, "2026-10-01T05:00:00.000Z"), mv("sale", -1, "2026-11-22T05:00:00.000Z")], TODAY);
    expect(v[0].units).toBe(1);
    const out = salesVelocity([mv("opening", 9, "2026-10-01T05:00:00.000Z"), mv("sale", -1, "2026-11-21T05:00:00.000Z"), mv("sale", -1, "2026-12-19T05:00:00.000Z")], TODAY);
    expect(out[0].units).toBe(1);
  });
});

describe("sizeCurve and splitBySizes", () => {
  const curve = sizeCurve("pace-tee", "ember", rows());
  const text = (q: number) => splitBySizes(q, curve).map((p) => `${p.size} ${p.qty}`).join(", ");
  it("leaves out sizes with no sales and returns [] for an unknown colour", () => {
    expect(curve.map((c) => c.size)).toEqual(["XS", "S", "M", "L", "XL", "XXL"]);
    expect(sizeCurve("pace-tee", "nope", rows())).toEqual([]);
  });
  it("splits 1563, 1500, 7 and 1 as worked", () => {
    expect(text(1563)).toBe("XS 48, S 321, M 462, L 444, XL 115, XXL 173");
    expect(text(1500)).toBe("XS 46, S 308, M 444, L 426, XL 110, XXL 166");
    expect(text(7)).toBe("S 1, M 2, L 2, XL 1, XXL 1");
    expect(text(1)).toBe("M 1");
  });
  it("returns [] for 0, 2.5, -1 and an empty curve", () => {
    for (const q of [0, 2.5, -1]) expect(splitBySizes(q, curve)).toEqual([]);
    expect(splitBySizes(10, [])).toEqual([]);
  });
  it("always sums to qty", () => {
    for (const q of [1, 2, 3, 11, 97, 1000, 4321]) expect(splitBySizes(q, curve).reduce((s, p) => s + p.qty, 0)).toBe(q);
  });
  it("gives a tie to the earlier size", () => {
    expect(splitBySizes(1, [{ size: "S", rate: 1 }, { size: "M", rate: 1 }])).toEqual([{ size: "S", qty: 1 }]);
  });
});

describe("sizeSplitText", () => {
  it("returns both sentences", () => {
    expect(sizeSplitText(splitBySizes(1563, sizeCurve("pace-tee", "ember", rows())))).toBe(
      "Sizes by sales, sold-out days left out: XS 48, S 321, M 462, L 444, XL 115, XXL 173.",
    );
    expect(sizeSplitText([])).toBe("No sales of this colour in 28 days, so there is no size split.");
  });
});
