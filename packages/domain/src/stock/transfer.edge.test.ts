import { describe, expect, it } from "vitest";
import { balances, onHand, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { planBinMove, STORE_CANNOT_MOVE } from "./bin-move";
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
  type Step,
  type Transfer,
  type TransferCtx,
} from "./transfer";

const AT = "2026-12-10T09:00:00.000Z";
const WH = "loc-wh";
const ST = "loc-store-a";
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

/** requested -> picked -> dispatched on a ledger with s1=20, s2=8 at the warehouse. */
const dispatched = (pick: Record<string, number> = {}) => {
  let mv = [put("s1", 20), put("s2", 8)];
  let t = base;
  ({ t, mv } = apply(t, mv, pickTransfer(t, pick, wh)));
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
  it("a pick less than requested keeps the asked qty and records the picked qty", () => {
    const s = must(pickTransfer(base, { s1: 4 }, wh));
    expect(s.patch.lines).toEqual([{ skuId: "s1", qty: 10, pickedQty: 4 }, { skuId: "s2", qty: 5, pickedQty: 5 }]);
    expect(s.movements).toEqual([]);
    expect(s.patch.history).toHaveLength(1);
    expect(s.patch.history![0].text).toMatch(/picked 9 pieces/);
  });
  it("a pick of 0 on one line is allowed; dispatch then writes nothing for that line", () => {
    const { t, mv } = dispatched({ s2: 0 });
    expect(t.lines.find((l) => l.skuId === "s2")?.pickedQty).toBe(0);
    expect(mv.filter((m) => m.skuId === "s2" && m.kind !== "opening")).toEqual([]);
    expect(q(mv, WH, "ready", "s2")).toBe(8);
    expect(q(mv, ST, "on-the-way", "s2")).toBe(0);
  });
  it("a pick of 0 on every line is refused", () => {
    expect(pickTransfer(base, { s1: 0, s2: 0 }, wh)).toEqual({ ok: false, error: "Nothing was picked. Cancel the transfer instead." });
  });
  it.each([-1, 10.001, Number.NaN, Number.POSITIVE_INFINITY])("pick %s is refused", (n) => {
    expect(pickTransfer(base, { s1: n }, wh).ok).toBe(false);
  });
  it("exactly the asked qty and a decimal pick are both accepted", () => {
    expect(must(pickTransfer(base, { s1: 10, s2: 2.5 }, wh)).patch.lines?.map((l) => l.pickedQty)).toEqual([10, 2.5]);
  });
  it("a double pick is refused", () => {
    const t = { ...base, ...must(pickTransfer(base, {}, wh)).patch } as Transfer;
    expect(pickTransfer(t, {}, wh).ok).toBe(false);
  });
  it("auditor, designer, sourcing and store cannot pick", () => {
    for (const r of ["auditor", "designer", "sourcing", "store", "qc", "finance"]) expect(pickTransfer(base, {}, ctxOf(r, ST)).ok, r).toBe(false);
    expect(pickTransfer(base, {}, founder).ok).toBe(true);
  });
});

describe("dispatch edges", () => {
  it("a multi-line transfer where one line lacks stock: the whole batch is refused", () => {
    const mv = [put("s1", 20), put("s2", 4)];
    const t = pickedOf([{ skuId: "s1", qty: 10, pickedQty: 10 }, { skuId: "s2", qty: 5, pickedQty: 5 }]);
    const s = must(dispatchTransfer(t, wh, mv));
    const problems = validateMovementBatch(mv, s.movements);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/Not enough stock: s2 at loc-wh/);
    // the screen writes nothing when the guard refuses: the ledger as it was keeps both lines whole
    expect(q(mv, WH, "ready")).toBe(20);
    expect(q(mv, WH, "ready", "s2")).toBe(4);
  });

  it("drains unbinned and then every bin exactly, leaving nothing ready at the source", () => {
    const mv = [put("s1", 3), put("s1", 2, { bin: "B-01-01" }), put("s1", 5, { bin: "A-01-01" })];
    const t = pickedOf([{ skuId: "s1", qty: 10, pickedQty: 10 }]);
    const s = must(dispatchTransfer(t, wh, mv));
    expect(s.movements.filter((m) => m.kind === "transfer-out").map((m) => [m.binId, m.qty])).toEqual([[undefined, -3], ["A-01-01", -5], ["B-01-01", -2]]);
    expect(validateMovementBatch(mv, s.movements)).toEqual([]);
    const after = [...mv, ...s.movements.map(stamp)];
    expect(balances(after, { locationId: WH })).toEqual([]);
    expect(q(after, ST, "on-the-way")).toBe(10);
    expect(q(after, ST, "ready")).toBe(0);
  });

  it("bins are taken in code order, not ledger order", () => {
    const mv = [put("s1", 4, { bin: "C-01-01" }), put("s1", 4, { bin: "A-02-01" }), put("s1", 4, { bin: "A-01-09" })];
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 6, pickedQty: 6 }]), wh, mv));
    expect(s.movements.filter((m) => m.kind === "transfer-out").map((m) => [m.binId, m.qty])).toEqual([["A-01-09", -4], ["A-02-01", -2]]);
  });

  it("unbinned alone covers the pick: no bin is touched", () => {
    const mv = [put("s1", 10), put("s1", 5, { bin: "A-01-01" })];
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 10, pickedQty: 10 }]), wh, mv));
    expect(s.movements.filter((m) => m.kind === "transfer-out").map((m) => [m.binId, m.qty])).toEqual([[undefined, -10]]);
  });

  it("a decimal qty is split across sources without float residue", () => {
    const mv = [put("s1", 0.1), put("s1", 0.2, { bin: "A-01-01" })];
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 0.3, pickedQty: 0.3 }]), wh, mv));
    const outs = s.movements.filter((m) => m.kind === "transfer-out");
    expect(outs.map((m) => [m.binId, m.qty])).toEqual([[undefined, -0.1], ["A-01-01", -0.2]]);
    expect(s.movements.find((m) => m.kind === "transfer-in")?.qty).toBe(0.3);
    expect(validateMovementBatch(mv, s.movements)).toEqual([]);
    const after = [...mv, ...s.movements.map(stamp)];
    expect(q(after, WH, "ready")).toBe(0);
    expect(q(after, ST, "on-the-way")).toBe(0.3);
  });

  it("one transferIn per line at the destination, unbinned and on-the-way, carrying the picked qty", () => {
    const mv = [put("s1", 3), put("s1", 9, { bin: "A-01-01" }), put("s2", 8)];
    const t = pickedOf([{ skuId: "s1", qty: 10, pickedQty: 7 }, { skuId: "s2", qty: 5, pickedQty: 5 }]);
    const ins = must(dispatchTransfer(t, wh, mv)).movements.filter((m) => m.kind === "transfer-in");
    expect(ins.map((m) => [m.skuId, m.locationId, m.binId, m.state, m.qty])).toEqual([["s1", ST, undefined, "on-the-way", 7], ["s2", ST, undefined, "on-the-way", 5]]);
  });

  it("ignores stock in other states and at other places", () => {
    const mv = [put("s1", 50, { state: "held" }), put("s1", 50, { state: "reserved" }), put("s1", 50, { loc: "loc-other" }), put("s1", 2)];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(2);
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 3, pickedQty: 3 }]), wh, mv));
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock: s1 at loc-wh/);
  });

  it("an owner mismatch: another company's ready stock is never sent and the dispatch is refused", () => {
    const mv = [put("s1", 50, { owner: "co-sg" })];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(0);
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 3, pickedQty: 3 }]), wh, mv));
    expect(s.movements.every((m) => m.ownerId === "co-in")).toBe(true);
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock: s1 at loc-wh is ready, owner co-in/);
  });

  it("mixed owners: takes only the transfer owner's pieces, refused when they fall short", () => {
    const mv = [put("s1", 5), put("s1", 10, { owner: "co-sg" })];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(5);
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 8, pickedQty: 8 }]), wh, mv));
    expect(validateMovementBatch(mv, s.movements)).toHaveLength(1);
  });

  it("availableToSend counts every bin and never goes below zero", () => {
    const mv = [put("s1", 1), put("s1", 2, { bin: "A-01-01" }), put("s1", 3, { bin: "A-01-02" }), put("s1", 4, { bin: "B-01-01", lot: "lot-1" })];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(10);
    expect(availableToSend([put("s1", -4)], "s1", WH, "co-in")).toBe(0);
    expect(availableToSend([], "s1", WH, "co-in")).toBe(0);
  });

  it("a lot is carried onto its transferOut", () => {
    const mv = [put("s1", 4, { bin: "A-01-01", lot: "lot-7" })];
    const out = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 4, pickedQty: 4 }]), wh, mv)).movements.find((m) => m.kind === "transfer-out");
    expect(out).toMatchObject({ binId: "A-01-01", lotId: "lot-7", qty: -4 });
    expect(validateMovementBatch(mv, [out!])).toEqual([]);
  });

  it("the guard refuses beyond the TOTAL ready stock, even when one source row is already negative", () => {
    // unbinned is -2 (bad data), bin has 5: total ready is 3, so 5 pieces cannot be sent.
    const mv = [put("s1", -2), put("s1", 5, { bin: "A-01-01" })];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(3);
    const s = must(dispatchTransfer(pickedOf([{ skuId: "s1", qty: 5, pickedQty: 5 }]), wh, mv));
    expect(validateMovementBatch(mv, s.movements)).not.toEqual([]);
  });

  it("a double dispatch is refused; so is dispatching a requested, received or cancelled transfer", () => {
    const { t, mv } = dispatched();
    expect(dispatchTransfer(t, wh, mv)).toEqual({ ok: false, error: "Only a picked transfer can be dispatched." });
    for (const status of ["requested", "received", "received-short", "closed", "cancelled"] as const) expect(dispatchTransfer({ ...t, status }, wh, mv).ok, status).toBe(false);
  });

  it("concurrent last unit: two transfers both picked against 1 piece; the second dispatch is refused", () => {
    let mv = [put("s1", 1)];
    const a = pickedOf([{ skuId: "s1", qty: 1, pickedQty: 1 }]);
    const b = { ...a, id: "t-other", number: "TR-000010" };
    const first = must(dispatchTransfer(a, wh, mv));
    const second = must(dispatchTransfer(b, wh, mv)); // computed from the same snapshot
    expect(validateMovementBatch(mv, first.movements)).toEqual([]);
    mv = [...mv, ...first.movements.map(stamp)];
    expect(validateMovementBatch(mv, second.movements)[0]).toMatch(/Not enough stock/);
  });

  it("auditor, designer and store cannot dispatch", () => {
    const t = pickedOf([{ skuId: "s1", qty: 1, pickedQty: 1 }]);
    for (const r of ["auditor", "designer", "store", "sourcing"]) expect(dispatchTransfer(t, ctxOf(r, ST), [put("s1", 5)]).ok, r).toBe(false);
  });
});

describe("cancel edges", () => {
  it.each(["dispatched", "received", "received-short", "closed", "cancelled"] as const)("cancel from %s is refused and writes nothing", (status) => {
    expect(cancelTransfer({ ...base, status }, wh).ok).toBe(false);
  });
  it("the auditor cannot cancel; a store (who can request) can cancel a requested one with no movements", () => {
    expect(cancelTransfer(base, ctxOf("auditor")).ok).toBe(false);
    const s = must(cancelTransfer(base, store));
    expect(s.movements).toEqual([]);
    expect(s.patch.status).toBe("cancelled");
  });
});

describe("receive edges", () => {
  it("receiving exactly the picked qty is 'received', not short, and on-the-way ends at zero", () => {
    let { t, mv } = dispatched({ s1: 6 });
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 6, s2: 5 }, store)));
    expect(t.status).toBe("received");
    expect(totalMissing(t)).toBe(0);
    expect(q(mv, WH, "ready")).toBe(14);
    expect(q(mv, ST, "on-the-way")).toBe(0);
    expect(q(mv, ST, "ready")).toBe(6);
    expect(q(mv, ST, "ready", "s2")).toBe(5);
    // a fully received transfer has nothing to resolve and stays received
    expect(resolveTransfer(t, [], "", store).ok).toBe(false);
  });

  it("receiving 0 everywhere is received-short by everything, writes no movement, and leaves all on the way", () => {
    const { t, mv } = dispatched();
    const s = must(receiveTransfer(t, { s1: 0, s2: 0 }, store));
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
    expect(receiveTransfer(t, { s1: 10.001 }, store)).toEqual({ ok: false, error: "Count again" });
    expect(receiveTransfer(t, { s2: 6 }, founder)).toEqual({ ok: false, error: "Count again" });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("receiving %s is refused", (n) => {
    const { t } = dispatched();
    expect(receiveTransfer(t, { s1: n }, store).ok).toBe(false);
  });

  it("a decimal receipt leaves a decimal difference", () => {
    const { t } = dispatched();
    const s = must(receiveTransfer(t, { s1: 9.5 }, store));
    expect(s.patch.status).toBe("received-short");
    expect(totalMissing({ lines: s.patch.lines! })).toBe(0.5);
  });

  it("a double receive is refused", () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, {}, store)));
    expect(receiveTransfer(t, {}, store).ok).toBe(false);
  });

  it("a store at another store, or a store with no place, cannot receive; warehouse and founder can anywhere", () => {
    const { t } = dispatched();
    expect(receiveTransfer(t, {}, ctxOf("store", "loc-store-b"))).toEqual({ ok: false, error: "A store receives only at its own place." });
    expect(receiveTransfer(t, {}, ctxOf("store")).ok).toBe(false);
    expect(receiveTransfer(t, {}, wh).ok).toBe(true);
    expect(receiveTransfer(t, {}, founder).ok).toBe(true);
  });

  it("the auditor and designer cannot receive", () => {
    const { t } = dispatched();
    expect(receiveTransfer(t, {}, ctxOf("auditor")).ok).toBe(false);
    expect(receiveTransfer(t, {}, ctxOf("designer")).ok).toBe(false);
  });
});

describe("resolve edges", () => {
  /** s1 sent 10 got 7 (3 missing), s2 sent 5 got 3 (2 missing). */
  const short = () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 7, s2: 3 }, store)));
    return { t, mv };
  };
  const line = (skuId: string, found = 0, claimed = 0, writtenOff = 0) => ({ skuId, found, claimed, writtenOff });

  it("over-accounted is refused and says how many", () => {
    const { t } = short();
    expect(resolveTransfer(t, [line("s1", 4), line("s2", 2)], "", store)).toEqual({ ok: false, error: "6 of 5 pieces are accounted for. Account for every missing piece." });
  });

  it("under-accounted is refused", () => {
    const { t } = short();
    expect(resolveTransfer(t, [line("s1", 3)], "", store)).toEqual({ ok: false, error: "3 of 5 pieces are accounted for. Account for every missing piece." });
    expect(resolveTransfer(t, [], "", store).ok).toBe(false);
  });

  it("the right total split across the wrong lines is refused (line by line)", () => {
    const { t } = short();
    expect(accountedFor(t, [line("s1", 2), line("s2", 3)])).toEqual({ done: 5, of: 5 });
    expect(resolveTransfer(t, [line("s1", 2), line("s2", 3)], "", store).ok).toBe(false);
  });

  it("negative quantities are refused even when the sum balances", () => {
    const { t } = short();
    expect(resolveTransfer(t, [line("s1", 4, -1), line("s2", 2)], "", store)).toEqual({ ok: false, error: "Enter quantities of zero or more." });
  });

  it("a mix of all three across lines: found -> ready, claimed and written off leave on-the-way as adjustments", () => {
    const { t, mv } = short();
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 2, 1), line("s2", 0, 0, 2)], "  Torn in transit  ", store));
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
    for (const r of ["", " ", "\t", "\n  \n"]) expect(resolveTransfer(t, [line("s1", 0, 0, 3), line("s2", 2)], r, store)).toEqual({ ok: false, error: "Say why the pieces are written off." });
  });

  it("a line with nothing missing needs no resolution line", () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 8 }, store)));
    expect(t.lines.map((l) => l.receivedQty)).toEqual([8, 5]);
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 0, 2)], "", store));
    expect(done.t.status).toBe("closed");
    expect(q(done.mv, ST, "on-the-way")).toBe(0);
  });

  it("a resolution line for a SKU not on the transfer writes nothing for it", () => {
    const { t } = short();
    const s = must(resolveTransfer(t, [line("s1", 3), line("s2", 2), line("s9", 5)], "", store));
    expect(s.movements.some((m) => m.skuId === "s9")).toBe(false);
    expect(s.patch.resolution?.lines.map((l) => l.skuId)).toEqual(["s1", "s2"]);
  });

  it("decimal differences resolve exactly", () => {
    let { t, mv } = dispatched();
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 9.7 }, store)));
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 0.1, 0.2)], "", store));
    expect(done.t.status).toBe("closed");
    expect(q(done.mv, ST, "on-the-way")).toBe(0);
    expect(q(done.mv, ST, "ready")).toBe(9.8);
  });

  it("a double resolve is refused", () => {
    const { t, mv } = short();
    const done = apply(t, mv, resolveTransfer(t, [line("s1", 3), line("s2", 2)], "", store));
    expect(resolveTransfer(done.t, [line("s1", 3), line("s2", 2)], "", store)).toEqual({ ok: false, error: "Only a transfer received short has a difference to resolve." });
  });

  it("a store at another store, a store with no place, the auditor and the designer cannot resolve", () => {
    const { t } = short();
    const res = [line("s1", 3), line("s2", 2)];
    expect(resolveTransfer(t, res, "", ctxOf("store", "loc-store-b"))).toEqual({ ok: false, error: "A store resolves only at its own place." });
    expect(resolveTransfer(t, res, "", ctxOf("store")).ok).toBe(false);
    expect(resolveTransfer(t, res, "", ctxOf("auditor")).ok).toBe(false);
    expect(resolveTransfer(t, res, "", ctxOf("designer")).ok).toBe(false);
    expect(resolveTransfer(t, res, "", wh).ok).toBe(true);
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
