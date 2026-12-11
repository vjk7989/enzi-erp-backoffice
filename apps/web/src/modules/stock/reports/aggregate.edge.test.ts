import type { Movement } from "@enzi/domain/stock/ledger";
import type { Transfer, TransferStatus } from "@enzi/domain/stock/transfer";
import type { Style } from "@enzi/domain/product/style";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toCsv } from "@/src/modules/buying/reports/csv";
import { movementRegister, onHandRows, stockOuts, transferRegister, upTo, valuationRows } from "./aggregate";

// As-of dates are local calendar dates (ENZI works in IST). Pin the zone so the day boundary is the Indian one.
const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "Asia/Kolkata";
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

const mv = (o: Partial<Movement>): Movement => ({
  id: "m", at: "2026-12-01T06:00:00.000Z", skuId: "sku-a", locationId: "loc-s", state: "ready", ownerId: "co-in", qty: 1, kind: "opening", by: "t", createdAt: "t", updatedAt: "t", ...o,
});
const style = (o: Partial<Style> = {}) =>
  ({ id: "sty-1", code: "a", season: "SS27", name: "A", colours: [{ code: "x", name: "X" }], sizes: ["S"], cost: 100, status: "active", ...o }) as unknown as Style;
const SKU = "sku-a-x-s";

/** 00:30 IST on 2 Dec is 19:00 UTC on 1 Dec; 23:30 IST on 1 Dec is 18:00 UTC on 1 Dec. */
const AT_0030_IST_DEC2 = "2026-12-01T19:00:00.000Z";
const AT_2330_IST_DEC1 = "2026-12-01T18:00:00.000Z";

describe("as-of dates are local calendar days (IST)", () => {
  it("the zone is pinned to IST for these tests", () => {
    expect(new Date(AT_0030_IST_DEC2).getDate()).toBe(2);
  });
  it("a movement at 00:30 IST belongs to that local day, not to the UTC day before", () => {
    const ms = [mv({ at: AT_0030_IST_DEC2, qty: 5 })];
    expect(upTo(ms, "2026-12-01")).toEqual([]);
    expect(onHandRows(ms, "2026-12-01")).toEqual([]);
    expect(onHandRows(ms, "2026-12-02")).toEqual([{ skuId: "sku-a", locationId: "loc-s", state: "ready", qty: 5 }]);
  });
  it("a movement at 23:30 IST counts in that local day (the whole day is included)", () => {
    const ms = [mv({ at: AT_2330_IST_DEC1, qty: 4 })];
    expect(onHandRows(ms, "2026-12-01")[0]?.qty).toBe(4);
    expect(onHandRows(ms, "2026-11-30")).toEqual([]);
  });
  it("valuation as of a date follows the local day too", () => {
    const ms = [mv({ skuId: SKU, at: AT_0030_IST_DEC2, qty: 2 })];
    expect(valuationRows(ms, [style()], "2026-12-01")).toEqual([]);
    expect(valuationRows(ms, [style()], "2026-12-02")).toEqual([{ locationId: "loc-s", ownerId: "co-in", qty: 2, value: 200 }]);
  });
  it("the movements register range uses the local day at both ends", () => {
    const f = { from: "", to: "", kind: "" as const, locationId: "", skuId: "" };
    const ms = [mv({ id: "early", at: AT_0030_IST_DEC2 }), mv({ id: "late", at: AT_2330_IST_DEC1 })];
    expect(movementRegister(ms, { ...f, from: "2026-12-02", to: "2026-12-02" }).map((m) => m.id)).toEqual(["early"]);
    expect(movementRegister(ms, { ...f, from: "2026-12-01", to: "2026-12-01" }).map((m) => m.id)).toEqual(["late"]);
  });
});

describe("on hand edges", () => {
  it("as of a date before any movement is empty", () => {
    expect(onHandRows([mv({ qty: 3 })], "2020-01-01")).toEqual([]);
    expect(onHandRows([], "2026-12-01")).toEqual([]);
  });
  it("a reversal back to 0 drops the row", () => {
    expect(onHandRows([mv({ qty: 3 }), mv({ qty: -3, kind: "reversal" })], "2026-12-31")).toEqual([]);
  });
  it("keeps states apart and keeps every state (held, on-the-way)", () => {
    const rows = onHandRows([mv({ qty: 1 }), mv({ qty: 2, state: "held" }), mv({ qty: 3, state: "on-the-way" })], "2026-12-31");
    expect(rows.map((r) => [r.state, r.qty]).sort()).toEqual([["held", 2], ["on-the-way", 3], ["ready", 1]]);
  });
  it("keeps a negative balance visible (bad data needs a look)", () => {
    expect(onHandRows([mv({ qty: -2, kind: "adjustment" })], "2026-12-31")).toEqual([{ skuId: "sku-a", locationId: "loc-s", state: "ready", qty: -2 }]);
  });
  it("folding owners/bins that cancel out drops the row; fractions do not leave residue", () => {
    expect(onHandRows([mv({ qty: 2, ownerId: "co-in" }), mv({ qty: -2, ownerId: "co-sg", binId: "b1" })], "2026-12-31")).toEqual([]);
    expect(onHandRows([mv({ qty: 0.1 }), mv({ qty: 0.2, binId: "b" })], "2026-12-31")[0].qty).toBe(0.3);
  });
});

describe("movements register edges", () => {
  const f = { from: "", to: "", kind: "" as const, locationId: "", skuId: "" };
  const ms = [mv({ id: "1", at: "2026-12-01T06:00:00.000Z" }), mv({ id: "2", at: "2026-12-05T06:00:00.000Z", kind: "adjustment" })];
  it("from after to matches nothing", () => {
    expect(movementRegister(ms, { ...f, from: "2026-12-05", to: "2026-12-01" })).toEqual([]);
  });
  it("only from, or only to, is an open-ended range", () => {
    expect(movementRegister(ms, { ...f, from: "2026-12-02" }).map((m) => m.id)).toEqual(["2"]);
    expect(movementRegister(ms, { ...f, to: "2026-12-04" }).map((m) => m.id)).toEqual(["1"]);
  });
  it("an unknown kind or place matches nothing (no crash)", () => {
    expect(movementRegister(ms, { ...f, kind: "teleport" as never })).toEqual([]);
    expect(movementRegister(ms, { ...f, locationId: "loc-nowhere" })).toEqual([]);
  });
  it("an empty ledger gives an empty register", () => {
    expect(movementRegister([], f)).toEqual([]);
  });
  it("same timestamp: newer createdAt first; does not mutate the input order", () => {
    const same = [mv({ id: "a", createdAt: "2026-12-01T06:00:01Z" }), mv({ id: "b", createdAt: "2026-12-01T06:00:02Z" })];
    expect(movementRegister(same, f).map((m) => m.id)).toEqual(["b", "a"]);
    expect(same.map((m) => m.id)).toEqual(["a", "b"]);
  });
});

describe("stock-outs edges", () => {
  it("a store with no movements at all has no stock-out", () => {
    expect(stockOuts([mv({ locationId: "loc-other", qty: 1 })], ["loc-s"], ["sku-a"])).toEqual([]);
    expect(stockOuts([], ["loc-s"], ["sku-a"])).toEqual([]);
  });
  it("a SKU of a discontinued style (not in the active list) is not out", () => {
    expect(stockOuts([mv({ qty: 2 }), mv({ qty: -2, kind: "adjustment" })], ["loc-s"], [])).toEqual([]);
  });
  it("a store with only held stock is out (held is not ready)", () => {
    expect(stockOuts([mv({ qty: 5, state: "held" })], ["loc-s"], ["sku-a"])).toEqual([{ storeId: "loc-s", skuId: "sku-a" }]);
  });
  it("only on-the-way or reserved stock is still out", () => {
    expect(stockOuts([mv({ qty: 5, state: "on-the-way" })], ["loc-s"], ["sku-a"])).toHaveLength(1);
    expect(stockOuts([mv({ qty: 2 }), mv({ qty: -2, kind: "sale-reservation" }), mv({ qty: 2, state: "reserved", kind: "sale-reservation" })], ["loc-s"], ["sku-a"])).toHaveLength(1);
  });
  it("a reversal back to 0 is out; a later receipt clears it", () => {
    const back = [mv({ qty: 3 }), mv({ qty: -3, kind: "reversal" })];
    expect(stockOuts(back, ["loc-s"], ["sku-a"])).toHaveLength(1);
    expect(stockOuts([...back, mv({ qty: 1, kind: "transfer-in" })], ["loc-s"], ["sku-a"])).toEqual([]);
  });
  it("a negative ready balance counts as out; 0.001 ready is not out", () => {
    expect(stockOuts([mv({ qty: -1, kind: "adjustment" })], ["loc-s"], ["sku-a"])).toHaveLength(1);
    expect(stockOuts([mv({ qty: 0.001 })], ["loc-s"], ["sku-a"])).toEqual([]);
  });
  it("stock elsewhere does not save a store", () => {
    expect(stockOuts([mv({ qty: 1 }), mv({ qty: -1, kind: "transfer-out" }), mv({ locationId: "loc-w", qty: 50 })], ["loc-s"], ["sku-a"])).toEqual([{ storeId: "loc-s", skuId: "sku-a" }]);
  });
  it("many stores and many SKUs: one row per (store, SKU) that is out, none duplicated", () => {
    const stores = ["s1", "s2", "s3"];
    const skus = ["k1", "k2", "k3", "k4"];
    const ms = stores.flatMap((s) => skus.flatMap((k) => [mv({ locationId: s, skuId: k, qty: 2 }), mv({ locationId: s, skuId: k, qty: -2, kind: "adjustment" })]));
    const out = stockOuts([...ms, mv({ locationId: "s2", skuId: "k1", qty: 1 })], stores, skus);
    expect(out).toHaveLength(11);
    expect(new Set(out.map((o) => `${o.storeId}|${o.skuId}`)).size).toBe(11);
    expect(out).not.toContainEqual({ storeId: "s2", skuId: "k1" });
  });
  it("no stores or no active SKUs gives nothing", () => {
    expect(stockOuts([mv({ qty: -1 })], [], ["sku-a"])).toEqual([]);
    expect(stockOuts([mv({ qty: -1 })], ["loc-s"], [])).toEqual([]);
  });
});

describe("valuation edges", () => {
  it("cost 0 or a SKU with no style values at 0 but keeps the pieces", () => {
    const rows = valuationRows([mv({ skuId: SKU, qty: 3 }), mv({ skuId: "sku-unknown", qty: 2 })], [style({ cost: 0 })], "2026-12-31");
    expect(rows).toEqual([{ locationId: "loc-s", ownerId: "co-in", qty: 5, value: 0 }]);
  });
  it("a missing cost does not give NaN", () => {
    const rows = valuationRows([mv({ skuId: SKU, qty: 3 })], [style({ cost: undefined })], "2026-12-31");
    expect(Number.isNaN(rows[0].value)).toBe(false);
    expect(rows[0].value).toBe(0);
  });
  it("values every state, not only ready", () => {
    const rows = valuationRows([mv({ skuId: SKU, qty: 1 }), mv({ skuId: SKU, qty: 1, state: "held" }), mv({ skuId: SKU, qty: 1, state: "rejected" })], [style()], "2026-12-31");
    expect(rows).toEqual([{ locationId: "loc-s", ownerId: "co-in", qty: 3, value: 300 }]);
  });
  it("as of a date before any movement is empty", () => {
    expect(valuationRows([mv({ skuId: SKU, qty: 1 })], [style()], "2000-01-01")).toEqual([]);
  });
  it("a discontinued style still has value", () => {
    expect(valuationRows([mv({ skuId: SKU, qty: 2 })], [style({ status: "discontinued" })], "2026-12-31")[0].value).toBe(200);
  });
  it("splits by place and owner; fractional cost rounds to 3 decimals", () => {
    const rows = valuationRows([mv({ skuId: SKU, qty: 3 }), mv({ skuId: SKU, qty: 1, locationId: "loc-w" }), mv({ skuId: SKU, qty: 1, ownerId: "co-sg" })], [style({ cost: 0.1 })], "2026-12-31");
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.locationId === "loc-s" && r.ownerId === "co-in")?.value).toBe(0.3);
  });
});

describe("transfer register for every status", () => {
  const t = (status: TransferStatus, o: Partial<Transfer> = {}) =>
    ({ id: status, number: `TR-${status}`, status, fromLocationId: "w", toLocationId: "s", lines: [{ skuId: "a", qty: 5 }], ...o }) as Transfer;
  it("requested: nothing sent, received, missing or resolved", () => {
    expect(transferRegister([t("requested")])[0]).toMatchObject({ sent: 0, received: 0, missing: 0, resolved: 0 });
  });
  it("picked but not dispatched: nothing has been sent yet", () => {
    expect(transferRegister([t("picked", { lines: [{ skuId: "a", qty: 5, pickedQty: 4 }] })])[0]).toMatchObject({ sent: 0, missing: 0 });
  });
  it("cancelled after picking: nothing was sent", () => {
    expect(transferRegister([t("cancelled", { lines: [{ skuId: "a", qty: 5, pickedQty: 4 }] })])[0]).toMatchObject({ sent: 0, received: 0, missing: 0 });
  });
  it("dispatched: sent, nothing received, not missing yet", () => {
    expect(transferRegister([t("dispatched", { lines: [{ skuId: "a", qty: 5, pickedQty: 4 }] })])[0]).toMatchObject({ sent: 4, received: 0, missing: 0, resolved: 0 });
  });
  it("received in full: nothing missing", () => {
    expect(transferRegister([t("received", { lines: [{ skuId: "a", qty: 5, pickedQty: 4, receivedQty: 4 }] })])[0]).toMatchObject({ sent: 4, received: 4, missing: 0 });
  });
  it("received short: missing across lines, none resolved", () => {
    const r = transferRegister([t("received-short", { lines: [{ skuId: "a", qty: 5, pickedQty: 5, receivedQty: 3 }, { skuId: "b", qty: 2, pickedQty: 2, receivedQty: 1 }] })])[0];
    expect(r).toMatchObject({ sent: 7, received: 4, missing: 3, resolved: 0 });
  });
  it("closed: resolved = found + claimed + written off", () => {
    const r = transferRegister([
      t("closed", { lines: [{ skuId: "a", qty: 5, pickedQty: 5, receivedQty: 1 }], resolution: { lines: [{ skuId: "a", found: 1, claimed: 2, writtenOff: 1 }] } }),
    ])[0];
    expect(r).toMatchObject({ sent: 5, received: 1, missing: 4, resolved: 4 });
  });
  it("an empty list is empty; input order is not mutated", () => {
    expect(transferRegister([])).toEqual([]);
    const list = [t("requested", { number: "TR-000001" }), t("closed", { number: "TR-000002" })];
    expect(transferRegister(list).map((r) => r.transfer.number)).toEqual(["TR-000002", "TR-000001"]);
    expect(list.map((x) => x.number)).toEqual(["TR-000001", "TR-000002"]);
  });
});

describe("CSV of stock reports", () => {
  it("escapes commas, quotes and every formula prefix; numbers stay plain (negative pieces are not escaped)", () => {
    const csv = toCsv(["SKU", "Place", "Pieces", "Reason"], [
      ["ENZ-SS27-A-X-S", "Bandra, Mumbai", -2, 'said "lost"'],
      ["=1+1", "+91", 0, "-dash"],
      ["@SUM(A1)", "plain", 1.5, ""],
    ]);
    expect(csv.split("\r\n")).toEqual([
      "SKU,Place,Pieces,Reason",
      'ENZ-SS27-A-X-S,"Bandra, Mumbai",-2,"said ""lost"""',
      "'=1+1,'+91,0,'-dash",
      "'@SUM(A1),plain,1.5,",
    ]);
  });
});
