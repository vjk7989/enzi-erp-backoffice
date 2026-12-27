import { describe, expect, it } from "vitest";

import { BUSINESS, marginRows, WEBSITE } from "./margin";
import type { CostEvent } from "./valuation";

const STORE = "loc-store-bandra";
const TEE = "sku-pace-tee-ember-m";
const at = (day: string) => `${day}T06:00:00.000Z`;
// 100 tees bought at 320.00
const events: CostEvent[] = [{ companyId: "co-in", skuId: TEE, date: "2026-11-01", seq: 0, kind: "receipt", qty: 100, valueMinor: 3_200_000 }];
const move = (kind: "sale" | "sale-return", day: string, qty: number, refType: string, locationId = STORE, skuId = TEE) => ({ at: at(day), skuId, qty, ownerId: "co-in", kind, refType, locationId });
const line = (qty: number, taxable: number, skuId = TEE) => ({ skuId, qty, taxable });
const base = { invoices: [], notes: [], returns: [], sales: [{ number: "BD-R-1", storeId: STORE }], stores: [STORE], movements: [], events, styles: [], from: "2026-12-01", to: "2026-12-31", by: "style" as const };
const sold = {
  ...base,
  invoices: [{ date: "2026-12-05", refType: "pos-sale", refId: "BD-R-1", lines: [line(10, 10_000)] }],
  notes: [{ id: "cn-1", date: "2026-12-09", lines: [line(1, 1_000)] }],
  returns: [{ creditNoteId: "cn-1", locationId: STORE }],
  movements: [move("sale", "2026-12-05", -10, "pos-sale"), move("sale-return", "2026-12-09", 1, "customer-return")],
};

describe("marginRows", () => {
  it("a delivery to a business and goods back from it are the place Business", () => {
    const { rows } = marginRows({
      ...base,
      by: "place",
      invoices: [{ number: "MH-B-2627-000001", date: "2026-12-05", refType: "business-delivery", refId: "BO-000001-1", lines: [line(10, 8_000)] }],
      notes: [{ id: "cn-1", date: "2026-12-09", originalInvoiceNumber: "MH-B-2627-000001", lines: [line(1, 800)] }],
      movements: [move("sale", "2026-12-05", -10, "business-delivery", "loc-bhiwandi"), move("sale-return", "2026-12-09", 1, "business-return", "loc-bhiwandi")],
    });
    expect(rows.map((r) => [r.key, r.pieces, r.salesMinor, r.costMinor])).toEqual([[BUSINESS, 9, 720_000, 288_000]]);
    expect(rows.map((r) => r.key)).not.toContain(WEBSITE);
  });

  it("10 tees, one back: sales 9,000, cost 2,880, margin 6,120, 68.0%", () => {
    const { rows, total } = marginRows(sold);
    const figures = { pieces: 9, salesMinor: 900_000, costMinor: 288_000, marginMinor: 612_000, marginPct: 68, standardPieces: 0 };
    expect(rows).toEqual([{ key: "pace-tee", ...figures }]);
    expect(total).toEqual({ key: "total", ...figures });
  });

  it("a web order returned in a store takes off the store, not the website (AC 3)", () => {
    const { rows } = marginRows({
      ...base,
      by: "place",
      invoices: [{ date: "2026-12-05", refType: "shipment", refId: "shp-1", lines: [line(2, 2_000)] }],
      notes: [{ id: "cn-1", date: "2026-12-09", lines: [line(1, 1_000)] }],
      returns: [{ creditNoteId: "cn-1", locationId: STORE }],
      // shipped from the store: still a website sale
      movements: [move("sale", "2026-12-05", -2, "sales-order"), move("sale-return", "2026-12-09", 1, "customer-return")],
    });
    expect(rows.map((r) => [r.key, r.salesMinor, r.costMinor, r.marginMinor])).toEqual([
      [WEBSITE, 200_000, 64_000, 136_000],
      [STORE, -100_000, -32_000, -68_000],
    ]);
  });

  it("invoiced in one month, shipped in the next: split as in the books, no percent without sales (AC 4, 5)", () => {
    const { rows, total } = marginRows({
      ...base,
      by: "month",
      from: "2026-11-01",
      invoices: [{ date: "2026-11-30", refType: "shipment", refId: "shp-1", lines: [line(1, 1_000)] }],
      movements: [move("sale", "2026-12-01", -1, "sales-order", "loc-bhiwandi")],
    });
    expect(rows.map((r) => [r.key, r.salesMinor, r.costMinor, r.marginPct])).toEqual([
      ["2026-11", 100_000, 0, 100],
      ["2026-12", 0, 32_000, null],
    ]);
    expect([total.salesMinor, total.costMinor, total.marginPct]).toEqual([100_000, 32_000, 68]);
  });

  it("an unknown cost empties that line and leaves it out of the total's cost and margin", () => {
    const other = "sku-drift-crew-stone-s";
    const { rows, total } = marginRows({
      ...sold,
      invoices: [...sold.invoices, { date: "2026-12-05", refType: "pos-sale", refId: "BD-R-1", lines: [line(1, 500, other)] }],
      movements: [...sold.movements, move("sale", "2026-12-05", -1, "pos-sale", STORE, other)],
    });
    expect(rows.map((r) => [r.key, r.costMinor, r.marginMinor, r.marginPct])).toEqual([
      ["pace-tee", 288_000, 612_000, 68],
      ["drift-crew", null, null, null],
    ]);
    expect([total.salesMinor, total.costMinor, total.marginMinor, total.marginPct]).toEqual([950_000, 288_000, 612_000, 68]);
  });

  it("a line with only returns shows no percent", () => {
    const { rows, total } = marginRows({ ...sold, from: "2026-12-06" });
    expect([rows[0]!.salesMinor, rows[0]!.marginPct, total.marginPct]).toEqual([-100_000, null, null]);
  });

  it("the place filter and the period limit both sales and cost", () => {
    expect(marginRows({ ...sold, place: WEBSITE }).rows).toEqual([]);
    expect(marginRows({ ...sold, from: "2026-12-06" }).total).toMatchObject({ salesMinor: -100_000, costMinor: -32_000 });
  });
});
