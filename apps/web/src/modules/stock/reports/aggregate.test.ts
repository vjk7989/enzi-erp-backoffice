import type { Movement } from "@enzi/domain/stock/ledger";
import type { Transfer } from "@enzi/domain/stock/transfer";
import type { Style } from "@enzi/domain/product/style";
import { describe, expect, it } from "vitest";
import { toCsv } from "@/src/modules/buying/reports/csv";
import openingSeed from "@/src/data/seed/stock/movements.json";
import transferSeed from "@/src/data/seed/stock/transfer-movements.json";
import transfersSeed from "@/src/data/seed/stock/transfers.json";
import stylesSeed from "@/src/data/seed/stock/styles.json";
import levelsSeed from "@/src/data/seed/stock/levels.json";
import { movementRegister, onHandRows, skusOfStyles, stockOuts, transferRegister, upTo, valuationRows } from "./aggregate";

const mv = (o: Partial<Movement>): Movement => ({
  id: "m", at: "2026-12-01T10:00:00.000Z", skuId: "sku-a", locationId: "loc-w", state: "ready", ownerId: "co-in", qty: 1, kind: "opening", by: "t", createdAt: "t", updatedAt: "t", ...o,
});
const style = { id: "sty-1", code: "a", season: "SS27", name: "A", colours: [{ code: "x", name: "X" }], sizes: ["S"], cost: 100, status: "active" } as unknown as Style;

describe("on hand as of a date", () => {
  // Built from local clock times, so the test holds in any time zone.
  const ms = [mv({ at: new Date(2026, 11, 1, 23, 59, 59).toISOString(), qty: 5 }), mv({ at: new Date(2026, 11, 2, 0, 0, 0).toISOString(), qty: -2, kind: "adjustment" })];
  it("includes the whole as-of day and nothing later", () => {
    expect(onHandRows(ms, "2026-12-01")).toEqual([{ skuId: "sku-a", locationId: "loc-w", state: "ready", qty: 5 }]);
    expect(onHandRows(ms, "2026-12-02")[0].qty).toBe(3);
    expect(onHandRows(ms, "2026-11-30")).toEqual([]);
    expect(upTo(ms, "2026-12-01")).toHaveLength(1);
  });
  it("folds owners and bins together and drops zero rows", () => {
    const rows = onHandRows([mv({ qty: 2, ownerId: "co-in" }), mv({ qty: 3, ownerId: "co-sg", binId: "b" }), mv({ skuId: "sku-b", qty: 1 }), mv({ skuId: "sku-b", qty: -1 })], "2026-12-31");
    expect(rows).toEqual([{ skuId: "sku-a", locationId: "loc-w", state: "ready", qty: 5 }]);
  });
  it("matches the seed total at today's date", () => {
    const all = [...openingSeed, ...transferSeed] as unknown as Movement[];
    const total = onHandRows(all, "2999-01-01").reduce((s, r) => s + r.qty, 0);
    expect(total).toBe(all.reduce((s, m) => s + m.qty, 0));
  });
});

describe("movements register", () => {
  const ms = [mv({ id: "1", at: "2026-12-01T10:00:00.000Z" }), mv({ id: "2", at: "2026-12-05T10:00:00.000Z", kind: "adjustment", locationId: "loc-s", skuId: "sku-b" })];
  const f = { from: "", to: "", kind: "" as const, locationId: "", skuId: "" };
  it("filters by range inclusive, kind, place and SKU; newest first", () => {
    expect(movementRegister(ms, f).map((m) => m.id)).toEqual(["2", "1"]);
    expect(movementRegister(ms, { ...f, from: "2026-12-01", to: "2026-12-01" }).map((m) => m.id)).toEqual(["1"]);
    expect(movementRegister(ms, { ...f, to: "2026-12-05" }).map((m) => m.id)).toEqual(["2", "1"]);
    expect(movementRegister(ms, { ...f, kind: "adjustment" }).map((m) => m.id)).toEqual(["2"]);
    expect(movementRegister(ms, { ...f, locationId: "loc-w" }).map((m) => m.id)).toEqual(["1"]);
    expect(movementRegister(ms, { ...f, skuId: "sku-b" }).map((m) => m.id)).toEqual(["2"]);
    expect(movementRegister(ms, { ...f, skuId: "nope" })).toEqual([]);
  });
});

describe("stock-outs", () => {
  const ms = [mv({ locationId: "loc-s", qty: 3 }), mv({ locationId: "loc-s", qty: -3, kind: "adjustment" }), mv({ skuId: "sku-b", locationId: "loc-s", qty: 2 })];
  it("lists an active SKU with 0 ready at a store that held it", () => {
    expect(stockOuts(ms, ["loc-s"], ["sku-a", "sku-b"])).toEqual([{ storeId: "loc-s", skuId: "sku-a" }]);
  });
  it("ignores SKUs never held there, inactive SKUs and other places", () => {
    expect(stockOuts(ms, ["loc-other"], ["sku-a"])).toEqual([]);
    expect(stockOuts(ms, ["loc-s"], ["sku-b"])).toEqual([]);
  });
  it("counts only ready: stock held back is still out", () => {
    expect(stockOuts([mv({ locationId: "loc-s", state: "held", qty: 4 })], ["loc-s"], ["sku-a"])).toHaveLength(1);
  });
});

describe("stock-outs with stock levels", () => {
  it("a store with a minimum above zero is out of a SKU it never held; min 0 does not count", () => {
    expect(stockOuts([], ["loc-s"], ["sku-a", "sku-b"], [{ skuId: "sku-a", locationId: "loc-s", min: 2 }, { skuId: "sku-b", locationId: "loc-s", min: 0 }])).toEqual([{ storeId: "loc-s", skuId: "sku-a" }]);
  });
  it("a level at another store, or one with ready stock, does not make an out", () => {
    expect(stockOuts([mv({ locationId: "loc-s", qty: 2 })], ["loc-s"], ["sku-a"], [{ skuId: "sku-a", locationId: "loc-s", min: 2 }])).toEqual([]);
    expect(stockOuts([], ["loc-s"], ["sku-a"], [{ skuId: "sku-a", locationId: "loc-t", min: 2 }])).toEqual([]);
  });
  it("the seed lists Pace Tee Ember at Hyderabad", () => {
    const all = [...openingSeed, ...transferSeed] as unknown as Movement[];
    const outs = stockOuts(all, ["loc-store-jubilee"], skusOfStyles(stylesSeed as unknown as Style[]).map((k) => k.id), levelsSeed as never);
    expect(outs.some((o) => o.skuId.startsWith("sku-pace-tee-ember-"))).toBe(true);
  });
});

describe("valuation", () => {
  it("is pieces times style cost by place and owner, as of the date", () => {
    const sku = "sku-a-x-s"; // sku-<style code>-<colour>-<size>
    const ms = [mv({ skuId: sku, qty: 4 }), mv({ skuId: sku, qty: 2, ownerId: "co-sg" }), mv({ skuId: sku, at: "2026-12-10T00:00:00.000Z", qty: 10 })];
    const rows = valuationRows(ms, [style], "2026-12-05");
    expect(rows.find((r) => r.ownerId === "co-in")).toMatchObject({ qty: 4, value: 400 });
    expect(rows.find((r) => r.ownerId === "co-sg")).toMatchObject({ qty: 2, value: 200 });
  });
  it("matches the seed: every row's value is qty times cost", () => {
    const all = [...openingSeed, ...transferSeed] as unknown as Movement[];
    const rows = valuationRows(all, stylesSeed as unknown as Style[], "2999-01-01");
    expect(rows.reduce((s, r) => s + r.qty, 0)).toBe(all.reduce((s, m) => s + m.qty, 0));
    expect(rows.every((r) => r.value > 0)).toBe(true);
  });
});

describe("transfer register sent", () => {
  it("counts picked pieces as sent only once dispatched", () => {
    const t = (status: Transfer["status"]) => ({ id: "t", number: "TR-1", status, lines: [{ skuId: "a", qty: 5, pickedQty: 5 }] }) as Transfer;
    for (const s of ["requested", "picked", "cancelled"] as const) expect(transferRegister([t(s)])[0].sent, s).toBe(0);
    for (const s of ["dispatched", "received", "received-short", "closed"] as const) expect(transferRegister([t(s)])[0].sent, s).toBe(5);
  });
});

describe("transfer register", () => {
  const t = (o: Partial<Transfer>) => ({ id: "t", number: "TR-000001", status: "closed", lines: [{ skuId: "a", qty: 5, pickedQty: 5, receivedQty: 3 }], ...o }) as Transfer;
  it("shows sent, received, missing and resolved, newest number first", () => {
    const rows = transferRegister([t({ resolution: { lines: [{ skuId: "a", found: 1, claimed: 0, writtenOff: 1 }] } }), t({ number: "TR-000002", status: "dispatched", lines: [{ skuId: "a", qty: 5, pickedQty: 5 }] })]);
    expect(rows.map((r) => r.transfer.number)).toEqual(["TR-000002", "TR-000001"]);
    expect(rows[1]).toMatchObject({ sent: 5, received: 3, missing: 2, resolved: 2 });
    expect(rows[0]).toMatchObject({ sent: 5, received: 0, missing: 0, resolved: 0 });
  });
  it("covers every seed transfer", () => {
    expect(transferRegister(transfersSeed as unknown as Transfer[])).toHaveLength((transfersSeed as unknown[]).length);
  });
});

describe("CSV of a report", () => {
  it("escapes formula text and commas in a reason", () => {
    expect(toCsv(["Reason", "Pieces"], [["=HYPERLINK(1)", 2], ["a, b", -1]])).toBe("Reason,Pieces\r\n'=HYPERLINK(1),2\r\n\"a, b\",-1");
  });
});
