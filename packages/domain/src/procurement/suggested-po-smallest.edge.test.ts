import { describe, expect, it } from "vitest";
import type { Supplier } from "../masters";
import { belowMoqText, buyingMoq, type PriceListEntry } from "./price-list";
import { draftPos, type PickedBuy } from "./suggested-po";

/* Edge cases for E34.2: the sentence, and where it lands in the draft order's note. */

const row = (over: Partial<PriceListEntry> = {}) =>
  ({ supplierId: "s1", materialId: "m1", rate: 10, currency: "INR", validFrom: "2026-01-01", moq: 500, ...over }) as PriceListEntry;
const pick = (over: Partial<PickedBuy> = {}): PickedBuy => ({
  materialId: "m1", materialCode: "FAB-1", locationId: "loc-a", uom: "kg", suggestedQty: 300, defaultSupplierId: "s1", why: "Below min.", qty: 300, supplierId: "s1", ...over,
});
const notes = (picked: PickedBuy[], priceLists: PriceListEntry[]) => {
  const r = draftPos(picked, {
    suppliers: ["s1", "s2"].map((id) => ({ id, name: `Name ${id}`, currency: "INR", paymentTerms: "Net 30", status: "active" }) as Supplier),
    priceLists, pos: [], fx: [], user: { id: "u1", name: "Asha" }, at: "2026-12-18T10:00:00.000Z", today: "2026-12-18", companyOf: () => "co-in",
  });
  if (!r.ok) throw new Error(r.error);
  return r.orders.map((o) => o.notes);
};
const SENTENCE = "Below the supplier's smallest order of 500 kg.";

describe("edge: the smallest order in the draft's note", () => {
  it("only pieces are rounded up, and the limit itself is not below", () => {
    for (const [uom, want, under] of [["pcs", 13, 12], ["m", 12.5, 12.49], ["kg", 12.5, 12.49], ["roll", 12.5, 12.49]] as const) {
      const moq = buyingMoq([row({ moq: 12.5 })], "s1", "m1", uom, "2026-12-18");
      expect(moq, uom).toBe(want);
      expect(belowMoqText(under, moq, uom)).toBe(`Below the supplier's smallest order of ${want} ${uom}`);
      expect(belowMoqText(want, moq, uom)).toBeUndefined();
    }
    for (const q of [0, -1, NaN]) expect(belowMoqText(q, 500, "kg")).toBeUndefined();
    expect(belowMoqText(1, undefined, "kg")).toBeUndefined();
  });

  it("follows the supplier bought from, not the suggested one", () => {
    const lists = [row(), row({ supplierId: "s2", moq: 200 })];
    expect(notes([pick()], lists)[0]).toContain(SENTENCE);
    expect(notes([pick({ supplierId: "s2", overrideReason: "Faster" })], lists)[0]).not.toContain("smallest order");
  });

  it("in one order with two lines, only the line below it says so", () => {
    const all = notes([pick(), pick({ materialId: "m2", materialCode: "FAB-2" })], [row(), row({ materialId: "m2", moq: 300 })]);
    expect(all).toHaveLength(1);
    expect(all[0].split("smallest order")).toHaveLength(2);
    expect(all[0].indexOf(SENTENCE)).toBeLessThan(all[0].indexOf("FAB-2"));
  });

  it("a row that ended yesterday or starts tomorrow says nothing; its last day still counts", () => {
    const on = (over: Partial<PriceListEntry>) => notes([pick()], [row(over)])[0].includes(SENTENCE);
    expect([on({ validTo: "2026-12-17" }), on({ validTo: "2026-12-18" }), on({ validFrom: "2026-12-18" }), on({ validFrom: "2026-12-19" })]).toEqual([false, true, true, false]);
  });
});
