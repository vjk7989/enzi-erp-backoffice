import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { localToday } from "../dates";
import type { Material } from "../masters";
import type { Movement } from "../stock/ledger";
import type { StockLevel } from "../stock/levels";
import type { Transfer } from "../stock/transfer";
import type { Receipt } from "./receipt";
import { perWeek, splittable, storeSplit, type SplitSold } from "./store-split";

const seed = <T>(f: string): T[] => JSON.parse(readFileSync(new URL(`../../../../apps/web/src/data/seed/${f}`, import.meta.url), "utf8"));
const ledger = [
  ...seed<Movement>("stock/movements.json"),
  ...seed<Movement>("stock/transfer-movements.json"),
  ...seed<Movement>("stock/receipt-movements.json"),
  ...seed<Movement>("selling/order-movements.json"),
  ...seed<Movement>("selling/shipped-movements.json"),
  ...seed<Movement>("selling/pos-movements.json"),
  ...seed<Movement>("selling/return-movements.json"),
  ...seed<Movement>("warehouse/putaway-movements.json"),
  ...seed<Movement>("stock/sales-history-movements.json"),
  ...seed<Movement>("stock/material-movements.json"),
  ...seed<Movement>("stock/customs-movements.json"),
];
const materials = seed<Material>("materials.json");
const levels = seed<StockLevel>("stock/levels.json");
const closedTransfers = seed<Transfer>("stock/transfers.json");
const requestedSeed = seed<Transfer>("warehouse/transfers-requested.json");
const receipts = seed<Receipt>("buying/receipts.json");
const WH = "loc-bhiwandi";
const OWNER = "co-in";
const TODAY = "2026-12-19";
const day = (m: { at: string }) => localToday(new Date(m.at));
const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
const dayStr = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Small local copy of the R1 rule, only to feed the seed tables. */
function soldFromSeed(): SplitSold[] {
  const sales = ledger.filter((m) => m.kind === "sale");
  let end = dayNo(TODAY);
  const within = (e: number, m: { at: string }) => dayNo(day(m)) > e - 28 && dayNo(day(m)) <= e;
  if (!sales.some((m) => within(end, m))) end = Math.max(...sales.map((m) => dayNo(day(m))));
  const rows = new Map<string, SplitSold>();
  for (const m of ledger.filter((x) => (x.kind === "sale" || x.kind === "sale-return") && within(end, x) && !x.skuId.startsWith("mat-"))) {
    const k = `${m.locationId}|${m.skuId}`;
    const r = rows.get(k) ?? { locationId: m.locationId, skuId: m.skuId, units: 0, inStockDays: 0 };
    r.units -= m.qty;
    rows.set(k, r);
  }
  for (const r of rows.values()) {
    const mine = ledger.filter((m) => m.skuId === r.skuId && m.locationId === r.locationId);
    for (let d = end - 27; d <= end; d++) {
      const ds = dayStr(d);
      const bal = mine.filter((m) => m.state === "ready" && day(m) < ds).reduce((n, m) => n + m.qty, 0);
      if (bal > 0 || mine.some((m) => m.kind === "sale" && day(m) === ds)) r.inStockDays++;
    }
  }
  return [...rows.values()];
}
const sold = soldFromSeed();
const run = (number: string, transfers: Transfer[] = [...closedTransfers, ...requestedSeed]) => {
  const receipt = receipts.find((r) => r.number === number)!;
  return storeSplit({ receipt, materials, levels, ledger, transfers, sold, ownerId: OWNER });
};
const grid = (r: ReturnType<typeof run>) =>
  Object.fromEntries(r.sizes.map((s) => [s.size, Object.fromEntries(r.lines.filter((l) => l.skuId === s.skuId).map((l) => [l.locationId.replace("loc-store-", ""), l.qty]))]));

describe("storeSplit on the seed", () => {
  it("GRN-000019 sends 52 pieces to 4 stores, as the spec table says", () => {
    const r = run("GRN-000019");
    expect(r.received).toBe(400);
    expect(r.toStores).toBe(52);
    expect(r.stores).toBe(4);
    const g = grid(r);
    expect(g.XS).toMatchObject({ bandra: 1, khan: 2, jubilee: 3 });
    expect(g.S).toMatchObject({ khan: 5, bandra: 4, jubilee: 3 });
    expect(g.M).toMatchObject({ bandra: 5, jubilee: 8, khan: 1 });
    expect(g.L).toMatchObject({ bandra: 5, jubilee: 6, khan: 0, indira: 0 });
    expect(g.XL).toMatchObject({ indira: 8, bandra: 1 });
    expect(Object.values(g.XXL)).toEqual([0, 0, 0, 0]);
    expect(r.lines.filter((l) => l.qty > 0)).toHaveLength(13);
    const l = r.sizes.find((s) => s.size === "L")!;
    expect([l.received, l.ready, l.inspection, l.held, l.toStores]).toEqual([100, 11, 38, 0, 11]);
  });

  // The spec table for GRN-000018 holds when the requested seed transfers (TR-000005/7/8) are not counted.
  it("GRN-000018 sends 33 pieces to 2 stores and L has no row (spec table, requested seed not counted)", () => {
    const r = run("GRN-000018", closedTransfers);
    expect(r.received).toBe(300);
    expect(r.toStores).toBe(33);
    expect(r.stores).toBe(2);
    const by = (loc: string) => Object.fromEntries(r.lines.filter((l) => l.locationId === `loc-store-${loc}` && l.qty > 0).map((l) => [l.size, l.qty]));
    expect(by("indira")).toEqual({ XS: 2, S: 3, XL: 4, XXL: 2 });
    expect(by("jubilee")).toEqual({ XS: 3, S: 6, M: 4, XL: 6, XXL: 3 });
    expect(r.lines.some((l) => l.size === "L")).toBe(false);
    const m = r.sizes.find((s) => s.size === "M")!;
    expect([m.received, m.inspection, m.ready]).toEqual([80, 80, 27]);
  });

  it("GRN-000018 with the requested seed transfers: TR-000007 asks 12 for Jubilee S and TR-000008 takes 10 of M", () => {
    const r = run("GRN-000018");
    expect(r.toStores).toBe(27);
    expect(r.stores).toBe(2);
    expect(r.lines.some((l) => l.size === "S" && l.locationId === "loc-store-jubilee")).toBe(false);
    expect(r.sizes.find((s) => s.size === "M")!.ready).toBe(17);
  });

  it("gives the exact reason sentences", () => {
    const r = run("GRN-000019");
    const why = (loc: string, size: string) => r.lines.find((l) => l.locationId === `loc-store-${loc}` && l.size === size)!.reason;
    expect(why("bandra", "L")).toBe("Needs 5 to reach 8: 3 ready. Sells 11 a week (33 in 21 days in stock).");
    expect(why("jubilee", "L")).toBe("Needs 8 to reach 8: 0 ready. Sells 7 a week (10 in 10 days in stock). Gets 6: faster stores came first.");
    expect(why("khan", "L")).toBe("Needs 7 to reach 8: 1 ready. Sells 6.5 a week (26 in 28 days in stock). Gets none: faster stores took the 11 pieces.");
    expect(why("bandra", "XXL")).toBe("Needs 4 to reach 4: 0 ready. Sells 4.2 a week (6 in 10 days in stock). Gets none: nothing of this size is ready to send.");
  });
});

describe("storeSplit rules on a small ledger", () => {
  const sku = "sku-pace-tee-ember-m";
  const mv = (locationId: string, state: Movement["state"], qty: number) => ({ skuId: sku, locationId, state, ownerId: OWNER, qty });
  const mat = [{ id: "m1", kind: "garment" as const, styleCode: "pace-tee", colourCode: "ember" }];
  const receipt = { number: "GRN-X", locationId: WH, lines: [{ poLineId: "p", materialId: "m1", uom: "pcs" as const, qty: 10, qc: "passed" as const, sizes: [{ size: "M" as const, qty: 10 }] }] };
  const lv = (loc: string, max: number) => ({ skuId: sku, locationId: loc, max });
  const base = { receipt, materials: mat, ownerId: OWNER, transfers: [] as Transfer[], sold: [] as SplitSold[] };
  const tr = (status: Transfer["status"], from: string, to: string, qty: number) => ({ status, fromLocationId: from, toLocationId: to, lines: [{ skuId: sku, qty }] });
  const qtys = (r: ReturnType<typeof storeSplit>) => Object.fromEntries(r.lines.map((l) => [l.locationId, l.qty]));

  it("never sends more than received or than is free", () => {
    const l = [mv(WH, "ready", 50)];
    expect(storeSplit({ ...base, ledger: l, levels: [lv("a", 8), lv("b", 8)] }).toStores).toBe(10);
    expect(storeSplit({ ...base, ledger: [mv(WH, "ready", 5)], levels: [lv("a", 8), lv("b", 8)] }).toStores).toBe(5);
  });
  it("a requested transfer from the warehouse lowers free", () => {
    const r = storeSplit({ ...base, ledger: [mv(WH, "ready", 6)], levels: [lv("a", 8)], transfers: [tr("requested", WH, "z", 4)] });
    expect(r.sizes[0].ready).toBe(2);
    expect(r.toStores).toBe(2);
  });
  it("requested and picked transfers to a store lower its need; dispatched counts as on the way", () => {
    const l = [mv(WH, "ready", 50)];
    const a = storeSplit({ ...base, ledger: l, levels: [lv("a", 8)], transfers: [tr("requested", WH, "a", 3), tr("picked", WH, "a", 2)] });
    expect(a.lines[0]).toMatchObject({ need: 3, asked: 5 });
    expect(a.lines[0].reason).toContain("5 already asked for");
    const d = storeSplit({ ...base, ledger: [...l, mv("a", "on-the-way", 6)], levels: [lv("a", 8)], transfers: [tr("dispatched", WH, "a", 6)] });
    expect(d.lines[0]).toMatchObject({ need: 2, asked: 0, onTheWay: 6 });
    expect(d.lines[0].reason).toBe("Needs 2 to reach 8: 0 ready, 6 on the way. No sales in 28 days. Gets 2: faster stores came first.".replace(" Gets 2: faster stores came first.", ""));
  });
  it("skips a store without a level, the warehouse level, and need at or below zero", () => {
    const r = storeSplit({ ...base, ledger: [mv(WH, "ready", 50), mv("full", "ready", 8)], levels: [lv(WH, 20), lv("full", 8), lv("a", 4)] });
    expect(qtys(r)).toEqual({ a: 4 });
  });
  it("ranks by rate, then need, then place code; a zero-rate store still gets the rest", () => {
    const s = (locationId: string, units: number, inStockDays: number) => ({ locationId, skuId: sku, units, inStockDays });
    const l = [mv(WH, "ready", 50)];
    const fast = storeSplit({ ...base, receipt: { ...receipt, lines: [{ ...receipt.lines[0], sizes: [{ size: "M" as const, qty: 5 }] }] }, ledger: l, levels: [lv("a", 5), lv("b", 5)], sold: [s("b", 10, 10), s("a", 5, 10)] });
    expect(qtys(fast)).toEqual({ b: 5, a: 0 });
    const tie = storeSplit({ ...base, ledger: [mv(WH, "ready", 6)], levels: [lv("b", 4), lv("a", 4), lv("c", 6)], sold: [s("a", 2, 2), s("b", 2, 2), s("c", 2, 2)] });
    expect(qtys(tie)).toEqual({ c: 6, a: 0, b: 0 });
    const zero = storeSplit({ ...base, ledger: l, levels: [lv("a", 4), lv("z", 4)], sold: [s("a", 4, 4)] });
    expect(qtys(zero)).toEqual({ a: 4, z: 4 });
    expect(zero.lines[1].reason).toBe("Needs 4 to reach 4: 0 ready. No sales in 28 days.");
  });
  it("gives no sales sentence rate when units are zero or days are zero", () => {
    expect(perWeek({ units: 0, inStockDays: 5 })).toBe(0);
    expect(perWeek({ units: 3, inStockDays: 0 })).toBe(0);
    expect(perWeek({ units: 17, inStockDays: 28 })).toBe(4.3);
  });
});

describe("splittable", () => {
  const mat = [
    { id: "g", kind: "garment" as const, styleCode: "s", colourCode: "c" },
    { id: "f", kind: "fabric" as const },
  ];
  const line = (materialId: string, sizes?: { size: "M"; qty: number }[]) => ({ poLineId: "p", materialId, uom: "pcs" as const, qty: 1, qc: "passed" as const, ...(sizes ? { sizes } : {}) });
  const rc = (o: object = {}) => ({ status: "posted" as const, locationId: WH, lines: [line("g", [{ size: "M" as const, qty: 1 }])], ...o });
  it("accepts a posted garment receipt at the warehouse", () => expect(splittable(rc(), mat, WH)).toBe(true));
  it("refuses a draft, a fabric-only, a store receipt and a line without sizes", () => {
    expect(splittable(rc({ status: "draft" }), mat, WH)).toBe(false);
    expect(splittable(rc({ lines: [line("f")] }), mat, WH)).toBe(false);
    expect(splittable(rc({ locationId: "loc-store-bandra" }), mat, WH)).toBe(false);
    expect(splittable(rc({ lines: [line("g")] }), mat, WH)).toBe(false);
    expect(splittable(rc({ lines: [line("g", [])] }), mat, WH)).toBe(false);
  });
});
