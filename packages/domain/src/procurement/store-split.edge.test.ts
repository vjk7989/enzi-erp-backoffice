import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import type { Transfer } from "../stock/transfer";
import { splittable, storeSplit, type SplitSold } from "./store-split";

// Edge cases for E28.2 (R5 splittable, R6 caps and ranking, R7 reason sentences), from the spec only.
const WH = "loc-bhiwandi";
const OWNER = "co-in";
const OTHER = "co-other";
const M = "sku-pace-tee-ember-m";
const L = "sku-pace-tee-ember-l";
const XS = "sku-pace-tee-ember-xs";
const mat = [{ id: "g", kind: "garment" as const, styleCode: "pace-tee", colourCode: "ember" }];
type Size = "XS" | "S" | "M" | "L" | "XL" | "XXL";
const line = (sizes: { size: Size; qty: number }[], materialId = "g") => ({ poLineId: "p", materialId, uom: "pcs" as const, qty: sizes.reduce((n, s) => n + s.qty, 0), qc: "passed" as const, sizes });
const receipt = (...lines: ReturnType<typeof line>[]) => ({ number: "GRN-X", locationId: WH, lines });
const mv = (locationId: string, state: Movement["state"], qty: number, skuId = M, ownerId = OWNER) => ({ skuId, locationId, state, ownerId, qty });
const lv = (locationId: string, max: number, skuId = M) => ({ skuId, locationId, max });
const sale = (locationId: string, units: number, inStockDays: number, skuId = M): SplitSold => ({ locationId, skuId, units, inStockDays });
/** An own transfer; once picked it was picked in full. */
const tr = (status: Transfer["status"], from: string, to: string, qty: number, skuId = M): Transfer => ({
  id: "t", number: "TR-1", requestedBy: "u", requestedAt: "", history: [], createdAt: "", updatedAt: "", ownerId: OWNER,
  status, fromLocationId: from, toLocationId: to, lines: [{ skuId, qty, ...(status === "requested" || status === "cancelled" ? {} : { pickedQty: qty }) }],
});
const run = (o: Partial<Parameters<typeof storeSplit>[0]> = {}) =>
  storeSplit({ receipt: receipt(line([{ size: "M", qty: 10 }])), materials: mat, levels: [], ledger: [], transfers: [], sold: [], ownerId: OWNER, ...o });
const qtys = (r: ReturnType<typeof storeSplit>) => r.lines.map((l) => [l.locationId, l.qty]);
const why = (r: ReturnType<typeof storeSplit>, loc: string, sku = M) => r.lines.find((l) => l.locationId === loc && l.skuId === sku)!.reason;

describe("storeSplit edges", () => {
  it("an empty receipt gives nothing at all", () => {
    expect(run({ receipt: receipt(), levels: [lv("a", 8)], ledger: [mv(WH, "ready", 50)] })).toEqual({ received: 0, toStores: 0, stores: 0, sizes: [], lines: [] });
  });

  it("no store levels: the size row is there, but no store lines and nothing to stores", () => {
    const r = run({ ledger: [mv(WH, "ready", 50)] });
    expect(r.lines).toEqual([]);
    expect(r.sizes).toEqual([{ skuId: M, size: "M", received: 10, ready: 50, inspection: 0, held: 0, toStores: 0 }]);
    expect([r.received, r.toStores, r.stores]).toEqual([10, 0, 0]);
  });

  it("need boundary: ready = max gives no row, ready = max - 1 gives a row of need 1", () => {
    const r = run({ ledger: [mv(WH, "ready", 50), mv("a", "ready", 5), mv("b", "ready", 4)], levels: [lv("a", 5), lv("b", 5)] });
    expect(qtys(r)).toEqual([["b", 1]]);
    expect(why(r, "b")).toBe("Needs 1 to reach 5: 4 ready. No sales in 28 days.");
  });

  it("R7 base sentence with on the way, already asked and a sales rate", () => {
    const r = run({ ledger: [mv(WH, "ready", 50), mv("a", "ready", 1), mv("a", "on-the-way", 2)], levels: [lv("a", 10)], transfers: [tr("requested", WH, "a", 3)], sold: [sale("a", 3, 7)] });
    expect(r.lines[0]).toMatchObject({ ready: 1, onTheWay: 2, asked: 3, need: 4, qty: 4, units: 3, inStockDays: 7, perWeek: 3 });
    expect(why(r, "a")).toBe("Needs 4 to reach 10: 1 ready, 2 on the way, 3 already asked for. Sells 3 a week (3 in 7 days in stock).");
  });

  it("a negative on-the-way balance does not raise the need and is not mentioned", () => {
    const r = run({ ledger: [mv(WH, "ready", 50), mv("a", "on-the-way", -2)], levels: [lv("a", 6)] });
    expect(r.lines[0].need).toBe(6);
    expect(why(r, "a")).toBe("Needs 6 to reach 6: 0 ready. No sales in 28 days.");
  });

  it("left runs out mid-list: full, then part, then none, with the three R7 endings", () => {
    const r = run({ receipt: receipt(line([{ size: "M", qty: 7 }])), ledger: [mv(WH, "ready", 50)], levels: [lv("c", 4), lv("a", 4), lv("b", 4)], sold: [sale("a", 3, 1), sale("b", 2, 1), sale("c", 1, 1)] });
    expect(qtys(r)).toEqual([["a", 4], ["b", 3], ["c", 0]]);
    expect(why(r, "a")).toBe("Needs 4 to reach 4: 0 ready. Sells 21 a week (3 in 1 days in stock).");
    expect(why(r, "b")).toMatch(/ Gets 3: faster stores came first\.$/);
    expect(why(r, "c")).toMatch(/ Gets none: faster stores took the 7 pieces\.$/);
    expect(r.toStores).toBe(7);
    expect(r.stores).toBe(2);
  });

  it("nothing ready to send: every row gets none, ready is clamped at 0, not negative", () => {
    const r = run({ ledger: [mv(WH, "ready", 3), mv(WH, "awaiting-inspection", 10)], levels: [lv("a", 4), lv("b", 4)], transfers: [tr("requested", WH, "z", 5)], sold: [sale("a", 2, 2)] });
    expect(r.sizes[0]).toMatchObject({ received: 10, ready: 0, inspection: 10, toStores: 0 });
    expect(qtys(r)).toEqual([["a", 0], ["b", 0]]);
    for (const l of r.lines) expect(l.reason).toMatch(/ Gets none: nothing of this size is ready to send\.$/);
    expect([r.toStores, r.stores]).toEqual([0, 0]);
  });

  it("ties: equal rate (1/2 = 2/4) goes to the larger need, then the lower locationId A-Z", () => {
    const r = run({
      receipt: receipt(line([{ size: "M", qty: 20 }])),
      ledger: [mv(WH, "ready", 50)],
      levels: [lv("d", 3), lv("c", 3), lv("b", 5), lv("a", 3)],
      sold: [sale("a", 1, 2), sale("b", 2, 4), sale("c", 3, 6), sale("d", 4, 8)],
    });
    expect(r.lines.map((l) => l.locationId)).toEqual(["b", "a", "c", "d"]);
  });

  it("rate 0 ranks after any seller even with a larger need; units without in-stock days or net returns read as no sales", () => {
    const r = run({ receipt: receipt(line([{ size: "M", qty: 30 }])), ledger: [mv(WH, "ready", 50)], levels: [lv("a", 9), lv("b", 9), lv("c", 2)], sold: [sale("a", 5, 0), sale("b", -2, 10), sale("c", 1, 28)] });
    expect(r.lines.map((l) => l.locationId)).toEqual(["c", "a", "b"]);
    expect(why(r, "a")).toBe("Needs 9 to reach 9: 0 ready. No sales in 28 days.");
    expect(why(r, "b")).toBe("Needs 9 to reach 9: 0 ready. No sales in 28 days.");
    expect(r.lines.find((l) => l.locationId === "a")!.perWeek).toBe(0);
  });

  it("owner filter: another owner's ready, inspection and held stock at the warehouse do not count", () => {
    const r = run({
      ledger: [mv(WH, "ready", 2), mv(WH, "ready", 40, M, OTHER), mv(WH, "awaiting-inspection", 7, M, OTHER), mv(WH, "held", 4, M, OTHER), mv(WH, "held", 1)],
      levels: [lv("a", 8)],
    });
    expect(r.sizes[0]).toMatchObject({ ready: 2, inspection: 0, held: 1, toStores: 2 });
  });

  it("only transfers from the warehouse count; picked to a store is asked but does not lower free; dispatched and received are not asked", () => {
    const r = run({
      ledger: [mv(WH, "ready", 10)],
      levels: [lv("a", 8)],
      transfers: [tr("requested", "loc-store-x", "a", 5), tr("picked", WH, "a", 2), tr("dispatched", WH, "a", 3), tr("received", WH, "a", 1), tr("cancelled", WH, "a", 4), tr("received-short", WH, "a", 1), tr("requested", WH, "a", 1, L)],
    });
    expect(r.sizes[0].ready).toBe(10);
    expect(r.lines[0]).toMatchObject({ asked: 2, need: 6, qty: 6 });
  });

  it("two lines with the same SKU are summed; sizes come XS first whatever the line order; one store with two SKUs counts once", () => {
    const r = run({
      receipt: receipt(line([{ size: "L", qty: 4 }, { size: "M", qty: 3 }]), line([{ size: "M", qty: 2 }, { size: "XS", qty: 1 }])),
      ledger: [mv(WH, "ready", 50), mv(WH, "ready", 50, L), mv(WH, "ready", 50, XS)],
      levels: [lv("a", 9), lv("a", 9, L)],
    });
    expect(r.sizes.map((s) => [s.size, s.received])).toEqual([["XS", 1], ["M", 5], ["L", 4]]);
    expect(r.received).toBe(10);
    expect(r.toStores).toBe(9);
    expect(r.stores).toBe(1);
  });

  it("per SKU the sum sent never exceeds min(received, free)", () => {
    const cases = [
      { got: 3, ready: 50 },
      { got: 50, ready: 3 },
      { got: 0, ready: 50 },
    ];
    for (const c of cases) {
      const r = run({ receipt: receipt(line([{ size: "M", qty: c.got }])), ledger: [mv(WH, "ready", c.ready)], levels: [lv("a", 20), lv("b", 20)] });
      expect(r.lines.reduce((n, l) => n + l.qty, 0)).toBe(Math.min(c.got, c.ready));
      expect(r.sizes[0].toStores).toBe(Math.min(c.got, c.ready));
    }
  });

  it("a sized line whose garment has no colour code is left out, next to a good line", () => {
    const materials = [...mat, { id: "nc", kind: "garment" as const, styleCode: "pace-tee" }];
    const r = run({ materials, receipt: receipt(line([{ size: "M", qty: 2 }]), line([{ size: "L", qty: 5 }], "nc")), ledger: [mv(WH, "ready", 50)], levels: [lv("a", 9)] });
    expect(r.sizes.map((s) => s.skuId)).toEqual([M]);
    expect(r.received).toBe(2);
    expect(r.lines.every((l) => typeof l.skuId === "string" && l.skuId.startsWith("sku-"))).toBe(true);
  });
});

describe("splittable edges", () => {
  const materials = [...mat, { id: "f", kind: "fabric" as const }, { id: "nc", kind: "garment" as const, styleCode: "pace-tee" }];
  const plain = (materialId: string) => ({ poLineId: "p", materialId, uom: "pcs" as const, qty: 1, qc: "passed" as const });
  const rc = (o: object = {}) => ({ status: "posted" as const, locationId: WH, lines: [line([{ size: "M", qty: 1 }])], ...o });
  it("accepts a fabric line next to a sized garment line", () => expect(splittable(rc({ lines: [plain("f"), line([{ size: "M", qty: 1 }])] }), materials, WH)).toBe(true));
  it("refuses an unknown material, a garment without colour code, and another warehouse", () => {
    expect(splittable(rc({ lines: [line([{ size: "M", qty: 1 }], "gone")] }), materials, WH)).toBe(false);
    expect(splittable(rc({ lines: [line([{ size: "M", qty: 1 }], "nc")] }), materials, WH)).toBe(false);
    expect(splittable(rc(), materials, "loc-other-wh")).toBe(false);
  });
});
