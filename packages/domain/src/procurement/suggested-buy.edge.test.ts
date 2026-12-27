import { describe, expect, it } from "vitest";
import type { Material } from "../masters";
import type { Order } from "../sales/order";
import { STOCK_STATES } from "../stock/ledger";
import type { PriceListEntry } from "./price-list";
import { PO_STATUSES, type PurchaseOrder } from "./purchase-order";
import { ReorderLevelSchema, reorderLevelProblems, suggestBuys, type SuggestBuysInput, type SuggestedBuy } from "./suggested-buy";

const LOC = "loc-bhiwandi";
const t = "2026-01-01T00:00:00.000Z";
/** Midday UTC keeps the local calendar day the same in any time zone from UTC-11 to UTC+11. */
const day = (d: string) => `${d}T12:00:00.000Z`;
const mat = (o: Partial<Material> & { id: string }): Material => ({ createdAt: t, updatedAt: t, kind: "fabric", code: o.id.toUpperCase(), name: o.id, uom: "kg", ...o });
const mv = (skuId: string, qty: number, o: Record<string, unknown> = {}) => ({ skuId, locationId: LOC, state: "ready" as const, ownerId: "co-in", qty, kind: "receipt" as const, at: day("2026-06-10"), ...o });
type Po = SuggestBuysInput["pos"][number];
const po = (o: { materialId?: string; qty?: number; rate?: number; received?: number; cancelledQty?: number; status?: PurchaseOrder["status"]; supplierId?: string; orderDate?: string; createdAt?: string; deliverToId?: string; kind?: PurchaseOrder["kind"]; uom?: Material["uom"] } = {}): Po =>
  ({
    status: o.status ?? "sent",
    supplierId: o.supplierId ?? "sup-a",
    deliverToId: o.deliverToId ?? LOC,
    orderDate: o.orderDate ?? "2026-06-01",
    createdAt: o.createdAt ?? t,
    ...(o.kind ? { kind: o.kind } : {}),
    lines: [{ id: "l", materialId: o.materialId ?? "mat-jer", qty: o.qty ?? 920, uom: o.uom ?? ("kg" as const), rate: o.rate ?? 100, taxPct: 5, tolerancePct: 5, dueDate: "2026-07-01", receivedQty: o.received ?? 0, invoicedQty: 0, ...(o.cancelledQty !== undefined ? { cancelledQty: o.cancelledQty } : {}) }],
  }) as Po;
const line = (skuId: string, qty: number, o: Partial<Order["lines"][number]> = {}) => ({ skuId, qty, unitPrice: 1, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...o });
const order = (number: string, lines: Order["lines"]) => ({ number, lines });
const lvl = (min: number, max: number, materialId = "mat-jer", locationId = LOC) => ({ materialId, locationId, min, max });
const pl = (o: Partial<PriceListEntry> & { rate: number }): PriceListEntry => ({ id: `p${o.rate}`, createdAt: t, updatedAt: t, supplierId: "sup-a", materialId: "mat-jer", currency: "INR", validFrom: "2026-01-01", ...o });
const base = (o: Partial<SuggestBuysInput> = {}): SuggestBuysInput => ({
  levels: [lvl(1500, 2500)],
  materials: [mat({ id: "mat-jer", preferredSupplierId: "sup-a" })],
  suppliers: [{ id: "sup-a" }, { id: "sup-b" }, { id: "sup-c" }],
  ledger: [],
  pos: [],
  orders: [],
  priceLists: [],
  today: "2026-06-15",
  ownerOf: () => "co-in",
  ...o,
});
const one = (i: SuggestBuysInput): SuggestedBuy => {
  const out = suggestBuys(i);
  expect(out).toHaveLength(1);
  return out[0]!;
};
const hoodie = mat({ id: "mat-gar-hoodie", kind: "garment", uom: "pcs", styleCode: "shift-hoodie", colourCode: "ember", preferredSupplierId: "sup-b" });
const sku = (size: string, colour = "ember", style = "shift-hoodie") => `sku-${style}-${colour}-${size}`;
const XXL = sku("xxl");
const gar = (o: Partial<SuggestBuysInput> = {}) => base({ materials: [hoodie], levels: [], ...o });

describe("trigger boundaries (R3, D4, D5)", () => {
  it("position exactly at min gives no line", () => {
    expect(suggestBuys(base({ ledger: [mv("mat-jer", 1500)] }))).toEqual([]);
  });
  it("position at min - 0.001 kg gives a line rounded up to a whole unit", () => {
    const b = one(base({ ledger: [mv("mat-jer", 1499.999)] }));
    expect(b.inputs.position).toBe(1499.999);
    expect(b.qty).toBe(1001);
    expect(Number.isInteger(b.qty)).toBe(true);
  });
  it("float noise that sums exactly to min gives no line", () => {
    const i = base({ levels: [lvl(0.3, 1)], ledger: [mv("mat-jer", 0.1), mv("mat-jer", 0.2)] });
    expect(suggestBuys(i)).toEqual([]);
  });
  it("float noise in max - position does not round up an extra unit", () => {
    const b = one(base({ levels: [lvl(1, 10.3)], ledger: [mv("mat-jer", 0.3)] }));
    expect(b.qty).toBe(10);
  });
  it("pcs quantities round up too", () => {
    const m = mat({ id: "mat-btn", uom: "pcs" });
    const b = one(base({ materials: [m], levels: [lvl(5, 10, "mat-btn")], ledger: [mv("mat-btn", 3.4)] }));
    expect(b).toMatchObject({ uom: "pcs", qty: 7 });
  });
  it("max = min: one below gives the gap, at min gives none", () => {
    expect(one(base({ levels: [lvl(100, 100)], ledger: [mv("mat-jer", 99)] })).qty).toBe(1);
    expect(suggestBuys(base({ levels: [lvl(100, 100)], ledger: [mv("mat-jer", 100)] }))).toEqual([]);
  });
  it("level 0/0 on a garment at the web place with waiting orders buys the shortfall as order-shortage", () => {
    const i = gar({ levels: [lvl(0, 0, "mat-gar-hoodie")], orders: [order("ENZ-1", [line(XXL, 2)])] });
    expect(one(i)).toMatchObject({ source: "order-shortage", qty: 2, inputs: { waiting: 2, position: -2, min: 0, max: 0 } });
    expect(suggestBuys({ ...i, ledger: [mv(XXL, 2)] })).toEqual([]);
  });
  it("level 0/0 and nothing at all gives no line", () => {
    expect(suggestBuys(base({ levels: [lvl(0, 0)] }))).toEqual([]);
  });
  it("no level: waiting covered exactly by on order gives no line, one short gives 1", () => {
    const i = gar({ orders: [order("ENZ-1", [line(XXL, 3)])] });
    expect(suggestBuys({ ...i, pos: [po({ materialId: "mat-gar-hoodie", qty: 3 })] })).toEqual([]);
    expect(one({ ...i, pos: [po({ materialId: "mat-gar-hoodie", qty: 2 })] }).qty).toBe(1);
  });
});

describe("on order by PO status (R2, AC 7)", () => {
  const counted = PO_STATUSES.filter((s) => !["cancelled", "received", "closed"].includes(s));
  it("the counted set is every status but cancelled, received and closed", () => {
    expect(counted).toEqual(["draft", "pending-approval", "sent", "materials-issued", "confirmed", "in-production", "shipped", "partly-received"]);
  });
  for (const status of PO_STATUSES) {
    const expected = counted.includes(status) ? 100 : 0;
    it(`${status} counts ${expected}`, () => {
      expect(one(base({ pos: [po({ qty: 100, status })] })).inputs.onOrder).toBe(expected);
    });
  }
  it("a job-work PO line for the material counts as on order", () => {
    expect(one(base({ pos: [po({ qty: 100, kind: "job-work", status: "in-production" })] })).inputs.onOrder).toBe(100);
  });
  it("a PO delivering to another place is not counted here", () => {
    expect(one(base({ pos: [po({ qty: 100, deliverToId: "loc-other" })] })).inputs.onOrder).toBe(0);
  });
  it("a PO line for another material is not counted", () => {
    expect(one(base({ pos: [po({ qty: 100, materialId: "mat-other" })] })).inputs.onOrder).toBe(0);
  });
  it("a partly received line counts only the open part, net of cancelled qty", () => {
    expect(one(base({ pos: [po({ qty: 100, received: 30, cancelledQty: 20, status: "partly-received" })] })).inputs.onOrder).toBe(50);
  });
  it("an over-received open line counts 0, never negative", () => {
    expect(one(base({ pos: [po({ qty: 100, received: 105, status: "partly-received" })] })).inputs.onOrder).toBe(0);
  });
});

describe("stock states and owner (R2)", () => {
  it("stock owned by another company at the place is not counted in any state", () => {
    const ledger = STOCK_STATES.map((state) => mv("mat-jer", 10, { state, ownerId: "co-sg" }));
    expect(one(base({ ledger })).inputs).toMatchObject({ ready: 0, inspection: 0, onTheWay: 0, position: 0 });
  });
  it("ownerOf is asked per place", () => {
    const ledger = [mv("mat-jer", 7, { ownerId: "co-in" }), mv("mat-jer", 9, { locationId: "loc-sg", ownerId: "co-sg" }), mv("mat-jer", 50, { locationId: "loc-sg", ownerId: "co-in" })];
    const out = suggestBuys(base({ levels: [lvl(100, 200), lvl(100, 200, "mat-jer", "loc-sg")], ledger, ownerOf: (l) => (l === "loc-sg" ? "co-sg" : "co-in") }));
    expect(out.map((b) => [b.locationId, b.inputs.ready])).toEqual([
      [LOC, 7],
      ["loc-sg", 9],
    ]);
  });
  it("only ready, awaiting-inspection and on-the-way add to position", () => {
    const ledger = STOCK_STATES.map((state, n) => mv("mat-jer", 10 ** n, { state }));
    const b = one(base({ ledger }));
    expect(STOCK_STATES).toEqual(["on-the-way", "awaiting-inspection", "ready", "reserved", "held", "rejected", "rework"]);
    expect(b.inputs).toMatchObject({ onTheWay: 1, inspection: 10, ready: 100, position: 111 });
  });
  it("stock at another place is not counted", () => {
    expect(one(base({ ledger: [mv("mat-jer", 10, { locationId: "loc-other" })] })).inputs.ready).toBe(0);
  });
  it("garment: other states and other owners are not counted", () => {
    const ledger = [...STOCK_STATES.map((state) => mv(XXL, 1, { state })), mv(XXL, 50, { ownerId: "co-sg" })];
    const b = one(gar({ levels: [lvl(10, 20, "mat-gar-hoodie")], ledger }));
    expect(b.inputs).toMatchObject({ ready: 1, inspection: 1, onTheWay: 1, position: 3 });
  });
});

describe("garments (R2, D9, D10, AC 4)", () => {
  it("SKUs of another colour or another style are excluded from stock and waiting", () => {
    const ledger = [mv(sku("m", "stone"), 5), mv(sku("m", "ember", "shift-tee"), 5), mv(sku("m"), 1)];
    const orders = [order("A", [line(sku("s", "stone"), 4), line(sku("s", "ember", "shift-tee"), 4), line(sku("s"), 3)])];
    const b = one(gar({ ledger, orders }));
    expect(b.inputs).toMatchObject({ ready: 1, waiting: 3, position: -2 });
    expect(b.qty).toBe(2);
  });
  it("a cancelled order is excluded", () => {
    expect(suggestBuys(gar({ orders: [order("A", [line(XXL, 2, { cancelledQty: 2 }), line(sku("m"), 1, { cancelledQty: 1 })])] }))).toEqual([]);
  });
  it("a fully shipped line is excluded, the rest of the order still counts", () => {
    const b = one(gar({ orders: [order("A", [line(XXL, 2, { shippedQty: 2 }), line(sku("m"), 3, { shippedQty: 1 })])] }));
    expect(b.inputs.waiting).toBe(2);
    expect(b.why).toBe("Orders A wait for 2 pieces (M 2); 0 ready; 0 on order.");
  });
  it("an order with nothing waiting for this garment is not named", () => {
    const b = one(gar({ orders: [order("ENZ-1", [line(XXL, 1, { reservedQty: 1 })]), order("ENZ-2", [line(XXL, 1)])] }));
    expect(b.why).toBe("Orders ENZ-2 wait for 1 piece (XXL 1); 0 ready; 0 on order.");
  });
  it("waiting across 2 orders and 3 sizes names both orders sorted by number and sizes in size order", () => {
    const orders = [order("ENZ-100232", [line(XXL, 1), line(sku("xs"), 2)]), order("ENZ-100231", [line(sku("m"), 3), line(XXL, 4)])];
    const b = one(gar({ orders, ledger: [mv(sku("l"), 1)], pos: [po({ materialId: "mat-gar-hoodie", qty: 2 })] }));
    expect(b.why).toBe("Orders ENZ-100231, ENZ-100232 wait for 10 pieces (XS 2, M 3, XXL 5); 1 ready; 2 on order.");
    expect(b.qty).toBe(7);
  });
  it("order names are sorted whatever the input order, and the inputs are not reordered", () => {
    const orders = [order("ENZ-100240", [line(XXL, 1)]), order("ENZ-100210", [line(XXL, 1)]), order("ENZ-100225", [line(XXL, 1)])];
    const expected = "Orders ENZ-100210, ENZ-100225, ENZ-100240 wait for 3 pieces (XXL 3); 0 ready; 0 on order.";
    expect(one(gar({ orders })).why).toBe(expected);
    expect(one(gar({ orders: [...orders].reverse() })).why).toBe(expected);
    expect(orders.map((o) => o.number)).toEqual(["ENZ-100240", "ENZ-100210", "ENZ-100225"]);
  });
  it("a garment without a colour code is skipped", () => {
    const g = mat({ id: "mat-g", kind: "garment", uom: "pcs", styleCode: "shift-hoodie" });
    expect(suggestBuys(base({ materials: [g], levels: [lvl(5, 9, "mat-g")], orders: [order("A", [line(XXL, 2)])] }))).toEqual([]);
  });
  it("waiting orders never make a line for a non-garment material", () => {
    const m = mat({ id: "mat-x", styleCode: "shift-hoodie", colourCode: "ember" });
    expect(suggestBuys(base({ materials: [m], levels: [], orders: [order("A", [line(XXL, 2)])] }))).toEqual([]);
  });
  it("a material SKU in an order line is ignored", () => {
    expect(suggestBuys(gar({ orders: [order("A", [line("mat-gar-hoodie", 2)])] }))).toEqual([]);
  });
  it("a level for a garment at the web place keeps its min and max (one line, not two)", () => {
    const b = one(gar({ levels: [lvl(1, 3, "mat-gar-hoodie")], orders: [order("A", [line(XXL, 9)])] }));
    expect(b.inputs).toMatchObject({ min: 1, max: 3, waiting: 9 });
  });
});

describe("source precedence (R3)", () => {
  const levels = [lvl(10, 20, "mat-gar-hoodie")];
  it("waiting = supply stays reorder-level", () => {
    const b = one(gar({ levels, ledger: [mv(sku("m"), 1)], pos: [po({ materialId: "mat-gar-hoodie", qty: 2 })], orders: [order("A", [line(XXL, 3)])] }));
    expect(b).toMatchObject({ source: "reorder-level", qty: 20, inputs: { position: 0 } });
    expect(b.why).toContain("3 waiting in orders");
  });
  it("waiting = supply + 1 becomes order-shortage with the orders sentence", () => {
    const b = one(gar({ levels, ledger: [mv(sku("m"), 1)], pos: [po({ materialId: "mat-gar-hoodie", qty: 2 })], orders: [order("A", [line(XXL, 4)])] }));
    expect(b).toMatchObject({ source: "order-shortage", qty: 21, inputs: { position: -1 } });
    expect(b.why).toBe("Orders A wait for 4 pieces (XXL 4); 1 ready; 2 on order.");
  });
  it("inspection and on the way count as supply for the boundary", () => {
    const ledger = [mv(sku("m"), 1, { state: "awaiting-inspection" }), mv(sku("m"), 1, { state: "on-the-way" })];
    expect(one(gar({ levels, ledger, orders: [order("A", [line(XXL, 2)])] })).source).toBe("reorder-level");
    expect(one(gar({ levels, ledger, orders: [order("A", [line(XXL, 3)])] })).source).toBe("order-shortage");
  });
});

describe("why sentences (R4, AC 5)", () => {
  it("en-IN grouping for lakh-sized numbers", () => {
    const b = one(base({ levels: [lvl(1234567, 2000000)], ledger: [mv("mat-jer", 1500)] }));
    expect(b.why).toBe("Below reorder level: 1,500 ready, 0 on order, position 1,500 kg; minimum 12,34,567, maximum 20,00,000. Used 0 kg in 28 days.");
  });
  it("inspection, on the way and waiting appear only when above 0", () => {
    const ledger = [mv("mat-jer", 5, { state: "awaiting-inspection" }), mv("mat-jer", -5, { state: "awaiting-inspection" }), mv("mat-jer", 0.5, { state: "on-the-way" })];
    expect(one(base({ ledger })).why).toBe("Below reorder level: 0 ready, 0.5 on the way, 0 on order, position 0.5 kg; minimum 1,500, maximum 2,500. Used 0 kg in 28 days.");
  });
  it("a negative position reads with its sign and grouping", () => {
    const b = one(base({ ledger: [mv("mat-jer", -12345)] }));
    expect(b.source).toBe("reorder-level");
    expect(b.why).toBe("Below reorder level: -12,345 ready, 0 on order, position -12,345 kg; minimum 1,500, maximum 2,500. Used 0 kg in 28 days.");
    expect(b.qty).toBe(14845);
  });
  it("the unit of the material is shown in position and used", () => {
    const m = mat({ id: "mat-lbl", uom: "m" });
    const b = one(base({ materials: [m], levels: [lvl(10, 20, "mat-lbl")], ledger: [mv("mat-lbl", 4), mv("mat-lbl", -2, { kind: "consumption" })] }));
    expect(b.why).toBe("Below reorder level: 2 ready, 0 on order, position 2 m; minimum 10, maximum 20. Used 2 m in 28 days.");
  });
  it("order-shortage numbers use en-IN grouping, sizes included", () => {
    const b = one(gar({ orders: [order("ENZ-1", [line(XXL, 1500)])] }));
    expect(b.why).toBe("Orders ENZ-1 wait for 1,500 pieces (XXL 1,500); 0 ready; 0 on order.");
  });
});

describe("used28d window (AC 6)", () => {
  const cons = (qty: number, d: string) => mv("mat-jer", qty, { kind: "consumption", at: day(d) });
  it("today - 27 is inside, today - 28 is outside, today is inside, tomorrow is ignored", () => {
    const ledger = [cons(-1, "2026-05-19"), cons(-10, "2026-05-18"), cons(-100, "2026-06-15"), cons(-1000, "2026-06-16")];
    expect(one(base({ ledger })).inputs.used28d).toBe(101);
  });
  it("a positive consumption (material put back) nets off", () => {
    expect(one(base({ ledger: [cons(-30, "2026-06-01"), cons(12.5, "2026-06-02")] })).inputs.used28d).toBe(17.5);
  });
  it("a consumption undone by a reversal row is netted out", () => {
    const c = mv("mat-jer", -30, { id: "mv-c1", kind: "consumption", refType: "production-order", refId: "pr-1", at: day("2026-06-01") });
    const r = mv("mat-jer", 30, { id: "mv-r1", kind: "reversal", refType: "production-order", refId: "mv-c1", at: day("2026-06-02") });
    const kept = mv("mat-jer", -7, { id: "mv-c2", kind: "consumption", refType: "production-order", refId: "pr-2", at: day("2026-06-03") });
    expect(one(base({ ledger: [c, r, kept] })).inputs.used28d).toBe(7);
    expect(one(base({ ledger: [r, c, kept] })).inputs.used28d).toBe(7);
    expect(one(base({ ledger: [c, kept] })).inputs.used28d).toBe(37);
  });
  it("reversing a consumption from before the window never makes usage negative", () => {
    const c = mv("mat-jer", -30, { id: "mv-c1", kind: "consumption", refType: "production-order", refId: "pr-1", at: day("2026-05-01") });
    const r = mv("mat-jer", 30, { id: "mv-r1", kind: "reversal", refType: "production-order", refId: "mv-c1", at: day("2026-06-02") });
    const u = one(base({ ledger: [c, r] })).inputs.used28d;
    expect(u).toBe(0);
    expect(Object.is(u, -0)).toBe(false);
  });
  it("a reversal of a non-consumption row is not usage", () => {
    const rc = mv("mat-jer", 100, { id: "mv-rc", kind: "receipt", at: day("2026-06-01") });
    const r = mv("mat-jer", -100, { id: "mv-r1", kind: "reversal", refId: "mv-rc", at: day("2026-06-02") });
    expect(one(base({ ledger: [rc, r] })).inputs.used28d).toBe(0);
  });
  it("other kinds and other places are not usage", () => {
    const ledger = [mv("mat-jer", -40, { kind: "adjustment" }), mv("mat-jer", -40, { kind: "transfer-out" }), mv("mat-jer", -40, { kind: "consumption", locationId: "loc-other" }), mv("mat-other", -40, { kind: "consumption" })];
    expect(one(base({ ledger })).inputs.used28d).toBe(0);
  });
  it("garment: sales net of returns across sizes, same window edges", () => {
    const ledger = [mv(XXL, -5, { kind: "sale", at: day("2026-05-19") }), mv(sku("m"), -4, { kind: "sale", at: day("2026-06-15") }), mv(XXL, 1, { kind: "sale-return", at: day("2026-06-01") }), mv(XXL, -50, { kind: "sale", at: day("2026-05-18") }), mv(XXL, -50, { kind: "sale", at: day("2026-06-16") }), mv(sku("m", "stone"), -50, { kind: "sale" })];
    expect(one(gar({ levels: [lvl(100, 200, "mat-gar-hoodie")], ledger })).inputs.used28d).toBe(8);
  });
  it("returns beyond sales do not give -0 and stay a plain number", () => {
    const b = one(gar({ levels: [lvl(100, 200, "mat-gar-hoodie")], ledger: [mv(XXL, -2, { kind: "sale" }), mv(XXL, 2, { kind: "sale-return" })] }));
    expect(Object.is(b.inputs.used28d, 0)).toBe(true);
  });
});

describe("supplier and rate fallbacks (R5, AC 8)", () => {
  const plain = mat({ id: "mat-jer" });
  it("a preferred supplier on hold is still the default", () => {
    const suppliers = [{ id: "sup-a", status: "on-hold" }, { id: "sup-b", status: "active" }] as unknown as SuggestBuysInput["suppliers"];
    expect(one(base({ suppliers, pos: [po({ supplierId: "sup-b", qty: 1 })] }))).toMatchObject({ supplierId: "sup-a", supplierFrom: "preferred" });
  });
  it("a preferred supplier not in the list falls back to the last PO", () => {
    const m = mat({ id: "mat-jer", preferredSupplierId: "sup-gone" });
    expect(one(base({ materials: [m], pos: [po({ supplierId: "sup-b", qty: 1, rate: 70 })] }))).toMatchObject({ supplierId: "sup-b", supplierFrom: "last-po", rate: 70, rateFrom: "last-po" });
  });
  it("the last PO is picked by orderDate, then createdAt", () => {
    const pos = [
      po({ supplierId: "sup-a", orderDate: "2026-06-01", createdAt: "2026-06-01T09:00:00.000Z", qty: 1, rate: 1 }),
      po({ supplierId: "sup-c", orderDate: "2026-06-02", createdAt: "2026-06-02T08:00:00.000Z", qty: 1, rate: 3 }),
      po({ supplierId: "sup-b", orderDate: "2026-06-02", createdAt: "2026-06-02T10:00:00.000Z", qty: 1, rate: 2 }),
    ];
    expect(one(base({ materials: [plain], pos }))).toMatchObject({ supplierId: "sup-b", supplierFrom: "last-po", rate: 2 });
    expect(one(base({ materials: [plain], pos: [...pos].reverse() }))).toMatchObject({ supplierId: "sup-b", rate: 2 });
  });
  it("received, closed and other-place POs still count as history; cancelled do not", () => {
    const pos = [po({ supplierId: "sup-b", orderDate: "2026-06-03", qty: 1, status: "closed", deliverToId: "loc-other", rate: 88 }), po({ supplierId: "sup-c", orderDate: "2026-06-09", qty: 1, status: "cancelled" })];
    expect(one(base({ materials: [plain], pos }))).toMatchObject({ supplierId: "sup-b", supplierFrom: "last-po", rate: 88, rateFrom: "last-po" });
  });
  it("POs without this material are not history", () => {
    const b = one(base({ materials: [plain], pos: [po({ supplierId: "sup-b", materialId: "mat-other" })] }));
    expect(b).toMatchObject({ supplierFrom: "none", rate: 0, rateFrom: "none" });
    expect("supplierId" in b).toBe(false);
  });
  it("no PO and no preferred gives none", () => {
    expect(one(base({ materials: [plain], priceLists: [pl({ rate: 50 })] }))).toMatchObject({ supplierFrom: "none", rate: 0, rateFrom: "none" });
  });
  it("rate from the price list beats the last PO; another supplier's price list is not used", () => {
    expect(one(base({ pos: [po({ qty: 1, rate: 80 })], priceLists: [pl({ rate: 90 })] }))).toMatchObject({ rate: 90, rateFrom: "price-list" });
    expect(one(base({ pos: [po({ qty: 1, rate: 80 })], priceLists: [pl({ rate: 60, supplierId: "sup-b" })] }))).toMatchObject({ rate: 80, rateFrom: "last-po" });
  });
  it("a price list not yet valid or expired on today is not used", () => {
    const priceLists = [pl({ rate: 1, validFrom: "2026-06-16" }), pl({ rate: 2, validFrom: "2026-01-01", validTo: "2026-06-14" })];
    expect(one(base({ priceLists }))).toMatchObject({ rate: 0, rateFrom: "none" });
  });
  it("the qty break is chosen by the suggested qty", () => {
    const priceLists = [pl({ rate: 100 }), pl({ rate: 90, minQty: 1000 })];
    expect(one(base({ priceLists })).rate).toBe(90); // qty 2500
    expect(one(base({ priceLists, ledger: [mv("mat-jer", 1600)], levels: [lvl(1700, 2500)] }))).toMatchObject({ qty: 900, rate: 100 });
    expect(one(base({ priceLists, ledger: [mv("mat-jer", 1500)], levels: [lvl(1700, 2500)] }))).toMatchObject({ qty: 1000, rate: 90 });
  });
  it("the preferred supplier's rate comes from its own last PO, not the overall latest", () => {
    const pos = [po({ supplierId: "sup-a", orderDate: "2026-05-01", qty: 1, rate: 77 }), po({ supplierId: "sup-a", orderDate: "2026-05-20", qty: 1, rate: 78, status: "cancelled" }), po({ supplierId: "sup-b", orderDate: "2026-06-10", qty: 1, rate: 99 })];
    expect(one(base({ pos }))).toMatchObject({ supplierId: "sup-a", supplierFrom: "preferred", rate: 77, rateFrom: "last-po" });
  });
  it("no supplier ever reads a price list", () => {
    const b = one(base({ materials: [plain], priceLists: [pl({ rate: 50 })] }));
    expect(b.rate).toBe(0);
  });
});

describe("determinism and purity", () => {
  const deepFreeze = <T>(o: T): T => {
    if (o && typeof o === "object") {
      for (const v of Object.values(o)) deepFreeze(v);
      Object.freeze(o);
    }
    return o;
  };
  const rich = (): SuggestBuysInput =>
    base({
      levels: [lvl(1500, 2500), lvl(10, 20, "mat-btn"), lvl(1, 3, "mat-gar-hoodie", "loc-other")],
      materials: [mat({ id: "mat-jer", preferredSupplierId: "sup-a" }), mat({ id: "mat-btn", uom: "pcs" }), hoodie],
      ledger: [mv("mat-jer", 440.25), mv("mat-btn", 2), mv("mat-jer", -3, { kind: "consumption" })],
      pos: [po({ supplierId: "sup-b", orderDate: "2026-06-02", qty: 5 }), po({ supplierId: "sup-c", orderDate: "2026-06-02", createdAt: "2026-06-02T01:00:00.000Z", materialId: "mat-btn", qty: 1 })],
      orders: [order("ENZ-1", [line(XXL, 2), line(sku("m"), 1)])],
      priceLists: [pl({ rate: 10 }), pl({ rate: 9, minQty: 100 })],
    });
  it("same input gives the same lines in the same order: levels first in input order, then web garment shortages", () => {
    const a = suggestBuys(rich());
    expect(suggestBuys(rich())).toEqual(a);
    expect(a.map((b) => b.id)).toEqual([`${LOC}|mat-jer`, `${LOC}|mat-btn`, "loc-other|mat-gar-hoodie", `${LOC}|mat-gar-hoodie`]);
  });
  it("does not mutate the inputs", () => {
    const i = rich();
    const snapshot = JSON.parse(JSON.stringify({ ...i, ownerOf: undefined }));
    expect(() => suggestBuys(deepFreeze(i))).not.toThrow();
    expect(JSON.parse(JSON.stringify({ ...i, ownerOf: undefined }))).toEqual(snapshot);
  });
  it("no -0 and no NaN anywhere in the numbers", () => {
    const out = suggestBuys(rich());
    for (const b of out) {
      for (const n of [...Object.values(b.inputs), b.qty, b.rate] as number[]) {
        expect(Number.isFinite(n)).toBe(true);
        expect(Object.is(n, -0)).toBe(false);
      }
      expect(b.why).not.toMatch(/NaN|-0\b|undefined/);
    }
  });
  it("two levels for the same material and place give one line (first wins)", () => {
    expect(suggestBuys(base({ levels: [lvl(1500, 2500), lvl(10, 20)] })).map((b) => b.inputs.max)).toEqual([2500]);
  });
  it("empty inputs give no lines", () => {
    expect(suggestBuys(base({ levels: [], materials: [], suppliers: [] }))).toEqual([]);
  });
});

describe("in the material's own unit (E40.4)", () => {
  type M = Partial<Material>;
  const buy = (m: M, pos: Po[], o: Partial<SuggestBuysInput> = {}) => one(base({ materials: [mat({ id: "mat-jer", preferredSupplierId: "sup-a", ...m })], pos, ...o }));
  const KG: M = { uom: "kg", mPerKg: 4.6 };

  it.each<[string, M, number, Material["uom"], number]>([
    ["metres to kilos", KG, 460, "m", 100],
    ["kilos to metres", { uom: "m", mPerKg: 2.9 }, 100, "kg", 290],
    ["rolls to metres", { uom: "m", mPerRoll: 60 }, 3, "roll", 180],
    ["rolls to kilos", { uom: "kg", mPerKg: 4, mPerRoll: 60 }, 3, "roll", 45],
    ["metres to rolls", { uom: "roll", mPerRoll: 60 }, 150, "m", 2.5],
    ["the same unit, whatever the metres in one kilo", KG, 460, "kg", 460],
  ])("on order: %s", (_, m, qty, uom, expected) => {
    const b = buy(m, [po({ qty, uom })]);
    expect(b.inputs).toMatchObject({ onOrder: expected, position: expected });
    expect(b.uom).toBe(m.uom);
    expect(b.qty).toBe(Math.ceil(2500 - expected));
  });

  it.each<[string, M, Material["uom"]]>([
    ["no metres in one kilo", { uom: "kg" }, "m"],
    ["zero metres in one kilo", { uom: "kg", mPerKg: 0 }, "m"],
    ["zero metres in one kilo, bought in kilos", { uom: "m", mPerKg: 0 }, "kg"],
    ["no metres in one roll", KG, "roll"],
    ["pieces", { ...KG, mPerRoll: 60 }, "pcs"],
  ])("no way across (%s): the quantity and the rate count as they stand", (_, m, uom) => {
    expect(buy(m, [po({ qty: 400, uom, rate: 312 })])).toMatchObject({ rate: 312, rateFrom: "last-po", inputs: { onOrder: 400, position: 400 } });
  });

  it("orders in several units add up, one of them with no way across", () => {
    expect(buy(KG, [po({ qty: 460, uom: "m" }), po({ qty: 50 }), po({ qty: 7, uom: "pcs" })]).inputs.onOrder).toBe(157);
  });

  it("only what is still to come is converted: received, cancelled and over-received metres are left out", () => {
    const part = po({ qty: 1200, received: 1080, cancelledQty: 20, status: "partly-received", uom: "m" });
    expect(buy(KG, [part]).inputs.onOrder).toBe(21.739); // 100 m
    expect(buy(KG, [po({ qty: 100, received: 105, status: "partly-received", uom: "m" }), po({ qty: 460, uom: "m", status: "cancelled" })]).inputs.onOrder).toBe(0);
  });

  it("keeps 3 decimals, rounded to the nearest", () => {
    expect(buy(KG, [po({ qty: 800, uom: "m" })]).inputs.onOrder).toBe(173.913); // 173.91304
    expect(buy({ uom: "kg", mPerKg: 3 }, [po({ qty: 2, uom: "m" })]).inputs.onOrder).toBe(0.667);
  });

  it("the minimum is compared in kilos: 460 m reaches 100 kg, 459.99 m does not", () => {
    const i = (qty: number) => base({ materials: [mat({ id: "mat-jer", ...KG })], levels: [lvl(100, 250)], pos: [po({ qty, uom: "m" })] });
    expect(suggestBuys(i(460))).toEqual([]);
    expect(one(i(459.99))).toMatchObject({ qty: 151, inputs: { position: 99.998 } });
  });

  it.each<[string, M, Material["uom"], number, number]>([
    ["a metre rate to a kilo rate", KG, "m", 312, 1435.2],
    ["a kilo rate to a metre rate", { uom: "m", mPerKg: 2.9 }, "kg", 290, 100],
    ["a roll rate to a kilo rate", { uom: "kg", mPerKg: 4, mPerRoll: 60 }, "roll", 6000, 400],
    ["2 decimals, down", { uom: "m", mPerKg: 3 }, "kg", 100, 33.33],
    ["2 decimals, up", { uom: "m", mPerKg: 3 }, "kg", 200, 66.67],
    ["the same unit is not even rounded", KG, "kg", 99.995, 99.995],
  ])("last order's rate per material unit: %s", (_, m, uom, rate, expected) => {
    expect(buy(m, [po({ qty: 1, uom, rate })])).toMatchObject({ rate: expected, rateFrom: "last-po" });
  });

  it("the price list rate and smallest order are already per material unit: neither is converted", () => {
    const b = buy(KG, [po({ qty: 460, uom: "m", rate: 312 })], { priceLists: [pl({ rate: 298, moq: 2450 })] });
    expect(b).toMatchObject({ rate: 298, rateFrom: "price-list", moq: 2450, qty: 2450 }); // needs 2,400
  });
});

describe("reorderLevelProblems (AC 2)", () => {
  const l = { id: "rl1", materialId: "m", locationId: LOC, min: 1, max: 2 };
  it("editing a level ignores itself but still sees a different record with the same key", () => {
    expect(reorderLevelProblems(l, [{ ...l }])).toEqual([]);
    expect(reorderLevelProblems(l, [{ ...l }, { id: "rl2", materialId: "m", locationId: LOC }])).toEqual(["This place already has a reorder level for this material."]);
  });
  it("a new level (no id yet) clashes with any record of the same key", () => {
    const fresh = { ...l, id: undefined as unknown as string };
    expect(reorderLevelProblems(fresh, [{ id: "rl1", materialId: "m", locationId: LOC }])).toEqual(["This place already has a reorder level for this material."]);
  });
  it("same material at another place, or another material at this place, is fine", () => {
    expect(reorderLevelProblems(l, [{ id: "x", materialId: "m", locationId: "loc-other" }, { id: "y", materialId: "n", locationId: LOC }])).toEqual([]);
  });
  it("boundaries: min 0 is fine, min -0.001 is refused; max = min is fine, max below by 0.001 is refused", () => {
    expect(reorderLevelProblems({ ...l, min: 0, max: 0 }, [])).toEqual([]);
    expect(reorderLevelProblems({ ...l, min: -0.001, max: 0 }, [])).toEqual(["The minimum cannot be below zero."]);
    expect(reorderLevelProblems({ ...l, min: 5, max: 5 }, [])).toEqual([]);
    expect(reorderLevelProblems({ ...l, min: 5, max: 4.999 }, [])).toEqual(["The maximum cannot be below the minimum."]);
  });
  it("negative min plus a duplicate gives both sentences in order", () => {
    expect(reorderLevelProblems({ ...l, min: -1 }, [{ id: "rl2", materialId: "m", locationId: LOC }])).toEqual(["The minimum cannot be below zero.", "This place already has a reorder level for this material."]);
  });
  it("NaN or non-finite min or max is refused with one sentence", () => {
    const msg = "Enter numbers for the minimum and maximum.";
    for (const bad of [{ min: Number.NaN }, { max: Number.NaN }, { min: Number.NaN, max: Number.NaN }, { max: Number.POSITIVE_INFINITY }, { min: Number.NEGATIVE_INFINITY }, { min: Number.POSITIVE_INFINITY, max: Number.POSITIVE_INFINITY }]) {
      expect(reorderLevelProblems({ ...l, ...bad }, [])).toEqual([msg]);
    }
  });
  it("a non-number min still reports a duplicate too", () => {
    const out = reorderLevelProblems({ ...l, min: Number.NaN }, [{ id: "rl2", materialId: "m", locationId: LOC }]);
    expect(out).toContain("Enter numbers for the minimum and maximum.");
    expect(out).toContain("This place already has a reorder level for this material.");
  });
  it("the schema refuses non-numbers and NaN", () => {
    const rec = { id: "rl1", createdAt: t, updatedAt: t, materialId: "m", locationId: LOC, min: 1, max: 2 };
    expect(ReorderLevelSchema.safeParse({ ...rec, min: "1" }).success).toBe(false);
    expect(ReorderLevelSchema.safeParse({ ...rec, max: Number.NaN }).success).toBe(false);
    expect(ReorderLevelSchema.safeParse({ ...rec, min: Number.NaN }).success).toBe(false);
    expect(ReorderLevelSchema.safeParse({ ...rec, materialId: "" }).success).toBe(false);
    expect(ReorderLevelSchema.safeParse({ ...rec, locationId: "" }).success).toBe(false);
  });
});
