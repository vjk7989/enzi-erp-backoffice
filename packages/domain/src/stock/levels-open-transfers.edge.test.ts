// E31.4 edge cases: replenishment counts open transfers (rule R3), driven through the real transfer steps where a stage matters.
import { describe, expect, it } from "vitest";
import { storeSplit } from "../procurement/store-split";
import type { Movement, NewMovement } from "./ledger";
import { openTransfers, suggestions, transfersFromSuggestions, type StockLevel } from "./levels";
import { cancelTransfer, dispatchTransfer, freeToSend, pickTransfer, receiveTransfer, resolveTransfer, type Step, type Transfer, type TransferCtx } from "./transfer";

const W = "loc-w";
const A = "loc-a";
const B = "loc-b";
/** The kinds of W and A: from the warehouse to a store. */
const KINDS = { from: "warehouse", to: "store" } as const;
const M = "sku-pace-tee-ember-m";
const L = "sku-pace-tee-ember-l";
const BONE = "sku-pace-tee-bone-m";
const IN = "co-in";
const SG = "co-sg";
const ctx: TransferCtx = { user: { id: "u", name: "Founder", role: "founder" }, at: "2026-12-10T00:00:00.000Z" };

let n = 0;
const stored = (m: NewMovement): Movement => ({ ...m, id: `o${n++}`, createdAt: "", updatedAt: "" });
const mv = (skuId: string, locationId: string, qty: number, state: Movement["state"] = "ready", ownerId = IN) => stored({ at: "2026-12-01T00:00:00.000Z", skuId, locationId, state, ownerId, qty, kind: "opening", by: "t" });
const lv = (locationId: string, min = 4, max = 10, skuId = M): StockLevel => ({ id: `l-${locationId}-${skuId}`, skuId, locationId, min, max, createdAt: "", updatedAt: "" });
const tr = (qty: number, o: Partial<Transfer> = {}, skuId = M): Transfer => ({
  id: `t${n++}`, number: `TR-${n}`, fromLocationId: W, toLocationId: A, ownerId: IN, status: "requested", requestedBy: "u", requestedAt: "", history: [], createdAt: "", updatedAt: "", lines: [{ skuId, qty }], ...o,
});
const run = (levels: StockLevel[], ledger: Movement[], transfers: Transfer[], sales: Parameters<typeof suggestions>[2] = []) => suggestions(levels, ledger, sales, W, IN, transfers);

/** A warehouse of 20, store A empty (min 4, max 10), and one transfer of 6 that moves through its stages. */
function flow() {
  const s = { ledger: [mv(M, W, 20)], t: tr(6) };
  return {
    step(f: (t: Transfer, stock: Movement[]) => Step) {
      const r = f(s.t, s.ledger);
      if (!r.ok) throw new Error(r.error);
      s.ledger.push(...r.movements.map(stored));
      s.t = { ...s.t, ...r.patch };
    },
    row: () => run([lv(A)], s.ledger, [s.t])[0],
    split: () => split([lv(A)], s.ledger, [s.t]),
    free: () => freeToSend(s.ledger, [s.t], M, W, IN),
  };
}
const pick = (qty: number) => (t: Transfer) => pickTransfer(t, [{ skuId: M, qty }], ctx, { [M]: "not on the shelf" });

describe("E31.4 AC1: every stage of one transfer", () => {
  it("requested, picked short, dispatched, received short, resolved: each piece counts once", () => {
    const f = flow();
    expect(f.row()).toMatchObject({ asked: 6, onTheWay: 0, need: 4, qty: 4 });
    expect(f.free()).toBe(14);
    f.step(pick(5));
    expect(f.row()).toMatchObject({ asked: 5, onTheWay: 0, need: 5, qty: 5 });
    expect(f.free()).toBe(15);
    f.step((t, stock) => dispatchTransfer(t, ctx, stock));
    expect(f.row()).toMatchObject({ asked: 0, onTheWay: 5, need: 5 });
    expect(f.free()).toBe(15);
    f.step((t) => receiveTransfer(t, { [M]: 2 }, ctx, KINDS));
    expect(f.row()).toMatchObject({ asked: 0, ready: 2, onTheWay: 3, need: 5 });
    f.step((t) => resolveTransfer(t, [{ skuId: M, found: 0, claimed: 0, writtenOff: 3 }], "lost", ctx, KINDS));
    expect(f.row()).toMatchObject({ asked: 0, ready: 2, onTheWay: 0, need: 8 });
    expect(f.free()).toBe(15);
  });
  it("picking in full changes nothing in the suggestion or the free figure", () => {
    const f = flow();
    const before = [f.row(), f.free()];
    f.step(pick(6));
    expect([f.row(), f.free()]).toEqual(before);
  });
  it.each(["requested", "picked"])("cancelling a %s transfer gives back the full need and the full warehouse stock", (stage) => {
    const f = flow();
    if (stage === "picked") f.step(pick(5));
    f.step((t, stock) => cancelTransfer(t, ctx, stock));
    expect(f.row()).toMatchObject({ asked: 0, need: 10, qty: 10 });
    expect(f.free()).toBe(20);
  });
});

describe("E31.4 R3: which transfers count", () => {
  it("another company's transfer changes neither the need nor the free stock", () => {
    expect(run([lv(A)], [mv(M, W, 10), mv(M, W, 10, "ready", SG)], [tr(6, { ownerId: SG }), tr(3, { ownerId: SG, status: "picked", lines: [{ skuId: M, qty: 3, pickedQty: 3 }] })])[0]).toMatchObject({ asked: 0, need: 10, qty: 10 });
  });
  it("a transfer from another place, or of another size, does not count", () => {
    expect(run([lv(A)], [mv(M, W, 10)], [tr(6, { fromLocationId: B }), tr(6, {}, L)])[0]).toMatchObject({ asked: 0, need: 10, qty: 10 });
  });
  it("sums several open transfers; the row is there at one piece short and gone at the maximum", () => {
    const half = tr(5, { status: "picked", lines: [{ skuId: M, qty: 5, pickedQty: 5 }] });
    expect(run([lv(A)], [mv(M, W, 50)], [half, tr(4)])[0]).toMatchObject({ asked: 9, need: 1, qty: 1 });
    expect(run([lv(A)], [mv(M, W, 50)], [half, tr(5)])).toEqual([]);
    expect(run([lv(A)], [mv(M, W, 50)], [half, tr(6)])).toEqual([]);
  });
  it("the reason is the spec sentence with all three parts", () => {
    const [s] = run([lv(A, 4, 12)], [mv(M, W, 50), mv(M, A, 3), mv(M, A, 2, "on-the-way")], [tr(5)]);
    expect(s.need).toBe(2);
    expect(s.reason).toContain("3 ready, 2 on the way and 5 already asked for, minimum 4");
  });
});

describe("E31.4 R3: the warehouse free figure", () => {
  it("two stores share what is left after a request to a third place; the best seller goes first", () => {
    const out = run([lv(A), lv(B)], [mv(M, W, 20)], [tr(7, { toLocationId: "loc-c" })], [{ skuId: M, locationId: B, units: 9 }]);
    expect(out.map((s) => [s.locationId, s.need, s.qty])).toEqual([[A, 10, 3], [B, 10, 10]]);
  });
  it("requests above the ready stock leave zero free, never a negative quantity", () => {
    expect(run([lv(A)], [mv(M, W, 5)], [tr(8, { toLocationId: B })])[0]).toMatchObject({ need: 10, qty: 0 });
  });
  it("similar item: shows its free pieces, skips one fully asked for, and appears when requests take all of the asked size", () => {
    const ledger = [mv(M, W, 4), mv(L, W, 7), mv(BONE, W, 3)];
    const mGone = tr(4, { toLocationId: B });
    expect(run([lv(A)], ledger, [mGone, tr(5, { toLocationId: B }, L)])[0].similar).toEqual({ skuId: L, ready: 2 });
    expect(run([lv(A)], ledger, [mGone, tr(7, { toLocationId: B }, L)])[0].similar).toEqual({ skuId: BONE, ready: 3 });
    expect(run([lv(A)], ledger, [])[0]).not.toHaveProperty("similar");
  });
});

describe("E31.4 AC2: create twice", () => {
  it.each([50, 13])("with %i in the warehouse, the second list has nothing left to send", (stock) => {
    const levels = [lv(A), lv(B)];
    const ledger = [mv(M, W, stock)];
    const made = transfersFromSuggestions(run(levels, ledger, []).filter((s) => s.qty > 0), W, IN, ctx, []);
    if (!made.ok) throw new Error(made.error);
    const open = made.transfers.map((t, i) => ({ ...t, id: `new${i}`, createdAt: "", updatedAt: "" }));
    expect(open.flatMap((t) => t.lines).reduce((s, l) => s + l.qty, 0)).toBe(Math.min(stock, 20));
    expect(run(levels, ledger, open).filter((s) => s.qty > 0)).toEqual([]);
  });
});

// E38.9 (R5): asked for = transfers of the same owner; once picked, the picked quantity counts. The store split and Replenishment agree.
/** The store split of a receipt of `got` pieces of M, on the same data as `run`. */
const split = (levels: StockLevel[], ledger: Movement[], transfers: Transfer[], got = 10) =>
  storeSplit({
    receipt: { number: "GRN-1", locationId: W, lines: [{ poLineId: "p", materialId: "g", uom: "pcs", qty: got, qc: "passed", sizes: [{ size: "M", qty: got }] }] },
    materials: [{ id: "g", kind: "garment", styleCode: "pace-tee", colourCode: "ember" }],
    levels, ledger, transfers, sold: [], ownerId: IN,
  });
const pickedTr = (qty: number, pickedQty: number | undefined, o: Partial<Transfer> = {}) => tr(qty, { status: "picked", lines: [{ skuId: M, qty, pickedQty }], ...o });

describe("E38.9: the store split counts transfers like Replenishment", () => {
  it("leaves out another owner's request and counts the picked quantity of a transfer picked short", () => {
    const r = split([lv(A)], [mv(M, W, 10)], [tr(4, { ownerId: SG, toLocationId: B }), pickedTr(5, 3)]);
    expect(r.sizes[0].ready).toBe(10);
    expect(r.lines[0]).toMatchObject({ asked: 3, need: 7, qty: 7 });
  });

  it("AC1: the spec example needs 5 on both pages, and both sentences say 3 already asked for", () => {
    const ledger = [mv(M, W, 50), mv(M, A, 2)];
    const transfers = [pickedTr(6, 3), tr(5, { ownerId: SG })];
    const r = split([lv(A)], ledger, transfers);
    expect(r.sizes[0].ready).toBe(50);
    expect(r.lines[0]).toMatchObject({ ready: 2, asked: 3, need: 5, qty: 5, reason: "Needs 5 to reach 10: 2 ready, 3 already asked for. No sales in 28 days." });
    expect(run([lv(A)], ledger, transfers)).toEqual([
      { id: `${A}|${M}`, locationId: A, skuId: M, ready: 2, onTheWay: 0, asked: 3, min: 4, max: 10, need: 5, qty: 5, reason: "Below minimum: 2 ready and 3 already asked for, minimum 4, maximum 10." },
    ]);
  });

  // The store wants 1000 and the receipt has 1000, so the quantity given is the free stock of the warehouse, on both pages.
  it.each<[string, Transfer[], number, number]>([
    ["no transfers", [], 0, 20],
    ["requested counts in full", [tr(6)], 6, 14],
    ["requested exactly the stock", [tr(20)], 20, 0],
    ["requested above the stock", [tr(25)], 25, 0],
    ["requested for another store", [tr(7, { toLocationId: B })], 0, 13],
    ["the SKU on two lines", [tr(5, { lines: [{ skuId: M, qty: 2 }, { skuId: L, qty: 9 }, { skuId: M, qty: 3 }] })], 5, 15],
    ["picked short", [pickedTr(6, 3)], 3, 20],
    ["picked zero", [pickedTr(6, 0)], 0, 20],
    ["picked without a picked quantity", [pickedTr(6, undefined)], 0, 20],
    ["cancelled, before and after picking", [tr(6, { status: "cancelled" }), pickedTr(5, 4, { status: "cancelled" })], 0, 20],
    ["dispatched, received, received short", [pickedTr(6, 6, { status: "dispatched" }), pickedTr(5, 5, { status: "received" }), pickedTr(4, 4, { status: "received-short" })], 0, 20],
    ["another owner's, requested and picked", [tr(5, { ownerId: SG }), pickedTr(4, 4, { ownerId: SG })], 0, 20],
    ["all together", [tr(6), pickedTr(5, 2), tr(5, { ownerId: SG }), tr(4, { status: "cancelled" })], 8, 14],
  ])("AC2, AC3: same asked quantity and free stock on both pages: %s", (_, transfers, asked, free) => {
    const levels = [lv(A, 4, 1000)];
    const ledger = [mv(M, W, 20), mv(M, W, 30, "ready", SG)];
    const r = split(levels, ledger, transfers, 1000);
    const want = { asked, need: 1000 - asked, qty: free };
    expect(r.sizes[0].ready).toBe(free);
    expect(r.lines[0]).toMatchObject(want);
    expect(run(levels, ledger, transfers)[0]).toMatchObject(want);
  });

  it("AC2: both pages agree at each real step: requested, picked short, dispatched, received", () => {
    const f = flow();
    const check = (want: { asked: number; onTheWay: number; ready: number; need: number }, free: number) => {
      const r = f.split();
      expect(r.lines[0]).toMatchObject(want);
      expect(f.row()).toMatchObject(want);
      expect([r.sizes[0].ready, f.free()]).toEqual([free, free]);
    };
    check({ asked: 6, onTheWay: 0, ready: 0, need: 4 }, 14);
    f.step(pick(3));
    check({ asked: 3, onTheWay: 0, ready: 0, need: 7 }, 17);
    f.step((t, stock) => dispatchTransfer(t, ctx, stock));
    check({ asked: 0, onTheWay: 3, ready: 0, need: 7 }, 17);
    f.step((t) => receiveTransfer(t, { [M]: 3 }, ctx, KINDS));
    check({ asked: 0, onTheWay: 0, ready: 3, need: 7 }, 17);
  });

  it("the picked quantity decides at the maximum: one short gives a row of 1, exactly full gives none", () => {
    const ledger = [mv(M, W, 50), mv(M, A, 2)];
    for (const list of [split([lv(A)], ledger, [pickedTr(9, 7)]).lines, run([lv(A)], ledger, [pickedTr(9, 7)])]) expect(list.map((l) => [l.asked, l.need, l.qty])).toEqual([[7, 1, 1]]);
    for (const list of [split([lv(A)], ledger, [pickedTr(9, 8)]).lines, run([lv(A)], ledger, [pickedTr(9, 8)])]) expect(list).toEqual([]);
  });

  it("only another owner's stock at the warehouse: nothing is free on either page", () => {
    const ledger = [mv(M, W, 30, "ready", SG)];
    const r = split([lv(A)], ledger, []);
    expect(r.sizes[0].ready).toBe(0);
    expect(r.lines[0]).toMatchObject({ need: 10, qty: 0 });
    expect(run([lv(A)], ledger, [])[0]).toMatchObject({ need: 10, qty: 0 });
  });

  it("openTransfers: empty list, only the owner's, and the given transfers are not changed", () => {
    const given = [pickedTr(6, 3), tr(4), tr(5, { ownerId: SG })];
    const before = structuredClone(given);
    expect(openTransfers([], IN)).toEqual([]);
    expect(openTransfers(given, IN).map((t) => [t.id, t.lines[0].qty])).toEqual([[given[0].id, 3], [given[1].id, 4]]);
    expect(given).toEqual(before);
  });
});
