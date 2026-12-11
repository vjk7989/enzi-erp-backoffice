// S3.4.3 edge cases: the sales-history seed (net-zero opening/sale pairs) against the full ledger seed and the till.
import { MovementSchema } from "@enzi/domain/stock/ledger";
import { storeSales4w } from "@enzi/domain/stock/levels";
import { describe, expect, it } from "vitest";
import levels from "./stock/levels.json";
import movements from "./stock/movements.json";
import transferMovements from "./stock/transfer-movements.json";
import receiptMovements from "./stock/receipt-movements.json";
import history from "./stock/sales-history-movements.json";
import orderMovements from "./selling/order-movements.json";
import posMovements from "./selling/pos-movements.json";
import posSales from "./selling/pos-sales.json";
import returnMovements from "./selling/return-movements.json";
import invoicesPos from "./selling/tax-invoices-pos.json";
import invoicesWeb from "./selling/tax-invoices-web.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const others = [...movements, ...transferMovements, ...receiptMovements, ...orderMovements, ...posMovements, ...returnMovements];
const ledger = [...others, ...history].map((m) => MovementSchema.parse({ ...m, ...stamp }));
const pair = (m: { skuId: string; locationId: string }) => `${m.locationId}|${m.skuId}`;
const OPEN_AT = "2026-11-10T09:00:00.000Z";
const SALE_AT = "2026-12-01T09:00:00.000Z";

describe("sales history seed shape", () => {
  it("has 272 pairs (544 moves), one opening and one sale per level, every move parses, ids unique and not reused", () => {
    expect(history).toHaveLength(544);
    for (const m of history) expect(MovementSchema.safeParse({ ...m, ...stamp }).success, m.id).toBe(true);
    const ids = new Set(history.map((m) => m.id));
    expect(ids.size).toBe(544);
    for (const m of others) expect(ids.has(m.id), m.id).toBe(false);
    const byPair = new Map<string, string[]>();
    for (const m of history) byPair.set(pair(m), [...(byPair.get(pair(m)) ?? []), m.kind].sort());
    expect(byPair.size).toBe(272);
    for (const [k, kinds] of byPair) expect(kinds, k).toEqual(["opening", "sale"]);
    expect(new Set(levels.map(pair))).toEqual(new Set(byPair.keys()));
  });

  it("each move is co-in, ready, at a store, reason 'Sales history', with no refType or refId, at the fixed times", () => {
    for (const m of history) {
      const r = m as Record<string, unknown>;
      expect([m.ownerId, m.state, m.locationId.startsWith("loc-store-"), m.reason, r.refType, r.refId], m.id).toEqual(["co-in", "ready", true, "Sales history", undefined, undefined]);
      expect(m.at, m.id).toBe(m.kind === "opening" ? OPEN_AT : SALE_AT);
      expect(m.kind === "opening" ? m.qty > 0 : m.qty < 0, m.id).toBe(true);
      expect(Number.isInteger(m.qty), m.id).toBe(true);
    }
  });

  it("pairs net to zero per store, SKU, owner and state", () => {
    const net = new Map<string, number>();
    for (const m of history) {
      const k = `${pair(m)}|${m.ownerId}|${m.state}`;
      net.set(k, (net.get(k) ?? 0) + m.qty);
    }
    for (const [k, n] of net) expect(n, k).toBe(0);
  });

  it("replaying the whole ledger in real-date order never goes negative at a store", () => {
    const run = new Map<string, number>();
    const bad: string[] = [];
    const ordered = [...ledger].sort((a, b) => a.at.localeCompare(b.at) || (a.qty > 0 ? -1 : 1) - (b.qty > 0 ? -1 : 1));
    for (const m of ordered) {
      if (!m.locationId.startsWith("loc-store-")) continue;
      const k = `${pair(m)}|${m.state}|${m.ownerId}`;
      const next = (run.get(k) ?? 0) + m.qty;
      if (next < 0) bad.push(`${m.id} ${k} ${next}`);
      run.set(k, next);
    }
    expect(bad).toEqual([]);
  });
});

describe("sales history seed against the four-week window", () => {
  const units = (today: string) => new Map(storeSales4w(ledger, today).map((s) => [pair(s), s.units]));

  it("on 2026-12-11 every level has sales of at least the history sale (history adds to the till, never replaces it)", () => {
    const u = units("2026-12-11");
    for (const m of history.filter((h) => h.kind === "sale")) expect(u.get(pair(m)) ?? 0, pair(m)).toBeGreaterThanOrEqual(-m.qty);
  });

  it("the history sale (1 Dec) is day 28 on 28 Dec and drops out on 29 Dec", () => {
    // From 29 Dec the seed's newest till sale (10 Dec) is still within the window, so no fallback brings 1 Dec back.
    const sold = history.find((h) => h.kind === "sale" && !posMovements.some((p) => pair(p) === pair(h)))!;
    expect(units("2026-12-28").get(pair(sold))).toBe(-sold.qty);
    expect(units("2026-12-29").get(pair(sold))).toBeUndefined();
  });

  it("history openings are never counted as sales", () => {
    const opens = history.filter((h) => h.kind === "opening");
    expect(storeSales4w(opens.map((m) => MovementSchema.parse({ ...m, ...stamp })), "2026-11-10")).toEqual([]);
  });
});

describe("sales history seed stays out of the till", () => {
  it("the pos-sale repository holds only the seeded till sales", async () => {
    const { saleRepo } = await import("@/src/modules/selling/till/data");
    const { items, total } = await saleRepo.list({ pageSize: 1_000_000 });
    expect(total).toBe(posSales.length);
    const numbers = new Set(items.map((s) => s.number));
    for (const m of history) expect(numbers.has((m as { refId?: string }).refId ?? ""), m.id).toBe(false);
  });

  it("no tax invoice is created for history sales", async () => {
    const { taxInvoiceRepo } = await import("@/src/modules/selling/tax-invoices/data");
    const { items, total } = await taxInvoiceRepo.list({ pageSize: 1_000_000 });
    expect(total).toBe(invoicesPos.length + invoicesWeb.length);
    const ids = new Set(history.map((m) => m.id));
    for (const i of items) expect(ids.has(i.refId), i.number).toBe(false);
  });

  it("every pos-sale movement is still tied to a seeded till sale (history moves carry no pos ref)", () => {
    const numbers = new Set(posSales.map((s) => s.number));
    const posRef = ledger.filter((m) => m.refType === "pos-sale");
    expect(posRef).toHaveLength(posMovements.length);
    for (const m of posRef) expect(numbers.has(m.refId!), m.id).toBe(true);
  });
});

describe("ledger seed size", () => {
  it("stays under 400 KB serialised (pretty-printed and compact)", () => {
    const rows = [...others, ...history];
    expect(new TextEncoder().encode(JSON.stringify(rows, null, 2)).length).toBeLessThan(400_000);
    expect(new TextEncoder().encode(JSON.stringify(ledger)).length).toBeLessThan(400_000);
  });
});
