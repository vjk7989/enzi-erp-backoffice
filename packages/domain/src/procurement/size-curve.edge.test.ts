import { describe, expect, it } from "vitest";
import { salesVelocity, sizeCurve, sizeSplitText, splitBySizes, type SizeRate } from "./size-curve";

// E28.1 edges (R1-R3, ADR-173/174). Times are 05:00Z, so the local day is the same in UTC and in India.
const TODAY = "2026-12-19"; // window 2026-11-22 .. 2026-12-19
const at = (day: string) => `${day}T05:00:00.000Z`;
const mv = (kind: string, qty: number, day: string, o: { state?: string; skuId?: string; locationId?: string } = {}) =>
  ({ kind, qty, at: at(day), state: o.state ?? "ready", skuId: o.skuId ?? "sku-a-b-m", locationId: o.locationId ?? "loc-store-x" }) as never;
const one = (rows: ReturnType<typeof salesVelocity>) => {
  expect(rows).toHaveLength(1);
  return rows[0];
};

describe("salesVelocity edges (R1)", () => {
  it("returns no rows for an empty ledger", () => {
    expect(salesVelocity([], TODAY)).toEqual([]);
  });

  it("counts only the sale day for a SKU at zero stock the whole window, so the rate is not diluted", () => {
    const v = one(salesVelocity([mv("opening", 2, "2026-12-10"), mv("sale", -2, "2026-12-10")], TODAY));
    expect(v).toMatchObject({ units: 2, inStockDays: 1, rate: 2 });
  });

  it("counts every window day when stock arrived before the first window day (day 27 back is in, day 28 back is out)", () => {
    const v = one(salesVelocity([mv("opening", 9, "2026-11-21"), mv("sale", -1, "2026-12-19")], TODAY));
    expect(v.inStockDays).toBe(28);
    // Stock that arrives on the first window day only counts from the next day.
    const late = one(salesVelocity([mv("opening", 9, "2026-11-22"), mv("sale", -1, "2026-12-19")], TODAY));
    expect(late.inStockDays).toBe(27);
  });

  it("counts the sold-out day itself, then no day until a restock", () => {
    const out = one(salesVelocity([mv("opening", 5, "2026-11-01"), mv("sale", -5, "2026-12-10")], TODAY));
    expect(out).toMatchObject({ units: 5, inStockDays: 19 }); // 11-22..12-10
    expect(out.rate).toBeCloseTo(5 / 19, 10);
    const back = one(salesVelocity([mv("opening", 5, "2026-11-01"), mv("sale", -5, "2026-12-10"), mv("opening", 3, "2026-12-15")], TODAY));
    expect(back.inStockDays).toBe(23); // + 12-16..12-19
  });

  it("does not count stock that is not ready (awaiting inspection) as in stock", () => {
    const v = one(salesVelocity([mv("receipt", 5, "2026-11-01", { state: "awaiting-inspection" }), mv("sale", -1, "2026-12-10")], TODAY));
    expect(v.inStockDays).toBe(1);
  });

  it("ignores a sale after today when another sale is in the window", () => {
    const v = one(salesVelocity([mv("opening", 9, "2026-11-01"), mv("sale", -1, "2026-12-19"), mv("sale", -4, "2026-12-20")], TODAY));
    expect(v.units).toBe(1);
  });

  it("falls back to the 28 days ending on the latest sale, for every row", () => {
    // today 2027-01-31: no sale in 2027-01-04..2027-01-31, latest sale 2026-12-31 -> window 2026-12-04..2026-12-31.
    const rows = salesVelocity(
      [
        mv("opening", 9, "2026-12-01"),
        mv("sale", -2, "2026-12-31"),
        mv("sale", -7, "2026-12-03"), // one day before the fallback window
        mv("opening", 4, "2026-11-01", { skuId: "sku-a-b-l" }),
        mv("sale", -1, "2026-12-04", { skuId: "sku-a-b-l" }), // first day of the fallback window
      ],
      "2027-01-31",
    );
    expect(rows.find((r) => r.skuId === "sku-a-b-m")).toMatchObject({ units: 2, inStockDays: 28 });
    expect(rows.find((r) => r.skuId === "sku-a-b-l")).toMatchObject({ units: 1, inStockDays: 28 });
  });

  it("does not fall back for one SKU when another SKU sold in the window", () => {
    const rows = salesVelocity(
      [mv("sale", -1, "2026-12-19"), mv("opening", 4, "2026-09-01", { skuId: "sku-a-b-l" }), mv("sale", -3, "2026-10-01", { skuId: "sku-a-b-l" })],
      TODAY,
    );
    expect(rows.map((r) => r.skuId)).toEqual(["sku-a-b-m"]);
  });

  it("nets returns off sales, and gives rate 0 (not negative) when returns exceed sales", () => {
    const base = [mv("opening", 9, "2026-11-01")];
    expect(one(salesVelocity([...base, mv("sale", -5, "2026-12-10"), mv("sale-return", 2, "2026-12-12")], TODAY))).toMatchObject({ units: 3, inStockDays: 28 });
    const neg = one(salesVelocity([...base, mv("sale", -1, "2026-12-10"), mv("sale-return", 3, "2026-12-12")], TODAY));
    expect(neg.units).toBe(-2);
    expect(neg.rate).toBe(0);
  });

  it("keeps one row per place and SKU, so other places do not mix", () => {
    const rows = salesVelocity(
      [
        mv("opening", 9, "2026-11-01", { locationId: "loc-store-p" }),
        mv("sale", -4, "2026-12-10", { locationId: "loc-store-p" }),
        mv("sale", -1, "2026-12-10", { locationId: "loc-store-q" }),
      ],
      TODAY,
    );
    const by = Object.fromEntries(rows.map((r) => [r.locationId, `${r.units}/${r.inStockDays}`]));
    expect(by).toEqual({ "loc-store-p": "4/28", "loc-store-q": "1/1" });
  });
});

describe("sizeCurve edges (R2)", () => {
  it("is empty when every size has rate 0", () => {
    const zero = ["xs", "s", "m"].map((s) => ({ skuId: `sku-tee-red-${s}`, rate: 0 }));
    expect(sizeCurve("tee", "red", zero)).toEqual([]);
  });

  it("sums places in STYLE_SIZES order, matches upper-case codes and leaves other colours out", () => {
    const v = [
      { skuId: "sku-tee-red-xxl", rate: 0.5 },
      { skuId: "sku-tee-red-s", rate: 1 },
      { skuId: "sku-tee-red-s", rate: 0.25 },
      { skuId: "sku-tee-blue-m", rate: 9 },
    ];
    expect(sizeCurve("TEE", "RED", v)).toEqual([
      { size: "S", rate: 1.25 },
      { size: "XXL", rate: 0.5 },
    ]);
  });
});

describe("splitBySizes edges (R3)", () => {
  const six: SizeRate[] = (["XS", "S", "M", "L", "XL", "XXL"] as const).map((size) => ({ size, rate: 1 }));
  const text = (qty: number, curve: readonly SizeRate[]) => splitBySizes(qty, curve).map((p) => `${p.size} ${p.qty}`).join(", ");

  it("returns [] for qty 0, a negative qty, a non-integer qty, NaN and Infinity", () => {
    for (const q of [0, -1, -7, 0.5, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(splitBySizes(q, six)).toEqual([]);
  });

  it("gives qty 1 and qty 7 on six equal sizes to the earliest sizes (XS first)", () => {
    expect(text(1, six)).toBe("XS 1");
    expect(text(7, six)).toBe("XS 2, S 1, M 1, L 1, XL 1, XXL 1");
    expect(text(2, six.slice(0, 3))).toBe("XS 1, S 1");
  });

  it("gives the whole qty to a single size", () => {
    expect(splitBySizes(13, [{ size: "L", rate: 0.3 }])).toEqual([{ size: "L", qty: 13 }]);
  });

  it("returns [] for a curve whose rates are all 0", () => {
    expect(splitBySizes(10, [{ size: "S", rate: 0 }, { size: "M", rate: 0 }])).toEqual([]);
  });

  it("adds up to qty on an uneven curve and never gives a negative piece", () => {
    const curve: SizeRate[] = [
      { size: "XS", rate: 0.1 },
      { size: "M", rate: 1 / 3 },
      { size: "XL", rate: 2 / 3 },
    ];
    for (const q of [2, 101, 99_999]) {
      const s = splitBySizes(q, curve);
      expect(s.reduce((n, p) => n + p.qty, 0)).toBe(q);
      expect(s.every((p) => Number.isInteger(p.qty) && p.qty > 0)).toBe(true);
    }
  });
});

describe("sizeSplitText edges", () => {
  it("gives the no-sales sentence for [] and the sizes sentence for one size", () => {
    expect(sizeSplitText([])).toBe("No sales of this colour in 28 days, so there is no size split.");
    expect(sizeSplitText([{ size: "M", qty: 1 }])).toBe("Sizes by sales, sold-out days left out: M 1.");
  });
});
