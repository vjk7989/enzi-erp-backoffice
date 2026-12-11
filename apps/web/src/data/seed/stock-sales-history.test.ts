import { MovementSchema, onHand } from "@enzi/domain/stock/ledger";
import { StockLevelSchema, storeSales4w, suggestions } from "@enzi/domain/stock/levels";
import { describe, expect, it } from "vitest";
import levels from "./stock/levels.json";
import movements from "./stock/movements.json";
import transferMovements from "./stock/transfer-movements.json";
import receiptMovements from "./stock/receipt-movements.json";
import orderMovements from "./selling/order-movements.json";
import shippedMovements from "./selling/shipped-movements.json";
import posMovements from "./selling/pos-movements.json";
import returnMovements from "./selling/return-movements.json";
import history from "./stock/sales-history-movements.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const parse = (rows: readonly object[]) => rows.map((m) => MovementSchema.parse({ ...m, ...stamp }));
const ledger = parse([...movements, ...transferMovements, ...receiptMovements, ...orderMovements, ...shippedMovements, ...posMovements, ...returnMovements, ...history]);
const beforeShipping = parse([...movements, ...transferMovements, ...receiptMovements, ...orderMovements, ...posMovements, ...returnMovements, ...history]);
const TODAY = "2026-12-11";

/** Who was served how many, per SKU that the warehouse cannot fully cover, from the old four-week stand-in figures. */
const SCARCE: Record<string, string> = {
  "sku-pace-tee-ember-xxl": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-shift-hoodie-ember-xxl": "bandra:2 khan:0 indira:0 jubilee:0",
  "sku-drift-crew-stone-xxl": "bandra:2 indira:0 jubilee:0",
  "sku-pulse-tank-bone-xs": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-bone-s": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-bone-m": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-bone-l": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-bone-xl": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-navy-xs": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-navy-s": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-navy-m": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-navy-l": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-navy-xl": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-charcoal-xs": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-charcoal-s": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-charcoal-m": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-charcoal-l": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pulse-tank-charcoal-xl": "bandra:0 khan:0 indira:0 jubilee:0",
  "sku-pace-tee-ember-l": "indira:4 jubilee:0",
  "sku-shift-hoodie-bone-xl": "indira:2 jubilee:0",
  "sku-shift-hoodie-bone-xxl": "indira:1 jubilee:0",
  "sku-shift-hoodie-ember-xl": "indira:7 jubilee:0",
  "sku-pace-tee-ember-m": "jubilee:7",
  "sku-pace-tee-ember-xl": "jubilee:1",
  "sku-shift-hoodie-bone-xs": "jubilee:2",
  "sku-shift-hoodie-bone-s": "jubilee:2",
  "sku-shift-hoodie-bone-m": "jubilee:3",
  "sku-shift-hoodie-ember-xs": "jubilee:2",
  "sku-base-layer-navy-xl": "jubilee:5",
  "sku-drift-crew-stone-xs": "jubilee:1",
  "sku-drift-crew-stone-xl": "jubilee:0",
};

describe("sales history seed", () => {
  it("every pair nets to zero per store and SKU, with an opening before the window and a sale inside it", () => {
    const net = new Map<string, number>();
    for (const m of history) net.set(`${m.locationId}|${m.skuId}`, (net.get(`${m.locationId}|${m.skuId}`) ?? 0) + m.qty);
    expect([...net.values()].every((n) => n === 0)).toBe(true);
    for (const m of history) {
      expect(m.locationId.startsWith("loc-store-")).toBe(true);
      expect(m.kind === "opening" ? m.at < "2026-11-14" : m.at >= "2026-11-14" && m.at < "2026-12-10").toBe(true);
    }
  });

  it("replay in date order never goes negative at a store", () => {
    const run = new Map<string, number>();
    for (const m of [...ledger].sort((a, b) => a.at.localeCompare(b.at))) {
      const key = `${m.locationId}|${m.skuId}|${m.state}|${m.ownerId}`;
      const next = (run.get(key) ?? 0) + m.qty;
      if (history.some((h) => h.id === m.id)) expect(next, m.id).toBeGreaterThanOrEqual(0);
      run.set(key, next);
    }
  });

  it("leaves every store balance as it was without the history", () => {
    const without = parse([...movements, ...transferMovements, ...receiptMovements, ...orderMovements, ...shippedMovements, ...posMovements, ...returnMovements]);
    for (const l of levels) {
      const f = { skuId: l.skuId, locationId: l.locationId, state: "ready" as const };
      expect(onHand(ledger, f), `${l.skuId} ${l.locationId}`).toBe(onHand(without, f));
    }
  });

  it("ranks the scarce stock as the old figures did (warehouse stock as before the shipped moves)", () => {
    const rows = levels.map((l) => StockLevelSchema.parse({ ...l, ...stamp }));
    const out = suggestions(rows, beforeShipping, storeSales4w(beforeShipping, TODAY), "loc-bhiwandi", "co-in");
    const got: Record<string, string> = {};
    for (const s of out.filter((s) => s.qty < s.need)) got[s.skuId] = [got[s.skuId], `${s.locationId.replace("loc-store-", "")}:${s.qty}`].filter(Boolean).join(" ");
    expect(got).toEqual(SCARCE);
  });
});
