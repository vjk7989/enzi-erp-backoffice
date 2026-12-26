import { describe, expect, it } from "vitest";
import { balances, onHand, saleOut, stateChange, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { planBinMove, STORE_CANNOT_MOVE } from "./bin-move";
import { transferPickRows } from "../warehouse/pick";
import {
  accountedFor,
  availableToSend,
  cancelTransfer,
  COURIER_CLAIM,
  dispatchTransfer,
  pickTransfer,
  receiveTransfer,
  requestProblems,
  requestTransfer,
  resolveTransfer,
  totalMissing,
  type Carton,
  type Step,
  type Transfer,
  type TransferCtx,
} from "./transfer";

const AT = "2026-12-10T09:00:00.000Z";
const WH = "loc-wh";
const ST = "loc-store-a";
/** The kinds of WH and ST: every transfer here goes from the warehouse to a store. */
const KINDS = { from: "warehouse", to: "store" } as const;
const ctxOf = (role: string, locationId?: string): TransferCtx => ({ user: { id: `u-${role}`, name: role, role: role as never, ...(locationId ? { locationId } : {}) }, at: AT });
const wh = ctxOf("warehouse");
const founder = ctxOf("founder");
const store = ctxOf("store", ST);

let seq = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-e-${++seq}`, createdAt: AT, updatedAt: AT });
const put = (skuId: string, qty: number, o: { bin?: string; owner?: string; loc?: string; state?: Movement["state"]; lot?: string } = {}) =>
  stamp({
    at: AT, skuId, locationId: o.loc ?? WH, ...(o.bin ? { binId: o.bin } : {}), ...(o.lot ? { lotId: o.lot } : {}),
    state: o.state ?? "ready", ownerId: o.owner ?? "co-in", qty, kind: "opening", by: "Seed",
  });

const base: Transfer = {
  id: "t-edge", createdAt: AT, updatedAt: AT, number: "TR-000009", fromLocationId: WH, toLocationId: ST, ownerId: "co-in",
  lines: [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], status: "requested", requestedBy: "u-store", requestedAt: AT, history: [],
};
const must = (s: Step) => {
  if (!s.ok) throw new Error(s.error);
  return s;
};
const apply = (t: Transfer, mv: Movement[], s: Step) => {
  const ok = must(s);
  expect(validateMovementBatch(mv, ok.movements)).toEqual([]);
  return { t: { ...t, ...ok.patch } as Transfer, mv: [...mv, ...ok.movements.map(stamp)] };
};
const q = (mv: readonly Movement[], loc: string, state: string, sku = "s1") => onHand(mv, { skuId: sku, locationId: loc, state: state as never });
const pickedOf = (lines: Transfer["lines"]): Transfer => ({ ...base, status: "picked", lines });
/** Every short line gets this reason. */
const WHY = { s1: "Bin was empty", s2: "Bin was empty" };
/** The rows the desktop would build: `pick[sku]` pieces (default: all asked), taken from where they are. */
const rowsOf = (t: Transfer, mv: readonly Movement[], pick: Record<string, number> = {}) =>
  transferPickRows(t.lines.map((l) => ({ skuId: l.skuId, qty: pick[l.skuId] ?? l.qty })).filter((l) => l.qty > 0), mv, t.fromLocationId, t.ownerId).rows;
const pickOn = (t: Transfer, mv: Movement[], pick: Record<string, number> = {}) => apply(t, mv, pickTransfer(t, rowsOf(t, mv, pick), wh, WHY));
/** Sum of a batch's quantities per SKU: paired movements net to zero. */
const net = (batch: readonly NewMovement[]) => {
  const out: Record<string, number> = {};
  for (const m of batch) out[m.skuId] = Math.round(((out[m.skuId] ?? 0) + m.qty) * 1000) / 1000;
  return out;
};
const noNegatives = (mv: readonly Movement[]) => expect(balances(mv).filter((r) => r.negative)).toEqual([]);
const outs = (s: Step) => must(s).movements.filter((m) => m.kind === "transfer-out").map((m) => [m.skuId, m.binId, m.state, m.qty]);

/** requested -> picked -> dispatched on a ledger with s1=20, s2=8 at the warehouse. */
const dispatched = (pick: Record<string, number> = {}) => {
  let mv = [put("s1", 20), put("s2", 8)];
  let t = base;
  ({ t, mv } = pickOn(t, mv, pick));
  ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
  return { t, mv };
};

describe("request edges", () => {
  const ok = { fromLocationId: WH, toLocationId: ST, ownerId: "co-in", lines: [{ skuId: "s1", qty: 1 }] };
  it("the same from and to place is refused with a sentence", () => {
    expect(requestProblems({ ...ok, toLocationId: WH })).toContain("It has to go to a different place.");
    expect(requestTransfer({ ...ok, toLocationId: WH }, store, [])).toEqual({ ok: false, error: "It has to go to a different place." });
  });
  it("empty from / to are refused, and do not also claim 'same place'", () => {
    const p = requestProblems({ ...ok, fromLocationId: "", toLocationId: "" });
    expect(p).toContain("Choose where it comes from.");
    expect(p).toContain("Choose where it goes.");
    expect(p).not.toContain("It has to go to a different place.");
  });
  it.each([0, -1, Number.NaN])("qty %s is refused", (qty) => {
    expect(requestTransfer({ ...ok, lines: [{ skuId: "s1", qty }] }, store, []).ok).toBe(false);
  });
  it("a decimal qty is accepted", () => {
    const r = requestTransfer({ ...ok, lines: [{ skuId: "s1", qty: 0.5 }] }, store, []);
    expect(r.ok && r.transfer.lines).toEqual([{ skuId: "s1", qty: 0.5 }]);
  });
  it("the auditor and designer cannot request; numbering starts at 1 with no existing numbers", () => {
    expect(requestTransfer(ok, ctxOf("auditor"), []).ok).toBe(false);
    expect(requestTransfer(ok, ctxOf("designer"), []).ok).toBe(false);
    const r = requestTransfer(ok, wh, []);
    expect(r.ok && r.transfer.number).toBe("TR-000001");
  });
});

describe("pick edges", () => {
  it("a pick less than requested keeps the asked qty, records the picked qty and reason, and reserves what was picked", () => {
    const s = must(pickTransfer(base, [{ skuId: "s1", qty: 4 }, { skuId: "s2", qty: 5 }], wh, { s1: "Bin was empty" }));
    expect(s.patch.lines).toEqual([{ skuId: "s1", qty: 10, pickedQty: 4, shortReason: "Bin was empty" }, { skuId: "s2", qty: 5, pickedQty: 5 }]);
    expect(s.movements.map((m) => [m.skuId, m.state, m.qty])).toEqual([["s1", "ready", -4], ["s1", "reserved", 4], ["s2", "ready", -5], ["s2", "reserved", 5]]);
    expect(s.patch.history).toHaveLength(1);
    expect(s.patch.history![0].text).toMatch(/picked 9 pieces/);
  });
  it("a pick of 0 on one line is allowed (with a reason); dispatch then writes nothing for that line", () => {
    const { t, mv } = dispatched({ s2: 0 });
    expect(t.lines.find((l) => l.skuId === "s2")).toMatchObject({ pickedQty: 0, shortReason: "Bin was empty" });
    expect(mv.filter((m) => m.skuId === "s2" && m.kind !== "opening")).toEqual([]);
    expect(q(mv, WH, "ready", "s2")).toBe(8);
    expect(q(mv, ST, "on-the-way", "s2")).toBe(0);
  });
  it("a line left out of the rows counts as 0 picked and needs a reason (a SKU left out is no longer picked in full)", () => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: 10 }], wh)).toEqual({ ok: false, error: "Say why fewer than 5 pieces of s2 were picked." });
    expect(must(pickTransfer(base, [{ skuId: "s1", qty: 10 }], wh, { s2: "Not found" })).patch.lines?.map((l) => l.pickedQty)).toEqual([10, 0]);
  });
  it("picking nothing is refused: no rows at all, or only rows of 0", () => {
    expect(pickTransfer(base, [], wh, WHY)).toEqual({ ok: false, error: "Nothing was picked. Cancel the transfer instead." });
    expect(pickTransfer(base, [{ skuId: "s1", qty: 0 }, { skuId: "s2", qty: 0 }], wh, WHY)).toEqual({ ok: false, error: "Every picked row needs an item on this transfer and a quantity above zero." });
  });
  it.each([-1, 10.001, Number.NaN, Number.POSITIVE_INFINITY])("a row of %s is refused", (n) => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: n }, { skuId: "s2", qty: 5 }], wh, WHY).ok).toBe(false);
  });
  it("more than asked is refused with a sentence, even split across bins; exactly the asked qty across bins is fine", () => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: 10.001 }, { skuId: "s2", qty: 5 }], wh)).toEqual({ ok: false, error: "Pick between 0 and 10 pieces of s1." });
    expect(pickTransfer(base, [{ skuId: "s1", binId: "A-01-01", qty: 6 }, { skuId: "s1", binId: "B-01-01", qty: 5 }, { skuId: "s2", qty: 5 }], wh).ok).toBe(false);
    const s = must(pickTransfer(base, [{ skuId: "s1", binId: "A-01-01", qty: 6 }, { skuId: "s1", binId: "B-01-01", qty: 4 }, { skuId: "s2", qty: 5 }], wh));
    expect(s.patch.lines?.map((l) => l.pickedQty)).toEqual([10, 5]);
  });
  it("exactly the asked qty and a decimal pick are both accepted; decimal rows sum without float residue", () => {
    expect(must(pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 2.5 }], wh, WHY)).patch.lines?.map((l) => l.pickedQty)).toEqual([10, 2.5]);
    const s = must(pickTransfer({ ...base, lines: [{ skuId: "s1", qty: 0.3 }] }, [{ skuId: "s1", qty: 0.1 }, { skuId: "s1", binId: "A-01-01", qty: 0.2 }], wh));
    expect(s.patch.lines?.[0].pickedQty).toBe(0.3);
    expect(s.patch.lines?.[0].shortReason).toBeUndefined();
  });
  it("an unknown SKU is refused, even next to good rows", () => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }, { skuId: "s9", qty: 1 }], wh)).toEqual({ ok: false, error: "Every picked row needs an item on this transfer and a quantity above zero." });
  });
  it("a double pick is refused", () => {
    const t = { ...base, ...must(pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], wh)).patch } as Transfer;
    expect(pickTransfer(t, [{ skuId: "s1", qty: 1 }], wh, WHY)).toEqual({ ok: false, error: "Only a requested transfer can be picked." });
    for (const status of ["dispatched", "received", "received-short", "closed", "cancelled"] as const) expect(pickTransfer({ ...base, status }, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], wh).ok, status).toBe(false);
  });
  it("auditor, designer, sourcing and store cannot pick", () => {
    const full = [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }];
    for (const r of ["auditor", "designer", "sourcing", "store", "qc", "finance"]) expect(pickTransfer(base, full, ctxOf(r, ST)).ok, r).toBe(false);
    expect(pickTransfer(base, full, founder).ok).toBe(true);
  });
});

describe("pick reasons", () => {
  const short = [{ skuId: "s1", qty: 4 }, { skuId: "s2", qty: 5 }];
  it.each(["", " ", "\t", "\n  \n"])("a whitespace reason %j is refused", (r) => {
    expect(pickTransfer(base, short, wh, { s1: r })).toEqual({ ok: false, error: "Say why fewer than 10 pieces of s1 were picked." });
  });
  it("the reason is trimmed when kept", () => {
    expect(must(pickTransfer(base, short, wh, { s1: "  Torn bag \n" })).patch.lines?.[0].shortReason).toBe("Torn bag");
  });
  it("a reason given for a line picked in full is ignored, not refused, and not stored", () => {
    const s = must(pickTransfer(base, short, wh, { s1: "Bin was empty", s2: "Not short at all" }));
    expect(s.patch.lines?.[1]).toEqual({ skuId: "s2", qty: 5, pickedQty: 5 });
  });
  it("a reason for a SKU not on the transfer is ignored", () => {
    const s = must(pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], wh, { s9: "?" }));
    expect(s.patch.lines?.every((l) => !("shortReason" in l))).toBe(true);
  });
  it("a reason on the wrong short line does not cover the other one", () => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: 4 }, { skuId: "s2", qty: 1 }], wh, { s1: "x" })).toEqual({ ok: false, error: "Say why fewer than 5 pieces of s2 were picked." });
  });
});

describe("pick reserves on the ledger", () => {
  it("each row is a ready -> reserved pair at its bin, under refType transfer and this transfer's id; pairs net to zero per SKU", () => {
    const mv = [put("s1", 6, { bin: "A-01-01" }), put("s1", 9), put("s2", 8)];
    const s = must(pickTransfer(base, rowsOf(base, mv), wh));
    expect(s.movements.every((m) => m.kind === "state-change" && m.refType === "transfer" && m.refId === "t-edge" && m.locationId === WH && m.ownerId === "co-in")).toBe(true);
    expect(s.movements.map((m) => [m.skuId, m.binId, m.state, m.qty])).toEqual([
      ["s1", "A-01-01", "ready", -6], ["s1", "A-01-01", "reserved", 6],
      ["s1", undefined, "ready", -4], ["s1", undefined, "reserved", 4],
      ["s2", undefined, "ready", -5], ["s2", undefined, "reserved", 5],
    ]);
    expect(net(s.movements)).toEqual({ s1: 0, s2: 0 });
    const after = apply(base, mv, s).mv;
    noNegatives(after);
    expect(onHand(after, { skuId: "s1", locationId: WH })).toBe(15);
  });
  it("a row with no bin picks from the receiving area: no binId key on its movements", () => {
    const s = must(pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], wh));
    expect(s.movements.every((m) => !("binId" in m))).toBe(true);
    expect(validateMovementBatch([put("s1", 10), put("s2", 5)], s.movements)).toEqual([]);
  });
  it("the guard refuses a row beyond what its bin holds, though the place has more elsewhere", () => {
    const mv = [put("s1", 3, { bin: "A-01-01" }), put("s1", 100), put("s2", 8)];
    const s = must(pickTransfer(base, [{ skuId: "s1", binId: "A-01-01", qty: 10 }, { skuId: "s2", qty: 5 }], wh));
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock: s1 at loc-wh \(bin A-01-01\) is ready/);
  });
  it("held, rejected or already-reserved stock cannot be picked: the guard refuses", () => {
    const mv = [put("s1", 50, { state: "held" }), put("s1", 50, { state: "reserved" }), put("s2", 8)];
    const s = must(pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], wh));
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock: s1 at loc-wh is ready/);
  });
  it("concurrent last unit: two transfers picked from one snapshot against 1 piece; the second pick is refused", () => {
    let mv = [put("s1", 1)];
    const a: Transfer = { ...base, lines: [{ skuId: "s1", qty: 1 }] };
    const b: Transfer = { ...a, id: "t-other", number: "TR-000010" };
    const first = must(pickTransfer(a, rowsOf(a, mv), wh));
    const second = must(pickTransfer(b, rowsOf(b, mv), wh));
    expect(validateMovementBatch(mv, first.movements)).toEqual([]);
    mv = [...mv, ...first.movements.map(stamp)];
    expect(validateMovementBatch(mv, second.movements)[0]).toMatch(/Not enough stock/);
    expect(rowsOf(b, mv)).toEqual([]);
  });
  it("a negative source row: the proposed rows never exceed the net ready total, so the line is short and needs a reason", () => {
    const mv = [put("s1", -2), put("s1", 5, { bin: "A-01-01" })];
    const t: Transfer = { ...base, lines: [{ skuId: "s1", qty: 5 }] };
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(3);
    expect(pickTransfer(t, rowsOf(t, mv), wh).ok).toBe(false);
    expect(must(pickTransfer(t, rowsOf(t, mv), wh, WHY)).patch.lines?.[0].pickedQty).toBe(3);
  });
  it("a lot is carried from the pick through to the transferOut", () => {
    // Regression of the old edge 'a lot is carried onto its transferOut': pick rows carry no lot, so lotted ready stock cannot be reserved.
    const mv = [put("s1", 4, { bin: "A-01-01", lot: "lot-7" })];
    const t: Transfer = { ...base, lines: [{ skuId: "s1", qty: 4 }] };
    const pick = must(pickTransfer(t, rowsOf(t, mv), wh));
    expect(validateMovementBatch(mv, pick.movements)).toEqual([]);
    const after = apply(t, mv, pick);
    const s = dispatchTransfer(after.t, wh, after.mv);
    expect(must(s).movements.find((m) => m.kind === "transfer-out")).toMatchObject({ binId: "A-01-01", lotId: "lot-7", state: "reserved", qty: -4 });
    expect(balances(apply(after.t, after.mv, s).mv, { locationId: WH })).toEqual([]);
  });
});

describe("dispatch edges", () => {
  it("a multi-line transfer where one line's reservation falls short: the whole dispatch is refused, nothing written", () => {
    const { t, mv } = pickOn(base, [put("s1", 20), put("s2", 8)]);
    const off = { ...t, lines: t.lines.map((l) => (l.skuId === "s2" ? { ...l, pickedQty: 6 } : l)) };
    expect(dispatchTransfer(off, wh, mv)).toEqual({ ok: false, error: "The picked pieces of s2 are not all held for this transfer." });
  });

  it("a reservation larger than pickedQty is refused too", () => {
    const { t, mv } = pickOn(base, [put("s1", 20), put("s2", 8)]);
    const extra = stateChange({ skuId: "s1", locationId: WH, ownerId: "co-in", at: AT, by: "x", refType: "transfer", refId: "t-edge", from: "ready", to: "reserved", qty: 1 }).map(stamp);
    expect(dispatchTransfer(t, wh, [...mv, ...extra]).ok).toBe(false);
  });

  it("a picked transfer with nothing reserved (picked before reservations existed) is refused", () => {
    expect(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 10, pickedQty: 10 }]), wh, [put("s1", 20)])).toEqual({ ok: false, error: "The picked pieces of s1 are not all held for this transfer." });
  });

  it("drains each reserved bin exactly, leaving nothing at the source", () => {
    const mv0 = [put("s1", 3), put("s1", 2, { bin: "B-01-01" }), put("s1", 5, { bin: "A-01-01" })];
    const one: Transfer = { ...base, lines: [{ skuId: "s1", qty: 10 }] };
    const { t, mv } = pickOn(one, mv0);
    const s = dispatchTransfer(t, wh, mv);
    expect(outs(s)).toEqual([["s1", "A-01-01", "reserved", -5], ["s1", "B-01-01", "reserved", -2], ["s1", undefined, "reserved", -3]]);
    const after = apply(t, mv, s).mv;
    expect(balances(after, { locationId: WH })).toEqual([]);
    expect(q(after, ST, "on-the-way")).toBe(10);
    expect(q(after, ST, "ready")).toBe(0);
  });

  it("bins are reserved, and so dispatched, in path order, not ledger order", () => {
    const mv0 = [put("s1", 4, { bin: "C-01-01" }), put("s1", 4, { bin: "A-02-01" }), put("s1", 4, { bin: "A-01-09" })];
    const { t, mv } = pickOn({ ...base, lines: [{ skuId: "s1", qty: 6 }] }, mv0);
    expect(outs(dispatchTransfer(t, wh, mv))).toEqual([["s1", "A-01-09", "reserved", -4], ["s1", "A-02-01", "reserved", -2]]);
    expect(onHand(mv, { skuId: "s1", binId: "C-01-01", state: "ready" })).toBe(4);
  });

  it("dispatch draws only this transfer's reservation: a receiving-area pick leaves the binned ready stock alone (was: unbinned first)", () => {
    const mv0 = [put("s1", 10), put("s1", 5, { bin: "A-01-01" })];
    const t0: Transfer = { ...base, lines: [{ skuId: "s1", qty: 10 }] };
    const { t, mv } = apply(t0, mv0, pickTransfer(t0, [{ skuId: "s1", qty: 10 }], wh));
    const s = dispatchTransfer(t, wh, mv);
    expect(outs(s)).toEqual([["s1", undefined, "reserved", -10]]);
    const after = apply(t, mv, s).mv;
    expect(balances(after, { locationId: WH }).map((r) => [r.binId, r.state, r.qty])).toEqual([["A-01-01", "ready", 5]]);
  });

  it("a decimal reservation across sources is dispatched without float residue", () => {
    const mv0 = [put("s1", 0.1), put("s1", 0.2, { bin: "A-01-01" })];
    const { t, mv } = pickOn({ ...base, lines: [{ skuId: "s1", qty: 0.3 }] }, mv0);
    const s = dispatchTransfer(t, wh, mv);
    expect(outs(s)).toEqual([["s1", "A-01-01", "reserved", -0.2], ["s1", undefined, "reserved", -0.1]]);
    expect(must(s).movements.find((m) => m.kind === "transfer-in")?.qty).toBe(0.3);
    const after = apply(t, mv, s).mv;
    expect(q(after, WH, "ready")).toBe(0);
    expect(q(after, WH, "reserved")).toBe(0);
    expect(q(after, ST, "on-the-way")).toBe(0.3);
  });

  it("one transferIn per line at the destination, unbinned and on-the-way, carrying the picked qty", () => {
    const { t, mv } = pickOn(base, [put("s1", 3), put("s1", 9, { bin: "A-01-01" }), put("s2", 8)], { s1: 7 });
    const s = must(dispatchTransfer(t, wh, mv));
    const ins = s.movements.filter((m) => m.kind === "transfer-in");
    expect(ins.map((m) => [m.skuId, m.locationId, m.binId, m.state, m.qty])).toEqual([["s1", ST, undefined, "on-the-way", 7], ["s2", ST, undefined, "on-the-way", 5]]);
    expect(s.movements.every((m) => m.refType === "transfer" && m.refId === "t-edge")).toBe(true);
    expect(net(s.movements)).toEqual({ s1: 0, s2: 0 });
  });

  it("ignores ready, held, other places and other references' reservations: only this transfer's reservation counts", () => {
    const order = stamp({ at: AT, skuId: "s1", locationId: WH, state: "reserved", ownerId: "co-in", qty: 50, kind: "state-change", refType: "order", refId: "t-edge", by: "x" });
    const other = stamp({ at: AT, skuId: "s1", locationId: WH, state: "reserved", ownerId: "co-in", qty: 50, kind: "state-change", refType: "transfer", refId: "t-other", by: "x" });
    const mv = [put("s1", 50, { state: "held" }), order, other, put("s1", 50, { loc: "loc-other" }), put("s1", 50, { loc: "loc-other", state: "reserved" }), put("s1", 2)];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(2);
    expect(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 3, pickedQty: 3 }]), wh, mv).ok).toBe(false);
  });

  it("an owner mismatch: another company's stock is never picked, and its reservation under this id is not taken", () => {
    const mv = [put("s1", 50, { owner: "co-sg" })];
    const one: Transfer = { ...base, lines: [{ skuId: "s1", qty: 3 }] };
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(0);
    expect(rowsOf(one, mv)).toEqual([]);
    const forced = must(pickTransfer(one, [{ skuId: "s1", qty: 3 }], wh));
    expect(forced.movements.every((m) => m.ownerId === "co-in")).toBe(true);
    expect(validateMovementBatch(mv, forced.movements)[0]).toMatch(/Not enough stock: s1 at loc-wh is ready, owner co-in/);
    const sg = stateChange({ skuId: "s1", locationId: WH, ownerId: "co-sg", at: AT, by: "x", refType: "transfer", refId: "t-edge", from: "ready", to: "reserved", qty: 3 }).map(stamp);
    expect(dispatchTransfer({ ...one, status: "picked", lines: [{ skuId: "s1", qty: 3, pickedQty: 3 }] }, wh, [...mv, ...sg]).ok).toBe(false);
  });

  it("mixed owners: only the transfer owner's pieces are proposed; forcing more is refused by the guard", () => {
    const mv = [put("s1", 5), put("s1", 10, { owner: "co-sg" })];
    const one: Transfer = { ...base, lines: [{ skuId: "s1", qty: 8 }] };
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(5);
    expect(transferPickRows(one.lines, mv, WH, "co-in").unfilled).toEqual([{ skuId: "s1", qty: 3 }]);
    expect(validateMovementBatch(mv, must(pickTransfer(one, [{ skuId: "s1", qty: 8 }], wh)).movements)).toHaveLength(1);
  });

  it("availableToSend counts every bin and never goes below zero", () => {
    const mv = [put("s1", 1), put("s1", 2, { bin: "A-01-01" }), put("s1", 3, { bin: "A-01-02" }), put("s1", 4, { bin: "B-01-01", lot: "lot-1" })];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(10);
    expect(availableToSend([put("s1", -4)], "s1", WH, "co-in")).toBe(0);
    expect(availableToSend([], "s1", WH, "co-in")).toBe(0);
  });

  it("a lotted reservation keeps its lot on the transferOut", () => {
    const mv0 = [put("s1", 4, { bin: "A-01-01", lot: "lot-7" })];
    const res = stateChange({ skuId: "s1", locationId: WH, binId: "A-01-01", lotId: "lot-7", ownerId: "co-in", at: AT, by: "x", refType: "transfer", refId: "t-edge", from: "ready", to: "reserved", qty: 4 }).map(stamp);
    const mv = [...mv0, ...res];
    const out = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 4, pickedQty: 4 }]), wh, mv)).movements.find((m) => m.kind === "transfer-out");
    expect(out).toMatchObject({ binId: "A-01-01", lotId: "lot-7", state: "reserved", qty: -4 });
    expect(validateMovementBatch(mv, [out!])).toEqual([]);
  });

  it("a double dispatch is refused; so is dispatching a requested, received or cancelled transfer", () => {
    const { t, mv } = dispatched();
    expect(dispatchTransfer(t, wh, mv)).toEqual({ ok: false, error: "Only a picked transfer can be dispatched." });
    for (const status of ["requested", "received", "received-short", "closed", "cancelled"] as const) expect(dispatchTransfer({ ...t, status }, wh, mv).ok, status).toBe(false);
  });

  it("two transfers reserve the same SKU in the same bin: each dispatch takes only its own pieces, in either order", () => {
    let mv = [put("s1", 10, { bin: "A-01-01" })];
    const a0: Transfer = { ...base, lines: [{ skuId: "s1", qty: 4 }] };
    const b0: Transfer = { ...a0, id: "t-other", number: "TR-000010", lines: [{ skuId: "s1", qty: 6 }] };
    const pa = pickOn(a0, mv);
    const a = pa.t;
    const pb = pickOn(b0, pa.mv);
    const b = pb.t;
    mv = pb.mv;
    expect(q(mv, WH, "reserved")).toBe(10);
    // both computed from the same snapshot
    const sb = dispatchTransfer(b, wh, mv);
    const sa = dispatchTransfer(a, wh, mv);
    expect(outs(sa)).toEqual([["s1", "A-01-01", "reserved", -4]]);
    expect(outs(sb)).toEqual([["s1", "A-01-01", "reserved", -6]]);
    ({ mv } = apply(b, mv, sb));
    ({ mv } = apply(a, mv, sa));
    expect(balances(mv, { locationId: WH })).toEqual([]);
    expect(q(mv, ST, "on-the-way")).toBe(10);
    noNegatives(mv);
  });

  it("a store sale between pick and dispatch touches ready stock only: it cannot eat the reservation", () => {
    const picked = pickOn({ ...base, lines: [{ skuId: "s1", qty: 10 }] }, [put("s1", 12)]);
    const t = picked.t;
    let mv = picked.mv;
    const sale = (n: number) => [saleOut({ skuId: "s1", locationId: WH, ownerId: "co-in", at: AT, by: "till", refType: "pos-sale", refId: "pos-1", qty: n })];
    expect(validateMovementBatch(mv, sale(3))[0]).toMatch(/Not enough stock: s1 at loc-wh is ready/);
    expect(validateMovementBatch(mv, sale(2))).toEqual([]);
    mv = [...mv, ...sale(2).map(stamp)];
    ({ mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    expect(balances(mv, { locationId: WH })).toEqual([]);
    noNegatives(mv);
  });

  it("reserved pieces bin-moved between pick and dispatch: the dispatch still points at the old bin and the guard refuses it", () => {
    const picked = pickOn({ ...base, lines: [{ skuId: "s1", qty: 10 }] }, [put("s1", 10, { bin: "A-01-01" })]);
    const t = picked.t;
    let mv = picked.mv;
    const move = planBinMove({ locationId: WH, fromBin: "A-01-01", toBin: "A-01-02", lines: [{ skuId: "s1", state: "reserved", ownerId: "co-in", qty: 10 }] }, { name: "w", role: "warehouse" }, AT, "bm-1");
    if (!move.ok) return; // S4.1.3 refuses moving reserved pieces; then nothing can drift.
    mv = [...mv, ...move.movements.map(stamp)];
    const s = must(dispatchTransfer(t, wh, mv));
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock: s1 at loc-wh \(bin A-01-01\) is reserved/);
  });

  it("auditor, designer and store cannot dispatch", () => {
    const { t, mv } = pickOn({ ...base, lines: [{ skuId: "s1", qty: 1 }] }, [put("s1", 5)]);
    for (const r of ["auditor", "designer", "store", "sourcing"]) expect(dispatchTransfer(t, ctxOf(r, ST), mv).ok, r).toBe(false);
  });
});

describe("carton edges", () => {
  const picked = () => pickOn(base, [put("s1", 20), put("s2", 8)]);
  const box = (code: string, lines: Carton["lines"]): Carton => ({ code, lines });
  const full = [box("TR-000009-C1", [{ skuId: "s1", qty: 10 }]), box("TR-000009-C2", [{ skuId: "s2", qty: 5 }])];
  const go = (cartons: Carton[]) => {
    const { t, mv } = picked();
    return dispatchTransfer({ ...t, cartons }, wh, mv);
  };

  it("no cartons, or an empty carton list, needs no carton check", () => {
    expect(go([]).ok).toBe(true);
    const { t, mv } = picked();
    expect(dispatchTransfer(t, wh, mv).ok).toBe(true);
  });
  it("one SKU split across cartons, and cartons mixing SKUs, are fine; decimals add up exactly", () => {
    expect(go([box("TR-000009-C1", [{ skuId: "s1", qty: 6 }]), box("TR-000009-C2", [{ skuId: "s1", qty: 4 }, { skuId: "s2", qty: 5 }])]).ok).toBe(true);
    const { t, mv } = pickOn({ ...base, lines: [{ skuId: "s1", qty: 0.3 }] }, [put("s1", 1)]);
    expect(dispatchTransfer({ ...t, cartons: [box("TR-000009-C1", [{ skuId: "s1", qty: 0.1 }]), box("TR-000009-C2", [{ skuId: "s1", qty: 0.2 }])] }, wh, mv).ok).toBe(true);
  });
  it("carton totals over or under the picked qty are refused", () => {
    expect(go([box("TR-000009-C1", [{ skuId: "s1", qty: 11 }, { skuId: "s2", qty: 5 }])])).toEqual({ ok: false, error: "Put every picked piece of s1 into a carton before dispatch." });
    expect(go([box("TR-000009-C1", [{ skuId: "s1", qty: 9 }, { skuId: "s2", qty: 5 }])])).toEqual({ ok: false, error: "Put every picked piece of s1 into a carton before dispatch." });
    expect(go(full.slice(0, 1))).toEqual({ ok: false, error: "Put every picked piece of s2 into a carton before dispatch." });
  });
  it("a carton holding a line that was picked 0 is refused", () => {
    const { t, mv } = pickOn(base, [put("s1", 20), put("s2", 8)], { s2: 0 });
    expect(dispatchTransfer({ ...t, cartons: [box("TR-000009-C1", [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 1 }])] }, wh, mv).ok).toBe(false);
    expect(dispatchTransfer({ ...t, cartons: [box("TR-000009-C1", [{ skuId: "s1", qty: 10 }])] }, wh, mv).ok).toBe(true);
  });
  it.each(["TR-000010-C1", "TR-000009-c1", "TR-000009-C", "TR-000009C1", "TR-000009-1", "C1", "TR-00000-C1", " TR-000009-C1"])("carton code %j is refused", (code) => {
    expect(go([box(code, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }])])).toEqual({ ok: false, error: "Carton codes look like TR-000009-C1." });
  });
  it("one bad code among good ones refuses the dispatch", () => {
    expect(go([full[0], box("TR-000010-C2", [{ skuId: "s2", qty: 5 }])]).ok).toBe(false);
  });
  it("a many-digit carton number is accepted", () => {
    expect(go([box("TR-000009-C12", [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }])]).ok).toBe(true);
  });
  it.each(["TR-000009-X-C1", "TR-000009-TR-000010-C1"])("carton code %j (extra text before -C<n>) is refused", (code) => {
    expect(go([box(code, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }])]).ok).toBe(false);
  });
  it("a carton holding a SKU that is not on the transfer is refused", () => {
    expect(go([...full, box("TR-000009-C3", [{ skuId: "s9", qty: 2 }])]).ok).toBe(false);
  });
  it("an empty carton next to full ones is refused", () => {
    expect(go([...full, box("TR-000009-C3", [])])).toEqual({ ok: false, error: "A carton is empty." });
  });
  it("a duplicate carton code is refused, even when the totals add up", () => {
    expect(go([box("TR-000009-C1", [{ skuId: "s1", qty: 10 }]), box("TR-000009-C1", [{ skuId: "s2", qty: 5 }])])).toEqual({ ok: false, error: "Two cartons have the same code." });
  });
});

describe("cancel edges", () => {
  it.each(["dispatched", "received", "received-short", "closed", "cancelled"] as const)("cancel from %s is refused and writes nothing", (status) => {
    expect(cancelTransfer({ ...base, status }, wh, [put("s1", 5)]).ok).toBe(false);
  });
  it("the auditor cannot cancel; a store (who can request) can cancel a requested one with no movements", () => {
    expect(cancelTransfer(base, ctxOf("auditor"), []).ok).toBe(false);
    const s = must(cancelTransfer(base, store, []));
    expect(s.movements).toEqual([]);
    expect(s.patch.status).toBe("cancelled");
  });
  it("before a pick, nothing is released even when the ledger is passed", () => {
    const stray = stateChange({ skuId: "s1", locationId: WH, ownerId: "co-in", at: AT, by: "x", refType: "transfer", refId: "t-edge", from: "ready", to: "reserved", qty: 2 }).map(stamp);
    expect(must(cancelTransfer(base, wh, [put("s1", 5), ...stray])).movements).toEqual([]);
  });
  it("after a pick: reserved -> ready in the same bins, under this transfer; pairs net to zero and the ledger is as before", () => {
    const mv0 = [put("s1", 6, { bin: "A-01-01" }), put("s1", 9), put("s2", 8, { bin: "B-01-01" })];
    const { t, mv } = pickOn(base, mv0);
    const s = must(cancelTransfer(t, wh, mv));
    expect(s.movements.every((m) => m.kind === "state-change" && m.refType === "transfer" && m.refId === "t-edge")).toBe(true);
    expect(net(s.movements)).toEqual({ s1: 0, s2: 0 });
    const after = apply(t, mv, s);
    expect(after.t.status).toBe("cancelled");
    const shape = (x: readonly Movement[]) => balances(x, { locationId: WH }).map((r) => [r.skuId, r.binId, r.state, r.qty]);
    expect(shape(after.mv)).toEqual(shape(mv0));
    noNegatives(after.mv);
  });
  it("after a pick, cancelling one transfer leaves another transfer's reservation in the same bin alone", () => {
    let mv = [put("s1", 10, { bin: "A-01-01" })];
    const pa = pickOn({ ...base, lines: [{ skuId: "s1", qty: 4 }] }, mv);
    const a = pa.t;
    const pb = pickOn({ ...base, id: "t-other", number: "TR-000010", lines: [{ skuId: "s1", qty: 6 }] }, pa.mv);
    const b = pb.t;
    mv = pb.mv;
    ({ mv } = apply(a, mv, cancelTransfer(a, wh, mv)));
    expect(q(mv, WH, "reserved")).toBe(6);
    expect(q(mv, WH, "ready")).toBe(4);
    expect(outs(dispatchTransfer(b, wh, mv))).toEqual([["s1", "A-01-01", "reserved", -6]]);
  });
  it("a store can cancel a picked transfer, which releases the reservation", () => {
    const { t, mv } = pickOn(base, [put("s1", 20), put("s2", 8)]);
    expect(must(cancelTransfer(t, store, mv)).movements).toHaveLength(4);
  });
  it("a picked transfer cancelled with a ledger that holds no reservation for it is refused, never stranding pieces", () => {
    const { t } = pickOn(base, [put("s1", 20), put("s2", 8)]);
    expect(cancelTransfer(t, wh, [])).toEqual({ ok: false, error: "Reload and try again." });
    expect(cancelTransfer(t, wh, [put("s1", 20), put("s2", 8)])).toEqual({ ok: false, error: "Reload and try again." });
  });
  it("after cancel, pick, dispatch and a second cancel are refused", () => {
    const { t: p, mv } = pickOn(base, [put("s1", 20), put("s2", 8)]);
    const { t } = apply(p, mv, cancelTransfer(p, wh, mv));
    expect(cancelTransfer(t, wh, mv).ok).toBe(false);
    expect(dispatchTransfer(t, wh, mv).ok).toBe(false);
    expect(pickTransfer(t, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], wh).ok).toBe(false);
  });
});

describe("ledger stays valid through every step", () => {
  it("pick -> dispatch -> receive: every batch passes the guard, pairs net to zero, no balance goes negative, pieces are conserved", () => {
    const mv0 = [put("s1", 6, { bin: "A-01-01" }), put("s1", 14), put("s2", 3, { bin: "B-01-01" }), put("s2", 5)];
    const total = (x: readonly Movement[], sku: string) => onHand(x, { skuId: sku });
    let t = base;
    let mv = mv0;
    const steps: ((t: Transfer, mv: Movement[]) => Step)[] = [
      (x, m) => pickTransfer(x, rowsOf(x, m, { s2: 4 }), wh, WHY),
      (x, m) => dispatchTransfer(x, wh, m),
      (x) => receiveTransfer(x, { s2: 3 }, store, KINDS),
      (x) => resolveTransfer(x, [{ skuId: "s2", found: 1, claimed: 0, writtenOff: 0 }], "", store, KINDS),
    ];
    for (const step of steps) {
      const s = must(step(t, mv));
      expect(net(s.movements)).toEqual(Object.fromEntries(Object.keys(net(s.movements)).map((k) => [k, 0])));
      ({ t, mv } = apply(t, mv, s));
      noNegatives(mv);
      expect(total(mv, "s1")).toBe(20);
      expect(total(mv, "s2")).toBe(8);
    }
    expect(t.status).toBe("closed");
    expect(q(mv, WH, "reserved")).toBe(0);
    expect(q(mv, WH, "reserved", "s2")).toBe(0);
    expect(q(mv, ST, "ready", "s2")).toBe(4);
  });
});

describe("receive edges", () => {
  it("receiving exactly the picked qty is 'received', not short, and on-the-way ends at zero", () => {
    let { t, mv } = dispatched({ s1: 6 });
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 6, s2: 5 }, store, KINDS)));
    expect(t.status).toBe("received");
    expect(totalMissing(t)).toBe(0);
    expect(q(mv, WH, "ready")).toBe(14);
    expect(q(mv, ST, "on-the-way")).toBe(0);
    expect(q(mv, ST, "ready")).toBe(6);
    expect(q(mv, ST, "ready", "s2")).toBe(5);
    // a fully received transfer has nothing to resolve and stays received
    expect(resolveTransfer(t, [], "", store, KINDS).ok).toBe(false);
  });

  it("receiving 0 everywhere is received-short by everything, writes no movement, and leaves all on the way", () => {
    const { t, mv } = dispatched();
    const s = must(receiveTransfer(t, { s1: 0, s2: 0 }, store, KINDS));
    expect(s.patch.status).toBe("received-short");
    expect(s.movements).toEqual([]);
    expect(validateMovementBatch(mv, s.movements)).toEqual([]);
    expect(totalMissing({ lines: s.patch.lines! })).toBe(15);
    expect(q(mv, ST, "on-the-way")).toBe(10);
    expect(q(mv, ST, "ready")).toBe(0);
    expect(s.patch.receivedAt).toBe(AT);
  });

  it("an excess receipt is refused with exactly 'Count again', even by a thousandth", () => {
    const { t } = dispatched();
    expect(receiveTransfer(t, { s1: 10.001 }, store, KINDS)).toEqual({ ok: false, error: "Count again" });
    expect(receiveTransfer(t, { s2: 6 }, founder, KINDS)).toEqual({ ok: false, error: "Count again" });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("receiving %s is refused", (n) => {
    const { t } = dispatched();
    expect(receiveTransfer(t, { s1: n }, store, KINDS).ok).toBe(false);
  });

  it("a decimal receipt leaves a decimal difference", () => {
    const { t } = dispatched();
    const s = must(receiveTransfer(t, { s1: 9.5 }, store, KINDS));
    expect(s.patch.status).toBe("received-short");
    expect(totalMissing({ lines: s.patch.lines! })).toBe(0.5);
  });

  it("a double receive is refused", () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, {}, store, KINDS)));
    expect(receiveTransfer(t, {}, store, KINDS).ok).toBe(false);
  });

  it("a store at another store, or a store with no place, cannot receive; warehouse and founder can anywhere", () => {
    const { t } = dispatched();
    expect(receiveTransfer(t, {}, ctxOf("store", "loc-store-b"), KINDS)).toEqual({ ok: false, error: "A store receives only at its own place." });
    expect(receiveTransfer(t, {}, ctxOf("store"), KINDS).ok).toBe(false);
    expect(receiveTransfer(t, {}, wh, KINDS).ok).toBe(true);
    expect(receiveTransfer(t, {}, founder, KINDS).ok).toBe(true);
  });

  it("the auditor and designer cannot receive", () => {
    const { t } = dispatched();
    expect(receiveTransfer(t, {}, ctxOf("auditor"), KINDS).ok).toBe(false);
    expect(receiveTransfer(t, {}, ctxOf("designer"), KINDS).ok).toBe(false);
  });
});

describe("resolve edges", () => {
  /** s1 sent 10 got 7 (3 missing), s2 sent 5 got 3 (2 missing). */
  const short = () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 7, s2: 3 }, store, KINDS)));
    return { t, mv };
  };
  const line = (skuId: string, found = 0, claimed = 0, writtenOff = 0) => ({ skuId, found, claimed, writtenOff });

  it("over-accounted is refused and says how many", () => {
    const { t } = short();
    expect(resolveTransfer(t, [line("s1", 4), line("s2", 2)], "", store, KINDS)).toEqual({ ok: false, error: "6 of 5 pieces are accounted for. Account for every missing piece." });
  });

  it("under-accounted is refused", () => {
    const { t } = short();
    expect(resolveTransfer(t, [line("s1", 3)], "", store, KINDS)).toEqual({ ok: false, error: "3 of 5 pieces are accounted for. Account for every missing piece." });
    expect(resolveTransfer(t, [], "", store, KINDS).ok).toBe(false);
  });

  it("the right total split across the wrong lines is refused (line by line)", () => {
    const { t } = short();
    expect(accountedFor(t, [line("s1", 2), line("s2", 3)])).toEqual({ done: 5, of: 5 });
    expect(resolveTransfer(t, [line("s1", 2), line("s2", 3)], "", store, KINDS).ok).toBe(false);
  });

  it("negative quantities are refused even when the sum balances", () => {
    const { t } = short();
    expect(resolveTransfer(t, [line("s1", 4, -1), line("s2", 2)], "", store, KINDS)).toEqual({ ok: false, error: "Enter quantities of zero or more." });
  });

  it("a mix of all three across lines: found -> ready, claimed and written off leave on-the-way as adjustments", () => {
    const { t, mv } = short();
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 2, 1), line("s2", 0, 0, 2)], "  Torn in transit  ", store, KINDS));
    expect(done.t.status).toBe("closed");
    expect(done.t.resolution).toEqual({ lines: [line("s1", 2, 1), line("s2", 0, 0, 2)], reason: "Torn in transit" });
    expect(q(done.mv, ST, "on-the-way")).toBe(0);
    expect(q(done.mv, ST, "on-the-way", "s2")).toBe(0);
    expect(q(done.mv, ST, "ready")).toBe(9);
    expect(q(done.mv, ST, "ready", "s2")).toBe(3);
    expect(q(done.mv, WH, "ready")).toBe(10);
    expect(q(done.mv, WH, "ready", "s2")).toBe(3);
    const adj = done.mv.filter((m) => m.kind === "adjustment");
    expect(adj.map((m) => [m.skuId, m.state, m.qty, m.reason, m.refId, m.locationId])).toEqual([
      ["s1", "on-the-way", -1, COURIER_CLAIM, "t-edge", ST],
      ["s2", "on-the-way", -2, "Torn in transit", "t-edge", ST],
    ]);
    expect(balances(done.mv).filter((r) => r.negative)).toEqual([]);
    expect(done.t.history.at(-1)?.text).toMatch(/2 found, 1 claimed from the courier, 2 written off/);
  });

  it("a write-off with a whitespace-only reason is refused; tabs and newlines count as whitespace", () => {
    const { t } = short();
    for (const r of ["", " ", "\t", "\n  \n"]) expect(resolveTransfer(t, [line("s1", 0, 0, 3), line("s2", 2)], r, store, KINDS)).toEqual({ ok: false, error: "Say why the pieces are written off." });
  });

  it("a line with nothing missing needs no resolution line", () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 8 }, store, KINDS)));
    expect(t.lines.map((l) => l.receivedQty)).toEqual([8, 5]);
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 0, 2)], "", store, KINDS));
    expect(done.t.status).toBe("closed");
    expect(q(done.mv, ST, "on-the-way")).toBe(0);
  });

  it("a resolution line for a SKU not on the transfer writes nothing for it", () => {
    const { t } = short();
    const s = must(resolveTransfer(t, [line("s1", 3), line("s2", 2), line("s9", 5)], "", store, KINDS));
    expect(s.movements.some((m) => m.skuId === "s9")).toBe(false);
    expect(s.patch.resolution?.lines.map((l) => l.skuId)).toEqual(["s1", "s2"]);
  });

  it("decimal differences resolve exactly", () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 9.7 }, store, KINDS)));
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 0.1, 0.2)], "", store, KINDS));
    expect(done.t.status).toBe("closed");
    expect(q(done.mv, ST, "on-the-way")).toBe(0);
    expect(q(done.mv, ST, "ready")).toBe(9.8);
  });

  it("a double resolve is refused", () => {
    const { t, mv } = short();
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 3), line("s2", 2)], "", store, KINDS));
    expect(resolveTransfer(done.t, [line("s1", 3), line("s2", 2)], "", store, KINDS)).toEqual({ ok: false, error: "Only a transfer received short has a difference to resolve." });
  });

  it("a store at another store, a store with no place, the auditor and the designer cannot resolve", () => {
    const { t } = short();
    const res = [line("s1", 3), line("s2", 2)];
    expect(resolveTransfer(t, res, "", ctxOf("store", "loc-store-b"), KINDS)).toEqual({ ok: false, error: "A store resolves only at its own place." });
    expect(resolveTransfer(t, res, "", ctxOf("store"), KINDS).ok).toBe(false);
    expect(resolveTransfer(t, res, "", ctxOf("auditor"), KINDS).ok).toBe(false);
    expect(resolveTransfer(t, res, "", ctxOf("designer"), KINDS).ok).toBe(false);
    expect(resolveTransfer(t, res, "", wh, KINDS).ok).toBe(true);
  });
});

describe("bin move edges", () => {
  const w = { name: "w", role: "warehouse" as const };
  const ln = (o: Partial<{ skuId: string; state: Movement["state"]; ownerId: string; qty: number }> = {}) => ({ skuId: "s1", state: "ready" as const, ownerId: "co-in", qty: 4, ...o });
  const input = { locationId: WH, fromBin: "A-01-01", toBin: "A-01-02", lines: [ln()] };

  it("a move that empties a bin passes the guard and the bin's row disappears", () => {
    const mv = [put("s1", 4, { bin: "A-01-01" })];
    const r = planBinMove(input, w, AT, "bm-e1");
    if (!r.ok) throw new Error(r.error);
    expect(validateMovementBatch(mv, r.movements)).toEqual([]);
    const after = [...mv, ...r.movements.map(stamp)];
    expect(balances(after, { locationId: WH }).map((b) => [b.binId, b.qty])).toEqual([["A-01-02", 4]]);
    expect(onHand(after, { skuId: "s1", locationId: WH })).toBe(4);
  });

  it("several lines share one refId; state and owner are kept per line", () => {
    const r = planBinMove({ ...input, lines: [ln(), ln({ skuId: "s2", state: "held", ownerId: "co-sg", qty: 2 })] }, w, AT, "bm-e2");
    expect(r.ok && r.movements.map((m) => [m.skuId, m.binId, m.state, m.ownerId, m.qty, m.refId, m.refType, m.kind])).toEqual([
      ["s1", "A-01-01", "ready", "co-in", -4, "bm-e2", "bin-move", "bin-move"],
      ["s1", "A-01-02", "ready", "co-in", 4, "bm-e2", "bin-move", "bin-move"],
      ["s2", "A-01-01", "held", "co-sg", -2, "bm-e2", "bin-move", "bin-move"],
      ["s2", "A-01-02", "held", "co-sg", 2, "bm-e2", "bin-move", "bin-move"],
    ]);
  });

  it("a fractional line (1.5) is refused in one sentence", () => {
    expect(planBinMove({ ...input, lines: [ln(), ln({ skuId: "s2", qty: 1.5 })] }, w, AT, "bm-e3")).toEqual({ ok: false, error: "Every line needs a whole number of pieces." });
  });

  it("a store moving held stock is refused, even mixed with a ready line; reserved is refused for everyone (S4.1.3)", () => {
    const me = { name: "s", role: "store" as const, locationId: WH };
    expect(STORE_CANNOT_MOVE).toEqual(["held", "rejected"]);
    expect(planBinMove({ ...input, lines: [ln(), ln({ skuId: "s2", state: "held" })] }, me, AT, "x")).toEqual({ ok: false, error: "A store cannot move held or rejected stock." });
    expect(planBinMove({ ...input, lines: [ln({ state: "reserved" })] }, me, AT, "x")).toEqual({ ok: false, error: "Reserved stock is tied to its order or transfer, so it cannot move between bins." });
    expect(planBinMove({ ...input, lines: [ln({ state: "rework" })] }, me, AT, "x").ok).toBe(true);
  });

  it("a store with no place, the auditor and the designer cannot move", () => {
    expect(planBinMove(input, { name: "s", role: "store" }, AT, "x").ok).toBe(false);
    expect(planBinMove(input, { name: "a", role: "auditor" }, AT, "x")).toEqual({ ok: false, error: "You cannot move stock between bins." });
    expect(planBinMove(input, { name: "d", role: "designer" }, AT, "x").ok).toBe(false);
    expect(planBinMove(input, { name: "f", role: "founder" }, AT, "x").ok).toBe(true);
  });

  it("an empty bin is refused before anything else about bins", () => {
    expect(planBinMove({ ...input, fromBin: "" }, w, AT, "x")).toEqual({ ok: false, error: "Choose both bins." });
    expect(planBinMove({ ...input, toBin: "", fromBin: "" }, w, AT, "x")).toEqual({ ok: false, error: "Choose both bins." });
  });

  it.each([-1, Number.NaN, 0])("a line qty of %s is refused", (qty) => {
    expect(planBinMove({ ...input, lines: [ln({ qty })] }, w, AT, "x").ok).toBe(false);
  });

  it("moving more than the bin holds is refused by the guard even when the place has more elsewhere", () => {
    const mv = [put("s1", 3, { bin: "A-01-01" }), put("s1", 100)];
    const r = planBinMove(input, w, AT, "x");
    if (!r.ok) throw new Error(r.error);
    expect(validateMovementBatch(mv, r.movements)[0]).toMatch(/bin A-01-01/);
  });
});

describe("the item's name in the pick and dispatch sentences (E38.10)", () => {
  const picked: Transfer = { ...base, status: "picked", lines: [{ skuId: "s1", qty: 10, pickedQty: 10 }, { skuId: "s2", qty: 5, pickedQty: 5 }] };
  const noS2: Carton[] = [{ code: "TR-000009-C1", lines: [{ skuId: "s1", qty: 10 }] }];
  type NameOf = (skuId: string) => string;
  const cases: [string, (nameOf?: NameOf) => Step, (item: string) => string][] = [
    ["picked above the asked qty", (n) => pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 6 }], wh, {}, n), (i) => `Pick between 0 and 5 pieces of ${i}.`],
    ["picked short with no reason", (n) => pickTransfer(base, [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 4 }], wh, {}, n), (i) => `Say why fewer than 5 pieces of ${i} were picked.`],
    ["not in a carton", (n) => dispatchTransfer({ ...picked, cartons: noS2 }, wh, [], n), (i) => `Put every picked piece of ${i} into a carton before dispatch.`],
    ["not held", (n) => dispatchTransfer(picked, wh, [put("s1", 10, { state: "reserved" })].map((m) => ({ ...m, refType: "transfer", refId: base.id }) as Movement), n), (i) => `The picked pieces of ${i} are not all held for this transfer.`],
  ];

  it.each(cases)("%s: the code without a name function, the name of that item with one", (_, go, sentence) => {
    expect(go()).toEqual({ ok: false, error: sentence("s2") });
    expect(go((id) => ({ s1: "Pace Tee · Ember · M", s2: "Flex Jogger · Sage · L" })[id]!)).toEqual({ ok: false, error: sentence("Flex Jogger · Sage · L") });
  });
});
