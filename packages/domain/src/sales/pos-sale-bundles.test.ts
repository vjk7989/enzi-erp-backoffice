import { describe, expect, it } from "vitest";
import type { Bundle } from "../product/bundle";
import { skusOf, type Style } from "../product/style";
import type { Movement } from "../stock/ledger";
import type { Customer } from "./customer";
import { planSale, type SaleContext } from "./pos-sale";

const AT = "2026-12-11T10:00:00.000Z";
const style = (code: string, name: string, colours: string[], mrp: number): Style => ({
  id: `sty-${code}`, createdAt: AT, updatedAt: AT, code, name, category: "tops", gender: "unisex", season: "SS27",
  colours: colours.map((c) => ({ code: c, name: c[0]!.toUpperCase() + c.slice(1), swatch: "#000000" })),
  sizes: ["M"], mrp, memberPrice: mrp - 200, cost: 500, hsn: "6109", status: "active",
});
const styles = [style("pace-tee", "Pace Tee", ["ember", "bone", "charcoal"], 2499), style("flex-jogger", "Flex Jogger", ["sage"], 3299)];
const EMBER = "sku-pace-tee-ember-m";
const SAGE = "sku-flex-jogger-sage-m";
const BONE = "sku-pace-tee-bone-m";
const bundles: Record<string, Pick<Bundle, "price" | "skuIds" | "status">> = {
  "bnd-run-kit": { price: 4999, skuIds: [EMBER, SAGE], status: "active" },
  "bnd-duo": { price: 4000, skuIds: [EMBER, BONE], status: "active" },
  "bnd-old": { price: 4000, skuIds: [EMBER, SAGE], status: "discontinued" },
};
const stock = (skuId: string, qty: number): Movement => ({ id: `mv-${skuId}`, createdAt: AT, updatedAt: AT, at: AT, skuId, locationId: "loc-bandra", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys" });
const ctx: SaleContext = {
  session: { id: "ts1", storeId: "loc-bandra", openedAt: AT, openedBy: "A", float: 0, status: "open" },
  styleOf: (id) => styles.find((s) => skusOf(s).some((k) => k.id === id)),
  bundleOf: (id) => bundles[id],
  ledger: [stock(EMBER, 3), stock(SAGE, 3), stock(BONE, 3)],
  points: [],
  credit: [],
  promotions: [{ id: "p1", name: "Ten", kind: "code", code: "TEN", pct: 10, styleCodes: [], startsOn: "2026-12-01", endsOn: "2026-12-31" }],
};
const member: Customer = {
  id: "c1", phone: "+919820012345", addresses: [],
  member: { joinedAt: "2026-01-01", via: "store", otpVerifiedAt: "2026-01-01", tier: "member", consent: { whatsapp: true, email: true }, preferredChannel: "whatsapp" },
};
const base = { id: "s1", number: "BD-R-0001", at: AT, by: "A", lines: [] };
const card = (amount: number) => [{ method: "card" as const, amount }];

describe("planSale with bundles", () => {
  it("sells each child at its share of the bundle price, while a loose line gets the code offer", () => {
    const r = planSale({ ...base, lines: [{ skuId: BONE, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 2 }], tenders: card(12247.1), customer: member, code: "TEN" }, ctx);
    if (!r.ok) throw new Error(r.error);
    expect(r.sale.lines).toEqual([
      { skuId: BONE, qty: 1, unitPrice: 2249.1, listPrice: 2499, promotionId: "p1" },
      { skuId: EMBER, qty: 2, unitPrice: 2154.62, listPrice: 2499, bundleId: "bnd-run-kit" },
      { skuId: SAGE, qty: 2, unitPrice: 2844.38, listPrice: 3299, bundleId: "bnd-run-kit" },
    ]);
    expect(r.movements.map((m) => [m.skuId, m.qty, m.kind, m.refType])).toEqual([[BONE, -1, "sale", "pos-sale"], [EMBER, -2, "sale", "pos-sale"], [SAGE, -2, "sale", "pos-sale"]]);
  });

  it("refuses a SKU that would be on two lines", () => {
    const sentence = "Pace Tee · Ember · M is already in this sale. Sell the bundle in a separate sale.";
    const loose = planSale({ ...base, lines: [{ skuId: EMBER, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: card(9999) }, ctx);
    const two = planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 1 }, { bundleId: "bnd-duo", qty: 1 }], tenders: card(9999) }, ctx);
    expect(loose).toEqual({ ok: false, error: sentence });
    expect(two).toEqual({ ok: false, error: sentence });
  });

  it("refuses an unknown or discontinued bundle, and a child short of stock", () => {
    for (const bundleId of ["bnd-x", "bnd-old"]) {
      expect(planSale({ ...base, bundles: [{ bundleId, qty: 1 }], tenders: card(9999) }, ctx)).toEqual({ ok: false, error: `Unknown item ${bundleId}` });
    }
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 4 }], tenders: card(19996) }, ctx)).toEqual({
      ok: false,
      error: `Not enough stock: ${EMBER} has 3 ready at this store, 4 asked for`,
    });
  });
});
