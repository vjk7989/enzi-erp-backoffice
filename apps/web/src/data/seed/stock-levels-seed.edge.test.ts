import { storeSales4w, suggestions, StockLevelSchema } from "@enzi/domain/stock/levels";
import { MovementSchema } from "@enzi/domain/stock/ledger";
import { availableToSend } from "@enzi/domain/stock/transfer";
import { skusOf, type Style } from "@enzi/domain/product/style";
import { describe, expect, it } from "vitest";
import locations from "./locations.json";
import levels from "./stock/levels.json";
import styles from "./stock/styles.json";
import movements from "./stock/movements.json";
import transferMovements from "./stock/transfer-movements.json";
import receiptMovements from "./stock/receipt-movements.json";
import historyMovements from "./stock/sales-history-movements.json";
import orderMovements from "./selling/order-movements.json";
import posMovements from "./selling/pos-movements.json";
import returnMovements from "./selling/return-movements.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const skuIds = new Set((styles as unknown as Style[]).flatMap(skusOf).map((s) => s.id));
const stores = new Set(locations.filter((l) => l.id.startsWith("loc-store-")).map((l) => l.id));
const key = (r: { skuId: string; locationId: string }) => `${r.skuId}|${r.locationId}`;
/** S3.4.3: the 4-week sales come from the whole ledger seed, as the app computes them on 2026-12-11. */
const seedLedger = [...movements, ...transferMovements, ...receiptMovements, ...orderMovements, ...posMovements, ...returnMovements, ...historyMovements].map((m) =>
  MovementSchema.parse({ ...m, ...stamp }),
);
const sales = storeSales4w(seedLedger, "2026-12-11");

describe("stock levels seed edges", () => {
  it("has 272 levels and every row parses", () => {
    expect(levels).toHaveLength(272);
    for (const l of levels) expect(StockLevelSchema.safeParse({ ...l, ...stamp }).success, l.id).toBe(true);
  });

  it("ids are unique", () => {
    expect(new Set(levels.map((l) => l.id)).size).toBe(levels.length);
  });

  it("is unique per SKU x location", () => {
    expect(new Set(levels.map(key)).size).toBe(levels.length);
  });

  it("every SKU exists in the styles seed", () => {
    for (const l of levels) expect(skuIds.has(l.skuId), l.skuId).toBe(true);
  });

  it("every location exists and is a store (never the warehouse)", () => {
    const ids = new Set(locations.map((l) => l.id));
    for (const l of levels) {
      expect(ids.has(l.locationId), l.locationId).toBe(true);
      expect(stores.has(l.locationId), l.locationId).toBe(true);
    }
  });

  it("min and max are whole numbers with 0 <= min <= max", () => {
    for (const l of levels) {
      expect(Number.isInteger(l.min) && Number.isInteger(l.max), l.id).toBe(true);
      expect(l.min >= 0 && l.min <= l.max, l.id).toBe(true);
    }
  });

  it("each store has the same number of levels", () => {
    const per = new Map<string, number>();
    for (const l of levels) per.set(l.locationId, (per.get(l.locationId) ?? 0) + 1);
    expect(new Set(per.values()).size).toBe(1);
  });
});

describe("4-week sales (from the ledger seed) edges", () => {
  it("one row per level pair, no extras, no duplicates", () => {
    expect(sales).toHaveLength(levels.length);
    const lk = new Set(levels.map(key));
    expect(new Set(sales.map(key)).size).toBe(sales.length);
    for (const s of sales) expect(lk.has(key(s)), key(s)).toBe(true);
  });

  it("units are whole numbers >= 0", () => {
    for (const s of sales) expect(Number.isInteger(s.units) && s.units >= 0, key(s)).toBe(true);
  });
});

describe("seed suggestions sanity", () => {
  const ledger = seedLedger;
  const levelRows = levels.map((l) => StockLevelSchema.parse({ ...l, ...stamp }));
  const out = suggestions(levelRows, ledger, sales, "loc-bhiwandi", "co-in");

  it("there are suggestions, some scarce (qty 0) and some served", () => {
    expect(out.length).toBeGreaterThan(0);
    expect(out.some((s) => s.qty === 0)).toBe(true);
    expect(out.some((s) => s.qty > 0)).toBe(true);
  });

  it("no suggestion's qty is above its need, and per-SKU totals fit the warehouse's co-in stock", () => {
    for (const s of out) expect(s.qty <= s.need && s.qty >= 0, s.id).toBe(true);
    for (const sku of new Set(out.map((s) => s.skuId))) {
      const total = out.filter((s) => s.skuId === sku).reduce((t, s) => t + s.qty, 0);
      expect(total, sku).toBeLessThanOrEqual(availableToSend(ledger, sku, "loc-bhiwandi", "co-in"));
    }
  });
});
