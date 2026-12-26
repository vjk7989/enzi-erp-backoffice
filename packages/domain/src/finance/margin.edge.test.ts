// E35.7 edges (R5, R6, ADR-257). Amounts are paise, worked out by hand. The day borders in India time are in the web test, whose clock is fixed to India.
import { describe, expect, it } from "vitest";

import type { Style } from "../product/style";
import { marginRows, WEBSITE, type MarginRow } from "./margin";
import type { CostEvent } from "./valuation";

const BANDRA = "loc-store-bandra";
const KHAN = "loc-store-khan";
const M = "sku-pace-tee-ember-m";
const L = "sku-pace-tee-ember-l";
const CREW = "sku-drift-crew-stone-s";
const styles = [{ code: "pace-tee", cost: 820 }, { code: "drift-crew", cost: 1290 }] as Style[];

type Input = Parameters<typeof marginRows>[0];
type Move = Input["movements"][number];
let seq = 0;
const buy = (skuId: string, date: string, qty: number, valueMinor: number): CostEvent => ({ companyId: "co-in", skuId, date, seq: seq++, kind: "receipt", qty, valueMinor });
const gone = (skuId: string, date: string, qty: number): CostEvent => ({ companyId: "co-in", skuId, date, seq: 1_000_000 + seq++, kind: "issue", qty });
const line = (skuId: string, qty: number, taxable: number) => ({ skuId, qty, taxable });
const till = (date: string, refId: string, ...lines: ReturnType<typeof line>[]) => ({ date, refType: "pos-sale", refId, lines });
const web = (date: string, ...lines: ReturnType<typeof line>[]) => ({ date, refType: "shipment", refId: "shp-1", lines });
const move = (kind: Move["kind"], day: string, skuId: string, qty: number, refType: string, locationId = BANDRA, ownerId = "co-in"): Move => ({ at: `${day}T06:00:00.000Z`, skuId, qty, ownerId, kind, refType, locationId });
const out = (day: string, skuId: string, qty: number, locationId = BANDRA) => move("sale", day, skuId, -qty, "pos-sale", locationId);
const shipped = (day: string, skuId: string, qty: number, locationId = "loc-bhiwandi") => move("sale", day, skuId, -qty, "sales-order", locationId);
const back = (day: string, skuId: string, qty: number, locationId = BANDRA) => move("sale-return", day, skuId, qty, "customer-return", locationId);

const base: Input = {
  invoices: [], notes: [], returns: [], movements: [], styles: [], stores: [BANDRA, KHAN],
  sales: [{ number: "BD-1", storeId: BANDRA }, { number: "KM-1", storeId: KHAN }],
  events: [buy(M, "2026-11-01", 100, 3_200_000), buy(L, "2026-11-01", 100, 3_500_000)], // 320.00 and 350.00 each
  from: "2026-12-01", to: "2026-12-31", by: "style",
};
const figures = (r: MarginRow) => [r.key, r.pieces, r.salesMinor, r.costMinor, r.marginMinor, r.marginPct];

describe("returns and exchanges", () => {
  it("a return in a later month takes off that month, at the average cost of the day it came back", () => {
    const { rows, total } = marginRows({
      ...base, by: "month", from: "2026-11-01",
      // 90 left at 320.00 = 28,800; 90 more at 400.00 = 36,000: 180 pieces, 64,800, average 360.00
      events: [buy(M, "2026-11-01", 100, 3_200_000), gone(M, "2026-11-20", 10), buy(M, "2026-12-01", 90, 3_600_000)],
      invoices: [till("2026-11-20", "BD-1", line(M, 10, 10_000))], movements: [out("2026-11-20", M, 10), back("2026-12-09", M, 1)],
      notes: [{ id: "cn-1", date: "2026-12-09", lines: [line(M, 1, 1_000)] }], returns: [{ creditNoteId: "cn-1", locationId: BANDRA }],
    });
    expect(rows.map((r) => figures(r).slice(0, 5))).toEqual([["2026-11", 10, 1_000_000, 320_000, 680_000], ["2026-12", -1, -100_000, -36_000, -64_000]]);
    expect(figures(total)).toEqual(["total", 9, 900_000, 284_000, 616_000, 68.4]);
  });

  it("a web order shipped by Bandra and returned in Khan Market: website plus, Khan minus, Bandra nothing (AC 3)", () => {
    const input: Input = {
      ...base, by: "place",
      invoices: [web("2026-12-05", line(M, 3, 3_000))], movements: [shipped("2026-12-05", M, 3, BANDRA), back("2026-12-09", M, 1, KHAN)],
      notes: [{ id: "cn-1", date: "2026-12-09", lines: [line(M, 1, 1_000)] }], returns: [{ creditNoteId: "cn-1", locationId: KHAN }],
    };
    expect(marginRows(input).rows.map((r) => figures(r).slice(0, 5))).toEqual([[WEBSITE, 3, 300_000, 96_000, 204_000], [KHAN, -1, -100_000, -32_000, -68_000]]);
    expect(marginRows({ ...input, place: BANDRA }).rows).toEqual([]);
    expect(marginRows({ ...input, by: "style", place: KHAN }).total).toMatchObject({ pieces: -1, salesMinor: -100_000, costMinor: -32_000 });
  });

  it("an even exchange of M for L: no sales, only the difference in cost, and no percent (AC 5)", () => {
    const { rows, total } = marginRows({
      ...base,
      invoices: [till("2026-12-09", "BD-1", line(L, 1, 1_000))], movements: [back("2026-12-09", M, 1), out("2026-12-09", L, 1)],
      notes: [{ id: "cn-1", date: "2026-12-09", lines: [line(M, 1, 1_000)] }], returns: [{ creditNoteId: "cn-1", locationId: BANDRA }],
    });
    expect(rows.map(figures)).toEqual([["pace-tee", 0, 0, 3_000, -3_000, null]]);
    expect(figures(total)).toEqual(["total", 0, 0, 3_000, -3_000, null]);
  });
});

describe("amounts", () => {
  it("a discounted line and the free piece of an offer count at their taxable value, not the MRP or the total with GST", () => {
    const priced = { ...line(M, 2, 1_499.25), listPrice: 2_499, unitPrice: 787.11, total: 1_574.22 };
    const { total } = marginRows({ ...base, invoices: [till("2026-12-05", "BD-1", priced, line(M, 1, 0))], movements: [out("2026-12-05", M, 2), out("2026-12-05", M, 1)] });
    expect(figures(total)).toEqual(["total", 3, 149_925, 96_000, 53_925, 36]); // 53,925 / 149,925 = 35.97%
  });

  it("three pieces bought for 100.00 and sold one a day cost 33.33, 33.34 and 33.33: exactly 100.00", () => {
    const days = ["2026-12-05", "2026-12-06", "2026-12-07"];
    const input: Input = {
      ...base, events: [buy(M, "2026-12-01", 3, 10_000), ...days.map((d) => gone(M, d, 1))],
      invoices: days.map((d, i) => till(d, "BD-1", line(M, 1, [33.33, 33.33, 33.34][i]!))), movements: days.map((d) => out(d, M, 1)),
    };
    // a one-day period also shows that both borders are included
    expect(days.map((d) => figures(marginRows({ ...input, from: d, to: d }).total).slice(2, 4))).toEqual([[3_333, 3_333], [3_333, 3_334], [3_334, 3_333]]);
    expect(figures(marginRows(input).total)).toEqual(["total", 3, 10_000, 10_000, 0, 0]);
  });

  it("invoiced but not shipped has sales and no cost; shipped but not invoiced has cost and no percent; a loss is below zero", () => {
    const { rows, total } = marginRows({
      ...base,
      events: [...base.events, buy("sku-aura-tee-bone-s", "2026-11-01", 10, 250_000)],
      invoices: [web("2026-12-05", line("sku-pulse-tank-navy-s", 1, 500)), till("2026-12-05", "BD-1", line(M, 2, 400))],
      movements: [out("2026-12-05", M, 2), shipped("2026-12-06", "sku-aura-tee-bone-s", 1)],
    });
    expect(rows.map(figures)).toEqual([
      ["pulse-tank", 1, 50_000, 0, 50_000, 100],
      ["pace-tee", 2, 40_000, 64_000, -24_000, -60],
      ["aura-tee", 0, 0, 25_000, -25_000, null],
    ]);
    expect(figures(total)).toEqual(["total", 3, 90_000, 89_000, 1_000, 1.1]);
  });
});

describe("cost not known, or the standard cost", () => {
  const sold = { ...base, invoices: [till("2026-12-05", "BD-1", line(M, 1, 200), line(CREW, 1, 3_000))], movements: [out("2026-12-05", M, 1), out("2026-12-05", CREW, 1)] };

  it("a line of unknown cost sorts after a loss, and the total's percent is on the known sales only", () => {
    const { rows, total } = marginRows(sold);
    expect(rows.map(figures)).toEqual([["pace-tee", 1, 20_000, 32_000, -12_000, -60], ["drift-crew", 1, 300_000, null, null, null]]);
    expect(figures(total)).toEqual(["total", 2, 320_000, 32_000, -12_000, -60]);
  });

  it("one unknown piece empties the whole line; with every line unknown the total has sales and no cost, margin or percent", () => {
    for (const by of ["style", "place", "month"] as const) {
      const { rows, total } = marginRows({ ...sold, by, events: by === "style" ? [] : base.events });
      expect(rows.map((r) => [r.costMinor, r.marginMinor, r.marginPct]), by).toEqual(rows.map(() => [null, null, null]));
      expect(figures(total), by).toEqual(["total", 2, 320_000, null, null, null]);
    }
  });

  it("sold before any receipt is at the standard cost and marked; a return takes the mark off only when it is at standard too", () => {
    const early: Input = { ...base, styles, events: [buy(M, "2026-12-05", 10, 400_000)], invoices: [till("2026-12-02", "BD-1", line(M, 3, 6_000))], movements: [out("2026-12-02", M, 3)] };
    expect(marginRows(early).total).toMatchObject({ costMinor: 246_000, standardPieces: 3 });
    expect(marginRows({ ...early, movements: [...early.movements, back("2026-12-03", M, 1)] }).total).toMatchObject({ costMinor: 164_000, standardPieces: 2 });
    // back after the receipt: 400.00 off, the three that left were still at 820.00
    expect(marginRows({ ...early, movements: [...early.movements, back("2026-12-09", M, 1)] }).total).toMatchObject({ costMinor: 206_000, standardPieces: 3 });
  });

  it("a line whose cost comes from the standard is marked even when one style went out and another came back", () => {
    const { rows, total } = marginRows({ ...base, by: "place", styles, events: [], movements: [out("2026-12-05", M, 1), back("2026-12-06", CREW, 1)] });
    // 820.00 out, 1,290.00 back, both standard
    expect(rows.map((r) => [r.key, r.costMinor])).toEqual([[BANDRA, -47_000]]);
    expect(rows[0]!.standardPieces).not.toBe(0);
    expect(total.standardPieces).not.toBe(0);
  });
});

it("the Singapore owner, transfers, losses and other references are left out", () => {
  const movements = [
    move("sale", "2026-12-05", M, -1, "sales-order", "loc-bhiwandi", "co-sg"),
    move("sale-return", "2026-12-05", M, 1, "customer-return", BANDRA, "co-sg"),
    move("transfer-out", "2026-12-05", M, -4, "transfer"),
    move("transfer-in", "2026-12-05", M, 4, "transfer", KHAN),
    move("adjustment", "2026-12-05", M, -1, "adjustment"),
    move("sale", "2026-12-05", M, -1, "sample"),
  ];
  expect(marginRows({ ...base, movements }).rows).toEqual([]);
  expect(figures(marginRows({ ...base, movements: [...movements, out("2026-12-05", M, 1)] }).total)).toEqual(["total", 0, 0, 32_000, -32_000, null]); // pieces are counted from invoices
});

it("the total is the same by style, place and month, and the places add up to it", () => {
  const input: Input = {
    ...base, styles, from: "2026-11-01",
    invoices: [till("2026-11-30", "BD-1", line(M, 2, 1_999.99)), till("2026-12-05", "KM-1", line(L, 1, 1_000.01), line(CREW, 1, 2_000)), web("2026-12-31", line(M, 1, 952.38))],
    movements: [out("2026-11-30", M, 2), out("2026-12-05", L, 1, KHAN), out("2026-12-05", CREW, 1, KHAN), shipped("2026-12-31", M, 1), back("2026-12-31", M, 1, KHAN)],
    notes: [{ id: "cn-1", date: "2026-12-31", lines: [line(M, 1, 952.38)] }], returns: [{ creditNoteId: "cn-1", locationId: KHAN }],
  };
  // sales 1,999.99 + 3,000.01; cost 2 x 320 + 350 + 1,290; the web order came back whole
  const total = ["total", 4, 500_000, 228_000, 272_000, 54.4];
  for (const by of ["style", "place", "month"] as const) expect(figures(marginRows({ ...input, by }).total), by).toEqual(total);
  const places = [BANDRA, KHAN, WEBSITE].map((place) => marginRows({ ...input, place }).total);
  expect(places.map((p) => [p.salesMinor, p.costMinor])).toEqual([[199_999, 64_000], [204_763, 132_000], [95_238, 32_000]]);
});

it.each([["a period without sales", "2027-01-01", "2027-01-31"], ["from after to", "2026-12-31", "2026-12-01"]])("%s: no lines and a total of zero without a percent", (_name, from, to) => {
  const r = marginRows({ ...base, from, to, invoices: [till("2026-12-05", "BD-1", line(M, 1, 1_000))], movements: [out("2026-12-05", M, 1)] });
  expect(r).toEqual({ rows: [], total: { key: "total", pieces: 0, salesMinor: 0, costMinor: 0, marginMinor: 0, marginPct: null, standardPieces: 0 } });
});
