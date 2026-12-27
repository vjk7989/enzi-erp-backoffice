import { describe, expect, it } from "vitest";
import type { Material } from "../masters";
import type { Order } from "../sales/order";
import type { PriceListEntry } from "./price-list";
import type { PurchaseOrder } from "./purchase-order";
import { BUY_SOURCES, ReorderLevelSchema, reorderLevelProblems, suggestBuys, type SuggestBuysInput } from "./suggested-buy";

const LOC = "loc-bhiwandi";
const t = "2026-01-01T00:00:00.000Z";
const mat = (o: Partial<Material> & { id: string }): Material => ({ createdAt: t, updatedAt: t, kind: "fabric", code: o.id.toUpperCase(), name: o.id, uom: "kg", ...o });
const mv = (skuId: string, qty: number, o: Record<string, unknown> = {}) => ({ skuId, locationId: LOC, state: "ready" as const, ownerId: "co-in", qty, kind: "receipt" as const, at: "2026-06-10T10:00:00.000Z", ...o });
const po = (o: Partial<PurchaseOrder> & { materialId?: string; qty?: number; rate?: number; received?: number }) => ({
  status: "sent" as const, supplierId: "sup-a", deliverToId: LOC, orderDate: "2026-06-01", createdAt: t,
  lines: [{ id: "l", materialId: o.materialId ?? "mat-jer", qty: o.qty ?? 920, uom: "kg" as const, rate: o.rate ?? 100, taxPct: 5, tolerancePct: 5, dueDate: "2026-07-01", receivedQty: o.received ?? 0, invoicedQty: 0 }],
  ...(o.status ? { status: o.status } : {}), ...(o.supplierId ? { supplierId: o.supplierId } : {}), ...(o.orderDate ? { orderDate: o.orderDate } : {}), ...(o.deliverToId ? { deliverToId: o.deliverToId } : {}),
});
const line = (skuId: string, qty: number, o: Partial<Order["lines"][number]> = {}) => ({ skuId, qty, unitPrice: 1, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0, ...o });
const order = (number: string, lines: Order["lines"]) => ({ number, lines });
const base = (o: Partial<SuggestBuysInput> = {}): SuggestBuysInput => ({
  levels: [{ materialId: "mat-jer", locationId: LOC, min: 1500, max: 2500 }],
  materials: [mat({ id: "mat-jer", preferredSupplierId: "sup-a" })],
  suppliers: [{ id: "sup-a" }, { id: "sup-b" }],
  ledger: [mv("mat-jer", 440)],
  pos: [po({})],
  orders: [], priceLists: [], today: "2026-06-15", ownerOf: () => "co-in", ...o,
});
const hoodie = mat({ id: "mat-gar-hoodie", kind: "garment", uom: "pcs", styleCode: "shift-hoodie", colourCode: "ember", preferredSupplierId: "sup-b" });
const XXL = "sku-shift-hoodie-ember-xxl";

describe("levels", () => {
  it("lists the sources", () => expect(BUY_SOURCES).toEqual(["reorder-level", "order-shortage", "bom-shortage"]));
  const l = { id: "rl1", createdAt: t, updatedAt: t, materialId: "m", locationId: LOC, min: 1, max: 2 };
  it("schema accepts a good level and refuses max below min or negative min", () => {
    expect(ReorderLevelSchema.safeParse(l).success).toBe(true);
    expect(ReorderLevelSchema.safeParse({ ...l, max: 0 }).success).toBe(false);
    expect(ReorderLevelSchema.safeParse({ ...l, min: -1 }).success).toBe(false);
    expect(ReorderLevelSchema.safeParse({ ...l, min: 0, max: 0 }).success).toBe(true);
  });
  it("problems refuse NaN and infinity", () => {
    const msg = ["Enter numbers for the minimum and maximum."];
    expect(reorderLevelProblems({ ...l, min: NaN }, [])).toEqual(msg);
    expect(reorderLevelProblems({ ...l, max: Infinity }, [])).toEqual(msg);
  });
  it("problems are sentences", () => {
    expect(reorderLevelProblems(l, [])).toEqual([]);
    expect(reorderLevelProblems({ ...l, min: -1 }, [])).toEqual(["The minimum cannot be below zero."]);
    expect(reorderLevelProblems({ ...l, max: 0 }, [])).toEqual(["The maximum cannot be below the minimum."]);
    expect(reorderLevelProblems(l, [{ id: "rl2", materialId: "m", locationId: LOC }])).toEqual(["This place already has a reorder level for this material."]);
    expect(reorderLevelProblems(l, [{ id: "rl1", materialId: "m", locationId: LOC }])).toEqual([]);
  });
});

describe("suggestBuys reorder", () => {
  it("builds a line with inputs, supplier, rate and the why sentence", () => {
    const [b] = suggestBuys(base({ ledger: [mv("mat-jer", 440), mv("mat-jer", -300, { kind: "consumption", at: "2026-06-05T10:00:00.000Z" }), mv("mat-jer", 300)], priceLists: [{ id: "p", createdAt: t, updatedAt: t, supplierId: "sup-a", materialId: "mat-jer", rate: 90, currency: "INR", validFrom: "2026-01-01" }] satisfies PriceListEntry[] }));
    expect(b).toEqual({
      id: `${LOC}|mat-jer`, source: "reorder-level", materialId: "mat-jer", locationId: LOC, uom: "kg",
      inputs: { ready: 440, inspection: 0, onTheWay: 0, onOrder: 920, waiting: 0, position: 1360, min: 1500, max: 2500, used28d: 300 },
      qty: 1140, supplierId: "sup-a", supplierFrom: "preferred", rate: 90, rateFrom: "price-list",
      why: "Below reorder level: 440 ready, 920 on order, position 1,360 kg; minimum 1,500, maximum 2,500. Used 300 kg in 28 days.",
    });
  });
  it("no line when position equals min", () => expect(suggestBuys(base({ pos: [po({ qty: 1060 })] }))).toEqual([]));
  it("min 0 max 0 gives a line only below zero and never -0", () => {
    const i = base({ levels: [{ materialId: "mat-jer", locationId: LOC, min: 0, max: 0 }], ledger: [], pos: [] });
    expect(suggestBuys(i)).toEqual([]);
    const [b] = suggestBuys({ ...i, ledger: [mv("mat-jer", -3)] });
    expect(b.qty).toBe(3);
    const [z] = suggestBuys(base({ ledger: [], pos: [] }));
    expect(Object.is(z.inputs.ready, 0) && Object.is(z.inputs.used28d, 0) && Object.is(z.inputs.onOrder, 0)).toBe(true);
  });
  it("skips unknown materials and garments without a style code; empty ledger gives max", () => {
    expect(suggestBuys(base({ levels: [{ materialId: "nope", locationId: LOC, min: 1, max: 2 }] }))).toEqual([]);
    const g = mat({ id: "mat-g", kind: "garment", uom: "pcs" });
    expect(suggestBuys(base({ materials: [g], levels: [{ materialId: "mat-g", locationId: LOC, min: 5, max: 9 }], ledger: [] }))).toEqual([]);
    expect(suggestBuys(base({ ledger: [], pos: [] }))[0].qty).toBe(2500);
  });
  it("rounds fractional quantities up", () => expect(suggestBuys(base({ ledger: [mv("mat-jer", 440.4)], pos: [] }))[0].qty).toBe(2060));
  it("counts only open PO lines at the place; cancelled, received, closed and other places are ignored; partly received counts the rest", () => {
    const pos = [po({ qty: 100 }), po({ qty: 100, status: "cancelled" }), po({ qty: 100, status: "received" }), po({ qty: 100, status: "closed" }), po({ qty: 100, deliverToId: "loc-x" }), po({ qty: 100, status: "partly-received", received: 40 }), po({ qty: 50, status: "draft" })];
    expect(suggestBuys(base({ pos }))[0].inputs.onOrder).toBe(210);
  });
  it("counts inspection and on the way, only for the owner", () => {
    const b = suggestBuys(base({ ledger: [mv("mat-jer", 10), mv("mat-jer", 20, { state: "awaiting-inspection" }), mv("mat-jer", 30, { state: "on-the-way" }), mv("mat-jer", 999, { ownerId: "co-sg" })], pos: [] }))[0];
    expect(b.inputs).toMatchObject({ ready: 10, inspection: 20, onTheWay: 30, position: 60 });
    expect(b.why).toContain("10 ready, 20 awaiting inspection, 30 on the way, 0 on order");
  });
  it("used28d nets a reversed consumption", () => {
    const ledger = [mv("mat-jer", -100, { id: "c1", kind: "consumption" }), mv("mat-jer", 100, { kind: "reversal", refId: "c1" }), mv("mat-jer", -40, { id: "c2", kind: "consumption" })];
    expect(suggestBuys(base({ ledger, pos: [] }))[0].inputs.used28d).toBe(40);
  });
  it("negative supply with nothing waiting is a reorder line", () => {
    expect(suggestBuys(base({ ledger: [mv("mat-jer", -5)], pos: [] }))[0].source).toBe("reorder-level");
  });
  it("used28d takes consumption inside the 28 days only", () => {
    const ledger = [mv("mat-jer", -100, { kind: "consumption", at: "2026-06-15T10:00:00.000Z" }), mv("mat-jer", -50, { kind: "consumption", at: "2026-05-19T10:00:00.000Z" }), mv("mat-jer", -70, { kind: "consumption", at: "2026-05-18T10:00:00.000Z" })];
    expect(suggestBuys(base({ ledger, pos: [] }))[0].inputs.used28d).toBe(150);
  });
});

describe("suggestBuys supplier and rate", () => {
  const m = mat({ id: "mat-jer" });
  it("falls back to the latest non-cancelled PO supplier and its rate", () => {
    const pos = [po({ supplierId: "sup-a", orderDate: "2026-05-01", rate: 80, qty: 1 }), po({ supplierId: "sup-b", orderDate: "2026-06-01", rate: 95, qty: 1 }), po({ supplierId: "sup-a", orderDate: "2026-06-10", rate: 1, qty: 1, status: "cancelled" })];
    const b = suggestBuys(base({ materials: [m], pos }))[0];
    expect(b).toMatchObject({ supplierId: "sup-b", supplierFrom: "last-po", rate: 95, rateFrom: "last-po" });
  });
  it("preferred supplier with no price list uses its last PO rate, else 0", () => {
    const pos = [po({ supplierId: "sup-a", rate: 80, qty: 1 })];
    expect(suggestBuys(base({ pos }))[0]).toMatchObject({ supplierFrom: "preferred", rate: 80, rateFrom: "last-po" });
    expect(suggestBuys(base({ pos: [] }))[0]).toMatchObject({ supplierFrom: "preferred", rate: 0, rateFrom: "none" });
  });
  it("no supplier at all", () => {
    const b = suggestBuys(base({ materials: [m], pos: [] }))[0];
    expect(b.supplierId).toBeUndefined();
    expect(b).toMatchObject({ supplierFrom: "none", rate: 0, rateFrom: "none" });
  });
});

describe("suggestBuys garments", () => {
  const sw = (o: Partial<SuggestBuysInput> = {}) => base({ materials: [hoodie], levels: [], ledger: [], pos: [], orders: [order("ENZ-100231", [line(XXL, 2)])], ...o });
  it("an order with no cover gives an order-shortage line with the why sentence", () => {
    expect(suggestBuys(sw())).toEqual([
      expect.objectContaining({ id: `${LOC}|mat-gar-hoodie`, source: "order-shortage", qty: 2, uom: "pcs", supplierId: "sup-b", why: "Orders ENZ-100231 wait for 2 pieces (XXL 2); 0 ready; 0 on order." }),
    ]);
  });
  it("sorts order numbers and groups thousands in sizes", () => {
    const why = suggestBuys(sw({ orders: [order("ENZ-2", [line(XXL, 1500)]), order("ENZ-1", [line(XXL, 1)])] }))[0].why;
    expect(why).toContain("Orders ENZ-1, ENZ-2 wait");
    expect(why).toContain("(XXL 1,501)");
  });
  it("sums sizes and orders, singular piece", () => {
    const orders = [order("ENZ-100231", [line(XXL, 2), line("sku-shift-hoodie-ember-m", 1)]), order("ENZ-100232", [line(XXL, 1)])];
    expect(suggestBuys(sw({ orders }))[0].why).toBe("Orders ENZ-100231, ENZ-100232 wait for 4 pieces (M 1, XXL 3); 0 ready; 0 on order.");
    expect(suggestBuys(sw({ orders: [order("ENZ-1", [line(XXL, 1)])] }))[0].why).toContain("wait for 1 piece (");
  });
  it("ignores cancelled, reserved, shipped, other colours and non-garment SKUs; covered by on order gives no line", () => {
    expect(suggestBuys(sw({ orders: [order("A", [line(XXL, 2, { cancelledQty: 2 })]), order("B", [line(XXL, 2, { reservedQty: 2 })]), order("C", [line("sku-shift-hoodie-stone-xxl", 2)]), order("D", [line(XXL, 2, { shippedQty: 2 })])] }))).toEqual([]);
    expect(suggestBuys(sw({ pos: [po({ materialId: "mat-gar-hoodie", qty: 2 })] }))).toEqual([]);
  });
  it("garment position sums ready stock over its sizes", () => {
    const ledger = [mv("sku-shift-hoodie-ember-m", 5), mv(XXL, 1), mv("sku-shift-hoodie-stone-m", 9)];
    const b = suggestBuys(sw({ ledger, levels: [{ materialId: "mat-gar-hoodie", locationId: LOC, min: 10, max: 20 }] }))[0];
    expect(b.inputs).toMatchObject({ ready: 6, waiting: 2, position: 4 });
    expect(suggestBuys(sw({ ledger: [mv(XXL, 2)] }))).toEqual([]);
  });
  it("a level and waiting beyond all supply makes it an order-shortage line; otherwise reorder-level", () => {
    const levels = [{ materialId: "mat-gar-hoodie", locationId: LOC, min: 10, max: 20 }];
    expect(suggestBuys(sw({ levels }))[0]).toMatchObject({ source: "order-shortage", qty: 22 });
    const covered = suggestBuys(sw({ levels, ledger: [mv(XXL, 3)] }))[0];
    expect(covered).toMatchObject({ source: "reorder-level", qty: 19 });
    expect(covered.why).toContain("2 waiting in orders");
  });
  it("garment used28d is sales net of returns", () => {
    const levels = [{ materialId: "mat-gar-hoodie", locationId: LOC, min: 10, max: 20 }];
    const ledger = [mv(XXL, -5, { kind: "sale" }), mv(XXL, 2, { kind: "sale-return" }), mv(XXL, -9, { kind: "sale", at: "2026-04-01T10:00:00.000Z" })];
    expect(suggestBuys(sw({ levels, ledger, orders: [] }))[0].inputs.used28d).toBe(3);
  });
  it("waiting counts only at the web location", () => {
    const levels = [{ materialId: "mat-gar-hoodie", locationId: "loc-x", min: 1, max: 3 }];
    const b = suggestBuys(sw({ levels, orders: [order("A", [line(XXL, 9)])] })).find((x) => x.locationId === "loc-x")!;
    expect(b.inputs.waiting).toBe(0);
  });
});

describe("suggestBuys smallest order", () => {
  // position 180, maximum 500, need 320
  const run = (rows: Partial<PriceListEntry>[], o: Partial<SuggestBuysInput> = {}) =>
    suggestBuys(base({ levels: [{ materialId: "mat-jer", locationId: LOC, min: 200, max: 500 }], ledger: [mv("mat-jer", 180)], pos: [], priceLists: rows.map((r, n) => ({ id: `p${n}`, createdAt: t, updatedAt: t, supplierId: "sup-a", materialId: "mat-jer", rate: 90, currency: "INR", validFrom: "2026-01-01", ...r })), ...o }))[0];
  it("raises to the smallest order and says so", () => {
    expect(run([{ moq: 500 }])).toMatchObject({ qty: 500, moq: 500 });
    expect(run([{ moq: 500 }]).why).toMatch(/Raised from 320 to the supplier's smallest order of 500 kg\.$/);
  });
  it("leaves the need when the smallest order is below it or absent", () => {
    expect(run([{ moq: 300 }])).toMatchObject({ qty: 320, moq: 300 });
    expect(run([{ moq: 300 }]).why).not.toContain("Raised");
    expect(run([{}]).qty).toBe(320);
    expect(run([{}]).moq).toBeUndefined();
  });
  it("reads the rate for the raised quantity", () => expect(run([{ moq: 500 }, { rate: 80, minQty: 400 }])).toMatchObject({ qty: 500, rate: 80 }));
  it("rounds the smallest order up for pieces only", () => {
    expect(run([{ moq: 500.5 }]).qty).toBe(500.5);
    expect(run([{ moq: 500.5 }], { materials: [mat({ id: "mat-jer", uom: "pcs", preferredSupplierId: "sup-a" })] })).toMatchObject({ qty: 501, moq: 501 });
  });
  it("does not raise without a supplier", () => expect(run([{ moq: 500 }], { materials: [mat({ id: "mat-jer" })] }).qty).toBe(320));
});

describe("suggestBuys in the material's own unit", () => {
  const inMetres = (rate: number) => {
    const p = po({ qty: 400, rate });
    return { ...p, lines: p.lines.map((l) => ({ ...l, uom: "m" as const })) };
  };
  const jersey = (mPerKg?: number) => [mat({ id: "mat-jer", preferredSupplierId: "sup-a", mPerKg })];
  it("converts what is still to come and the last order's rate", () => {
    const [b] = suggestBuys(base({ materials: jersey(4.6), pos: [inMetres(312)] }));
    expect([b.inputs.onOrder, b.rate, b.rateFrom]).toEqual([86.957, 1435.2, "last-po"]);
  });
  it("counts both as they stand when there is no way across", () => {
    const [b] = suggestBuys(base({ materials: jersey(), pos: [inMetres(312)] }));
    expect([b.inputs.onOrder, b.rate]).toEqual([400, 312]);
  });
});
