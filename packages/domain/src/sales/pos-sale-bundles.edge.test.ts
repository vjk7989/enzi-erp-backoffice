// E7.3 edge cases: bundle child lines in planSale — pricing isolation, one line per SKU, exact splits, bins, stock, launch rule, no regressions.
import { describe, expect, it } from "vitest";
import type { Bundle } from "../product/bundle";
import { skusOf, type Style } from "../product/style";
import type { Movement } from "../stock/ledger";
import type { Customer } from "./customer";
import { planSale, priceSaleLines, type SaleContext, type SaleInput } from "./pos-sale";

const AT = "2026-12-11T10:00:00.000Z";
const TODAY = "2026-12-11";
const style = (code: string, name: string, colours: string[], mrp: number, extra: Partial<Style> = {}): Style => ({
  id: `sty-${code}`, createdAt: AT, updatedAt: AT, code, name, category: "tops", gender: "unisex", season: "SS27",
  colours: colours.map((c) => ({ code: c, name: c[0]!.toUpperCase() + c.slice(1), swatch: "#000000" })),
  sizes: ["M"], mrp, memberPrice: mrp - 200, cost: 500, hsn: "6109", status: "active", ...extra,
});
const styles = [
  style("pace-tee", "Pace Tee", ["ember", "bone", "charcoal"], 2499),
  style("flex-jogger", "Flex Jogger", ["sage"], 3299),
  style("nova-hood", "Nova Hood", ["ink"], 4999, { launchOn: "2026-12-12" }),
];
const EMBER = "sku-pace-tee-ember-m";
const SAGE = "sku-flex-jogger-sage-m";
const BONE = "sku-pace-tee-bone-m";
const CHARCOAL = "sku-pace-tee-charcoal-m";
const INK = "sku-nova-hood-ink-m";
const bundles: Record<string, Pick<Bundle, "price" | "skuIds" | "status">> = {
  "bnd-run-kit": { price: 4999, skuIds: [EMBER, SAGE], status: "active" },
  "bnd-duo": { price: 4000, skuIds: [SAGE, BONE], status: "active" },
  "bnd-old": { price: 4000, skuIds: [EMBER, SAGE], status: "discontinued" },
  "bnd-early": { price: 6000, skuIds: [CHARCOAL, INK], status: "active" },
};
let n = 0;
const stock = (skuId: string, qty: number, binId?: string): Movement => ({
  id: `mv-${++n}`, createdAt: AT, updatedAt: AT, at: AT, skuId, locationId: "loc-bandra", state: "ready", ownerId: "co-in", qty, kind: "opening", by: "sys", ...(binId ? { binId } : {}),
});
const ctx = (over: Partial<SaleContext> = {}): SaleContext => ({
  session: { id: "ts1", storeId: "loc-bandra", openedAt: AT, openedBy: "A", float: 0, status: "open" },
  styleOf: (id) => styles.find((s) => skusOf(s).some((k) => k.id === id)),
  bundleOf: (id) => bundles[id],
  ledger: [stock(EMBER, 5), stock(SAGE, 5), stock(BONE, 5), stock(CHARCOAL, 5), stock(INK, 5)],
  points: [],
  credit: [],
  promotions: [{ id: "p1", name: "Ten", kind: "code", code: "TEN", pct: 30, styleCodes: [], startsOn: "2026-12-01", endsOn: "2026-12-31" }],
  today: TODAY,
  ...over,
});
const member: Customer = {
  id: "c1", phone: "+919820012345", addresses: [],
  member: { joinedAt: "2026-01-01", via: "store", otpVerifiedAt: "2026-01-01", tier: "member", consent: { whatsapp: true, email: true }, preferredChannel: "whatsapp" },
};
const guest: Customer = { id: "c2", phone: "+919820054321", addresses: [] };
const base: Omit<SaleInput, "tenders"> = { id: "s1", number: "BD-R-0001", at: AT, by: "A", lines: [] };
const cash = (amount: number) => [{ method: "cash" as const, amount }];
const ALREADY = (label: string) => `${label} is already in this sale. Sell the bundle in a separate sale.`;

describe("E7.3 planSale bundles — pricing isolation", () => {
  it("AC: member + live code lower the loose line but leave the bundle shares at 2,154.62 / 2,844.38", () => {
    const c = ctx();
    const loose = priceSaleLines([{ skuId: BONE, qty: 1 }], { at: AT, customer: member, code: "TEN" }, c);
    if (!loose.ok) throw new Error(loose.error);
    expect(loose.lines[0]).toMatchObject({ unitPrice: 1749.3, promotionId: "p1" }); // the 30% code is live for loose lines
    const r = planSale({ ...base, lines: [{ skuId: BONE, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: cash(20000), customer: member, code: "TEN" }, c);
    if (!r.ok) throw new Error(r.error);
    expect(r.sale.lines[0]).toEqual(loose.lines[0]); // loose first, priced exactly as alone
    expect(r.sale.lines.slice(1).map((l) => [l.skuId, l.unitPrice, l.promotionId, l.bundleId])).toEqual([
      [EMBER, 2154.62, undefined, "bnd-run-kit"],
      [SAGE, 2844.38, undefined, "bnd-run-kit"],
    ]);
  });

  it("AC: qty 2 totals exactly 9,998.00 and qty 3 exactly 14,997.00 (no paisa drift)", () => {
    for (const [qty, total] of [[2, 9998], [3, 14997]] as const) {
      const r = planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty }], tenders: cash(total) }, ctx());
      if (!r.ok) throw new Error(r.error);
      expect(r.sale.lines.map((l) => [l.qty, l.unitPrice])).toEqual([[qty, 2154.62], [qty, 2844.38]]);
      expect(r.sale.changeGiven).toBe(0);
      expect(r.sale.tenders).toEqual([{ method: "cash", amount: total }]);
    }
  });

  it("tender one paisa short of the bundle total is refused", () => {
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 2 }], tenders: cash(9997.99) }, ctx())).toEqual({
      ok: false,
      error: "Payments of ₹9997.99 do not cover the total of ₹9998.00",
    });
  });
});

describe("E7.3 planSale bundles — one line per SKU", () => {
  it("AC: a loose SKU that is also a bundle child is refused with the label sentence", () => {
    const r = planSale({ ...base, lines: [{ skuId: SAGE, qty: 1 }], bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: cash(20000) }, ctx());
    expect(r).toEqual({ ok: false, error: ALREADY("Flex Jogger · Sage · M") });
  });

  it("AC: two bundles sharing a SKU are refused, in either order", () => {
    const a = planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 1 }, { bundleId: "bnd-duo", qty: 1 }], tenders: cash(20000) }, ctx());
    const b = planSale({ ...base, bundles: [{ bundleId: "bnd-duo", qty: 1 }, { bundleId: "bnd-run-kit", qty: 1 }], tenders: cash(20000) }, ctx());
    expect(a).toEqual({ ok: false, error: ALREADY("Flex Jogger · Sage · M") });
    expect(b).toEqual({ ok: false, error: ALREADY("Flex Jogger · Sage · M") });
  });

  it("the same bundle listed twice merges into one line per child (qty summed)", () => {
    const r = planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 1 }, { bundleId: "bnd-run-kit", qty: 2 }], tenders: cash(14997) }, ctx());
    if (!r.ok) throw new Error(r.error);
    expect(r.sale.lines.map((l) => [l.skuId, l.qty])).toEqual([[EMBER, 3], [SAGE, 3]]);
  });
});

describe("E7.3 planSale bundles — input and lookups", () => {
  it.each([0, -1, 1.5])("refuses bundle qty %s", (qty) => {
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty }], tenders: cash(5000) }, ctx())).toEqual({ ok: false, error: "Sell a whole number of pieces above zero" });
  });

  it("an empty bundles list with no lines still needs an item", () => {
    expect(planSale({ ...base, bundles: [], tenders: cash(1) }, ctx())).toEqual({ ok: false, error: "Add at least one item" });
  });

  it("unknown, discontinued, and a context without bundleOf all give Unknown item <id>", () => {
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-x", qty: 1 }], tenders: cash(5000) }, ctx())).toEqual({ ok: false, error: "Unknown item bnd-x" });
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-old", qty: 1 }], tenders: cash(5000) }, ctx())).toEqual({ ok: false, error: "Unknown item bnd-old" });
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: cash(5000) }, ctx({ bundleOf: undefined }))).toEqual({ ok: false, error: "Unknown item bnd-run-kit" });
  });
});

describe("E7.3 planSale bundles — stock", () => {
  it("one saleOut per child per bin row, loose (no bin) first, then bins in order", () => {
    const ledger = [stock(EMBER, 1), stock(EMBER, 1, "bin-b"), stock(EMBER, 1, "bin-a"), stock(SAGE, 2, "bin-c"), stock(SAGE, 5, "bin-d")];
    const r = planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 3 }], tenders: cash(14997) }, ctx({ ledger }));
    if (!r.ok) throw new Error(r.error);
    expect(r.movements.map((m) => [m.skuId, m.binId, m.qty, m.kind, m.refType, m.refId])).toEqual([
      [EMBER, undefined, -1, "sale", "pos-sale", "s1"],
      [EMBER, "bin-a", -1, "sale", "pos-sale", "s1"],
      [EMBER, "bin-b", -1, "sale", "pos-sale", "s1"],
      [SAGE, "bin-c", -2, "sale", "pos-sale", "s1"],
      [SAGE, "bin-d", -1, "sale", "pos-sale", "s1"],
    ]);
  });

  it("boundary: the second child exactly at stock sells; one more is refused with that child's sentence", () => {
    const ledger = [stock(EMBER, 9), stock(SAGE, 2)];
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 2 }], tenders: cash(9998) }, ctx({ ledger })).ok).toBe(true);
    expect(planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 3 }], tenders: cash(14997) }, ctx({ ledger }))).toEqual({
      ok: false,
      error: `Not enough stock: ${SAGE} has 2 ready at this store, 3 asked for`,
    });
  });

  it("a child with no ready stock at all is refused (0 ready)", () => {
    const r = planSale({ ...base, bundles: [{ bundleId: "bnd-run-kit", qty: 1 }], tenders: cash(4999) }, ctx({ ledger: [stock(EMBER, 3)] }));
    expect(r).toEqual({ ok: false, error: `Not enough stock: ${SAGE} has 0 ready at this store, 1 asked for` });
  });
});

describe("E7.3 planSale bundles — launch rule", () => {
  it("a bundle with a not-yet-launched child is refused to a guest and a walk-in, sold to a member", () => {
    const sentence = "Nova Hood · Ink · M launches on 2026-12-12; until then only members can buy it";
    const input = { ...base, bundles: [{ bundleId: "bnd-early", qty: 1 }], tenders: cash(6000) };
    expect(planSale(input, ctx())).toEqual({ ok: false, error: sentence });
    expect(planSale({ ...input, customer: guest }, ctx())).toEqual({ ok: false, error: sentence });
    const m = planSale({ ...input, customer: member }, ctx());
    if (!m.ok) throw new Error(m.error);
    expect(m.sale.lines.map((l) => l.bundleId)).toEqual(["bnd-early", "bnd-early"]);
    expect(planSale(input, ctx({ today: "2026-12-12" })).ok).toBe(true); // launch day: everyone
  });
});

describe("E7.3 planSale bundles — no regression", () => {
  it("a cart without bundles plans identically with or without bundleOf / an empty bundles list", () => {
    const input: SaleInput = { ...base, lines: [{ skuId: BONE, qty: 2 }, { skuId: EMBER, qty: 1 }], tenders: cash(10000), customer: member, code: "TEN" };
    const before = planSale(input, ctx({ bundleOf: undefined }));
    expect(before.ok).toBe(true);
    expect(planSale(input, ctx())).toEqual(before);
    expect(planSale({ ...input, bundles: [] }, ctx())).toEqual(before);
    if (before.ok) expect(before.sale.lines.every((l) => !("bundleId" in l))).toBe(true);
  });
});
