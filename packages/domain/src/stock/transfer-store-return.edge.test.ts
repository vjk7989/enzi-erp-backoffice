// E31.8 edge cases: pieces a store sends back to the warehouse wait for inspection (rule R6), driven through the real transfer steps.
import { describe, expect, it } from "vitest";
import { stockValue } from "../finance/valuation";
import { LOCATION_KINDS } from "../masters";
import { reserve } from "../sales/order";
import { transferPickRows } from "../warehouse/pick";
import { planPutaway, putawayQueue, type PutawayBin } from "../warehouse/putaway";
import { balances, onHand, saleOut, sellable, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { suggestions } from "./levels";
import { releaseStock, type ReleaseTo } from "./receipt-stock";
import {
  availableToSend,
  COURIER_CLAIM,
  dispatchTransfer,
  landingState,
  pickTransfer,
  receiveTransfer,
  resolveTransfer,
  type PlaceKind,
  type Step,
  type Transfer,
  type TransferCtx,
} from "./transfer";

const AT = "2026-12-10T09:00:00.000Z";
const FROM = "loc-from";
const TO = "loc-bhiwandi"; // where web orders reserve stock
const IN = "co-in";
const M = "sku-pace-tee-ember-m";
const L = "sku-pace-tee-ember-l";
const founder: TransferCtx = { user: { id: "u", name: "Founder", role: "founder" }, at: AT };
const RETURN = { from: "store", to: "warehouse" } as const;
type Kinds = { from: PlaceKind; to: PlaceKind };

let n = 0;
const stored = (m: NewMovement): Movement => ({ ...m, id: `r${n++}`, createdAt: AT, updatedAt: AT });
const opening = (skuId: string, locationId: string, qty: number) => stored({ at: AT, skuId, locationId, state: "ready", ownerId: IN, qty, kind: "opening", by: "Seed" });

/** M x 10 and L x 4, already dispatched from FROM to TO. */
function sent() {
  const s = {
    mv: [opening(M, FROM, 10), opening(L, FROM, 4)],
    t: {
      id: "tr-r", createdAt: AT, updatedAt: AT, number: "TR-000031", fromLocationId: FROM, toLocationId: TO, ownerId: IN,
      lines: [{ skuId: M, qty: 10 }, { skuId: L, qty: 4 }], status: "requested", requestedBy: "u", requestedAt: AT, history: [],
    } as Transfer,
    write(batch: readonly NewMovement[]) {
      expect(validateMovementBatch(s.mv, batch)).toEqual([]);
      s.mv = [...s.mv, ...batch.map(stored)];
    },
    step(r: Step) {
      if (!r.ok) throw new Error(r.error);
      s.write(r.movements);
      s.t = { ...s.t, ...r.patch };
      return r.movements;
    },
    receive: (counts: Record<string, number>, kinds: Kinds) => s.step(receiveTransfer(s.t, counts, founder, kinds)),
    release: (skuId: string, to: ReleaseTo, qty: number) =>
      s.write(releaseStock({ source: { type: "transfer", id: s.t.id }, skuId, locationId: TO, ownerId: IN, from: "awaiting-inspection", to, defectTypeId: "def-stain", qty, at: AT, by: { id: "q", name: "QC", role: "qc" } })),
    /** What lies at the destination: "state:qty" for one SKU. */
    at: (skuId: string) => balances(s.mv, { skuId, locationId: TO }).map((r) => `${r.state}:${r.qty}`).sort(),
  };
  s.step(pickTransfer(s.t, [{ skuId: M, qty: 10 }, { skuId: L, qty: 4 }], founder));
  s.step(dispatchTransfer(s.t, founder, s.mv));
  return s;
}
const res = (skuId: string, found: number, claimed = 0, writtenOff = 0) => ({ skuId, found, claimed, writtenOff });

describe("edge: landingState", () => {
  it("of every pair of place kinds, only store to warehouse waits", () => {
    const waits = LOCATION_KINDS.flatMap((from) => LOCATION_KINDS.filter((to) => landingState(from, to) !== "ready").map((to) => [from, to, landingState(from, to)]));
    expect(waits).toEqual([["store", "warehouse", "awaiting-inspection"]]);
  });
});

describe("edge: receiving a store return", () => {
  it("in full: every piece waits, none is ready, none is left on the way", () => {
    const s = sent();
    const written = s.receive({}, RETURN);
    expect(s.t.status).toBe("received");
    expect([s.at(M), s.at(L)]).toEqual([["awaiting-inspection:10"], ["awaiting-inspection:4"]]);
    expect(written.every((m) => m.kind === "state-change" && m.refType === "transfer" && m.refId === "tr-r")).toBe(true);
  });

  it("short, with one line not there at all: only the counted pieces wait", () => {
    const s = sent();
    const written = s.receive({ [M]: 9, [L]: 0 }, RETURN);
    expect(s.t.status).toBe("received-short");
    expect(s.at(M)).toEqual(["awaiting-inspection:9", "on-the-way:1"]);
    expect(s.at(L)).toEqual(["on-the-way:4"]);
    expect(written.some((m) => m.skuId === L)).toBe(false);
  });

  it("found pieces wait too; claimed and written-off pieces leave exactly as on any other route", () => {
    const close = (kinds: Kinds) => {
      const s = sent();
      s.receive({ [M]: 7, [L]: 2 }, kinds);
      const written = s.step(resolveTransfer(s.t, [res(M, 1, 1, 1), res(L, 0, 0, 2)], "Torn", founder, kinds));
      return { s, left: written.filter((m) => m.kind === "adjustment") };
    };
    const back = close(RETURN);
    expect(back.s.t.status).toBe("closed");
    expect([back.s.at(M), back.s.at(L)]).toEqual([["awaiting-inspection:8"], ["awaiting-inspection:2"]]);
    expect(back.left.map((m) => [m.skuId, m.state, m.qty, m.reason])).toEqual([[M, "on-the-way", -1, COURIER_CLAIM], [M, "on-the-way", -1, "Torn"], [L, "on-the-way", -2, "Torn"]]);
    expect(back.left).toEqual(close({ from: "warehouse", to: "store" }).left);
  });
});

describe("edge: every other route is unchanged", () => {
  it.each<[PlaceKind, PlaceKind]>([["warehouse", "store"], ["store", "store"], ["warehouse", "warehouse"]])("%s to %s: received and found pieces are ready", (from, to) => {
    const s = sent();
    s.receive({ [M]: 7 }, { from, to });
    expect([s.at(M), s.at(L)]).toEqual([["on-the-way:3", "ready:7"], ["ready:4"]]);
    s.step(resolveTransfer(s.t, [res(M, 3)], "", founder, { from, to }));
    expect(s.at(M)).toEqual(["ready:10"]);
  });
});

describe("edge: what can be done with the returned pieces", () => {
  const bins: PutawayBin[] = [{ code: "A-01", locationId: TO, zoneKind: "storage" }];
  /** Everything that takes stock, asked for 5 pieces of M at the warehouse. */
  const uses = (mv: Movement[]) => {
    const order = reserve({ id: "o1", lines: [{ skuId: M, qty: 5, unitPrice: 1, reservedQty: 0, shippedQty: 0, cancelledQty: 0, returnedQty: 0 }] }, mv, { at: AT, by: "Web" });
    const place = planPutaway(
      { locationId: TO, toBin: "A-01", lines: putawayQueue(mv, TO).filter((r) => r.skuId === M), bins, ledger: mv, styleColourOf: () => "pace-ember" },
      { role: "warehouse", name: "W" }, AT, "p1",
    );
    return {
      till: sellable(mv, M, TO, { channel: "store", ownerId: IN }),
      online: sellable(mv, M, TO, { channel: "online", ownerId: IN }),
      sale: validateMovementBatch(mv, [saleOut({ skuId: M, locationId: TO, ownerId: IN, qty: 5, at: AT, by: "Till", refId: "s1" })]).length === 0,
      reserved: order.ok ? order.patch.lines[0]!.reservedQty : -1,
      send: availableToSend(mv, M, TO, IN),
      picked: transferPickRows([{ skuId: M, qty: 5 }], mv, TO, IN).rows.reduce((q, r) => q + r.qty, 0),
      suggested: suggestions([{ id: "l", skuId: M, locationId: "loc-store-x", min: 4, max: 5, createdAt: "", updatedAt: "" }], mv, [], TO, IN)[0]!.qty,
      putAway: place.ok,
    };
  };

  it("nothing until they pass, everything after", () => {
    const s = sent();
    s.receive({}, RETURN);
    expect(uses(s.mv)).toEqual({ till: 0, online: 0, sale: false, reserved: 0, send: 0, picked: 0, suggested: 0, putAway: false });
    s.release(M, "ready", 10);
    expect(uses(s.mv)).toEqual({ till: 10, online: 8, sale: true, reserved: 5, send: 10, picked: 5, suggested: 5, putAway: true });
  });

  it("pass 4, hold 3, reject 3: only the passed 4 can be used, and nothing is left waiting", () => {
    const s = sent();
    s.receive({}, RETURN);
    s.release(M, "ready", 4);
    s.release(M, "held", 3);
    s.release(M, "rejected", 3);
    expect(s.at(M)).toEqual(["held:3", "ready:4", "rejected:3"]);
    expect(uses(s.mv)).toMatchObject({ till: 4, sale: false, send: 4, picked: 4, suggested: 4 });
  });
});

describe("edge: stock value and older transfers", () => {
  it("waiting pieces are worth what ready pieces were", () => {
    const value = (kinds: Kinds) => {
      const s = sent();
      s.receive({ [M]: 9 }, kinds);
      const avg = (avgMinor: number) => ({ qty: 10, valueMinor: avgMinor * 10, avgMinor, standard: false });
      return stockValue(s.mv, { [M]: avg(12_345), [L]: avg(20_000) }, IN);
    };
    expect(value(RETURN)).toEqual(value({ from: "warehouse", to: "warehouse" }));
    expect(value(RETURN)).toMatchObject({ ok: true, patch: { totalMinor: 9 * 12_345 + 4 * 20_000, unvalued: [] } });
  });

  it("a return received short before this change keeps its ready pieces; only a piece found now waits", () => {
    const s = sent();
    s.receive({ [M]: 8 }, { from: "warehouse", to: "warehouse" }); // before the change every receipt landed ready
    s.step(resolveTransfer(s.t, [res(M, 2)], "", founder, RETURN));
    expect(s.at(M)).toEqual(["awaiting-inspection:2", "ready:8"]);
    expect(onHand(s.mv, { skuId: L, locationId: TO, state: "ready" })).toBe(4);
  });
});
