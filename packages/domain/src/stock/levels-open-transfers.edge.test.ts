// E31.4 edge cases: replenishment counts open transfers (rule R3), driven through the real transfer steps where a stage matters.
import { describe, expect, it } from "vitest";
import { storeSplit } from "../procurement/store-split";
import type { Movement, NewMovement } from "./ledger";
import { suggestions, transfersFromSuggestions, type StockLevel } from "./levels";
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

describe("E31.4: the store split keeps its own arithmetic", () => {
  it("still counts any owner's requests and the asked quantity of a transfer picked short", () => {
    const split = storeSplit({
      receipt: { number: "GRN-1", locationId: W, lines: [{ poLineId: "p", materialId: "g", uom: "pcs", qty: 10, qc: "passed", sizes: [{ size: "M", qty: 10 }] }] },
      materials: [{ id: "g", kind: "garment", styleCode: "pace-tee", colourCode: "ember" }],
      levels: [lv(A)],
      ledger: [mv(M, W, 10)],
      transfers: [tr(4, { ownerId: SG, toLocationId: B }), tr(5, { status: "picked", lines: [{ skuId: M, qty: 5, pickedQty: 3 }] })],
      sold: [],
      ownerId: IN,
    });
    expect(split.sizes[0].ready).toBe(6);
    expect(split.lines[0]).toMatchObject({ asked: 5, need: 5, qty: 5 });
  });
});
