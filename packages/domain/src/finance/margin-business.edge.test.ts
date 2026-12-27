// E26.11 edges: business deliveries and goods back in the margin report. Amounts by hand: 800 a piece without GST, cost 320.
import { describe, expect, it } from "vitest";

import { BUSINESS, marginRows, WEBSITE } from "./margin";
import type { CostEvent } from "./valuation";

const STORE = "loc-store-bandra";
const SKU = "sku-pace-tee-bone-m";
const line = (qty: number, taxable: number) => ({ skuId: SKU, qty, taxable });
const move = (kind: "sale" | "sale-return", day: string, qty: number, refType: string, locationId = "loc-bhiwandi", ownerId = "co-in") => ({ at: `${day}T06:00:00.000Z`, skuId: SKU, qty, ownerId, kind, locationId, refType });

/** Till 1 at 1,000 on 5 Dec; web 1 at 900 on 6 Dec; business 10 at 800 on 31 Dec, 1 of them back on 2 Jan. */
const world = {
  invoices: [
    { number: "MH-BD-1", date: "2026-12-05", refType: "pos-sale", refId: "BD-1", lines: [line(1, 1_000)] },
    { number: "MH-W-1", date: "2026-12-06", refType: "shipment", refId: "shp-1", lines: [line(1, 900)] },
    { number: "MH-B-1", date: "2026-12-31", refType: "business-delivery", refId: "BO-000001-1", lines: [line(10, 8_000)] },
  ],
  notes: [{ id: "cn-b", date: "2027-01-02", originalInvoiceNumber: "MH-B-1", lines: [line(1, 800)] }],
  returns: [],
  sales: [{ number: "BD-1", storeId: STORE }],
  stores: [STORE],
  movements: [
    move("sale", "2026-12-05", -1, "pos-sale", STORE),
    move("sale", "2026-12-06", -1, "sales-order"),
    move("sale", "2026-12-31", -10, "business-delivery"),
    move("sale-return", "2027-01-02", 1, "business-return"),
  ],
  events: [{ kind: "receipt", skuId: SKU, companyId: "co-in", date: "2026-11-30", seq: 1, qty: 100, valueMinor: 3_200_000 }] as CostEvent[],
  styles: [],
  from: "2026-12-01",
  to: "2027-01-31",
};
const figures = (r: { pieces: number; salesMinor: number; costMinor: number | null; marginMinor: number | null }) => [r.pieces, r.salesMinor, r.costMinor, r.marginMinor];
const places = (over: object = {}) => Object.fromEntries(marginRows({ ...world, by: "place", ...over }).rows.map((r) => [r.key, figures(r)]));

describe("business in the margin report", () => {
  it("stands beside the store and the website, whose figures do not change by it (AC2)", () => {
    const without = places({ invoices: world.invoices.slice(0, 2), notes: [], movements: world.movements.slice(0, 2) });
    expect(without).toEqual({ [STORE]: [1, 100_000, 32_000, 68_000], [WEBSITE]: [1, 90_000, 32_000, 58_000] });
    expect(places()).toEqual({ ...without, [BUSINESS]: [9, 720_000, 288_000, 432_000] });
  });

  it("goods back in January are January's and still Business, though the invoice is outside the period", () => {
    expect(places({ from: "2027-01-01" })).toEqual({ [BUSINESS]: [-1, -80_000, -32_000, -48_000] });
    expect(places({ to: "2026-12-31" })[BUSINESS]).toEqual([10, 800_000, 320_000, 480_000]);
  });

  it("chosen as the place, only business counts, by style and by month", () => {
    expect(figures(marginRows({ ...world, by: "style", place: BUSINESS }).total)).toEqual([9, 720_000, 288_000, 432_000]);
    expect(marginRows({ ...world, by: "month", place: BUSINESS }).rows.map((r) => [r.key, ...figures(r)])).toEqual([
      ["2026-12", 10, 800_000, 320_000, 480_000],
      ["2027-01", -1, -80_000, -32_000, -48_000],
    ]);
  });
});
