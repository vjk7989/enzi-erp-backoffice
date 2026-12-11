import { describe, expect, it } from "vitest";
import { balances, onHand, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { planBinMove } from "./bin-move";
import {
  accountedFor,
  availableToSend,
  cancelTransfer,
  dispatchTransfer,
  pickTransfer,
  receiveTransfer,
  requestProblems,
  requestTransfer,
  resolveTransfer,
  type Transfer,
  type TransferCtx,
} from "./transfer";

const AT = "2026-12-10T09:00:00.000Z";
const ctxOf = (role: string, locationId?: string): TransferCtx => ({ user: { id: `u-${role}`, name: role, role: role as never, ...(locationId ? { locationId } : {}) }, at: AT });
const wh = ctxOf("warehouse");
const store = ctxOf("store", "loc-store-a");
const WH = "loc-wh";
const ST = "loc-store-a";

let seq = 0;
const stamp = (m: NewMovement): Movement => ({ ...m, id: `mv-${++seq}`, createdAt: AT, updatedAt: AT });
const ledger = (...qty: number[]): Movement[] => qty.map((q, i) => stamp({ at: AT, skuId: `s${i + 1}`, locationId: WH, state: "ready", ownerId: "co-in", qty: q, kind: "opening", by: "Seed" }));

const base: Transfer = {
  id: "t1", createdAt: AT, updatedAt: AT, number: "TR-000001", fromLocationId: WH, toLocationId: ST, ownerId: "co-in",
  lines: [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }], status: "requested", requestedBy: "u-store", requestedAt: AT, history: [],
};
const must = (s: ReturnType<typeof pickTransfer>) => {
  if (!s.ok) throw new Error(s.error);
  return s;
};
/** Applies a step to the transfer and the ledger, as the screen does. */
const apply = (t: Transfer, mv: Movement[], s: ReturnType<typeof pickTransfer>) => {
  const ok = must(s);
  expect(validateMovementBatch(mv, ok.movements)).toEqual([]);
  return { t: { ...t, ...ok.patch } as Transfer, mv: [...mv, ...ok.movements.map(stamp)] };
};
const at = (mv: Movement[], loc: string, state: string, sku = "s1") => onHand(mv, { skuId: sku, locationId: loc, state: state as never });

describe("request", () => {
  const input = { fromLocationId: WH, toLocationId: ST, ownerId: "co-in", lines: [{ skuId: "s1", qty: 3 }] };
  it("numbers it and starts it as requested with a history line", () => {
    const r = requestTransfer(input, store, ["TR-000007"]);
    expect(r.ok && r.transfer.number).toBe("TR-000008");
    expect(r.ok && r.transfer.status).toBe("requested");
    expect(r.ok && r.transfer.history).toHaveLength(1);
  });
  it("refuses same place, no lines, repeated SKU, zero quantity", () => {
    for (const bad of [{ ...input, toLocationId: WH }, { ...input, lines: [] }, { ...input, lines: [{ skuId: "s1", qty: 1 }, { skuId: "s1", qty: 2 }] }, { ...input, lines: [{ skuId: "s1", qty: 0 }] }]) {
      expect(requestTransfer(bad, store, []).ok).toBe(false);
    }
  });
  it("needs transfer.request", () => {
    expect(requestTransfer(input, ctxOf("designer"), []).ok).toBe(false);
    expect(requestTransfer(input, ctxOf("sourcing"), []).ok).toBe(true);
  });
});

describe("the happy path and its movements", () => {
  it("pick writes nothing; dispatch moves ready stock out and on-the-way in; receive makes it ready", () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = apply(t, mv, pickTransfer(t, {}, wh)));
    expect(t.status).toBe("picked");
    expect(t.lines.map((l) => l.pickedQty)).toEqual([10, 5]);
    expect(mv).toHaveLength(2);

    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    expect(t.status).toBe("dispatched");
    expect(at(mv, WH, "ready")).toBe(10);
    expect(at(mv, ST, "on-the-way")).toBe(10);
    expect(at(mv, ST, "ready")).toBe(0);

    ({ t, mv } = apply(t, mv, receiveTransfer(t, {}, store)));
    expect(t.status).toBe("received");
    expect(t.receivedAt).toBe(AT);
    expect(at(mv, ST, "on-the-way")).toBe(0);
    expect(at(mv, ST, "ready")).toBe(10);
    expect(at(mv, ST, "ready", "s2")).toBe(5);
    expect(balances(mv).filter((r) => r.negative)).toEqual([]);
    expect(t.history.map((h) => h.text)).toHaveLength(3);
  });
  it("one refId and refType on every movement of a step", () => {
    const s = must(dispatchTransfer({ ...base, status: "picked", lines: base.lines.map((l) => ({ ...l, pickedQty: l.qty })) }, wh, ledger(20, 8)));
    expect(s.ok && s.movements.every((m) => m.refId === "t1" && m.refType === "transfer")).toBe(true);
    expect(s.ok && s.movements.map((m) => m.kind)).toEqual(["transfer-out", "transfer-in", "transfer-out", "transfer-in"]);
  });
  it("a partial pick dispatches only what was picked", () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = apply(t, mv, pickTransfer(t, { s1: 4, s2: 0 }, wh)));
    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    expect(at(mv, ST, "on-the-way")).toBe(4);
    expect(at(mv, ST, "on-the-way", "s2")).toBe(0);
  });
});

describe("dispatch draws from unbinned stock, then bins in code order", () => {
  const binned = (bin: string | undefined, qty: number, kind: NewMovement["kind"] = "opening") =>
    stamp({ at: AT, skuId: "s1", locationId: WH, ...(bin ? { binId: bin } : {}), state: "ready", ownerId: "co-in", qty, kind, by: "Seed" });
  const picked: Transfer = { ...base, status: "picked", lines: [{ skuId: "s1", qty: 10, pickedQty: 10 }] };
  const stockOf = () => [binned(undefined, 3), binned("A-02-01", 4), binned("A-01-01", 5)];

  it("needs unbinned plus two bins, one transferOut per source, one transferIn at the destination", () => {
    const mv = stockOf();
    const s = must(dispatchTransfer(picked, wh, mv));
    const outs = s.ok ? s.movements.filter((m) => m.kind === "transfer-out") : [];
    expect(outs.map((m) => [m.binId, m.qty])).toEqual([[undefined, -3], ["A-01-01", -5], ["A-02-01", -2]]);
    const ins = s.ok ? s.movements.filter((m) => m.kind === "transfer-in") : [];
    expect(ins.map((m) => [m.locationId, m.binId, m.qty])).toEqual([[ST, undefined, 10]]);
    expect(validateMovementBatch(mv, s.movements)).toEqual([]);
  });
  it("leaves the right balance in each bin", () => {
    const mv = stockOf();
    const s = must(dispatchTransfer(picked, wh, mv));
    const after = [...mv, ...s.movements.map(stamp)];
    const left = (bin?: string) => onHand(after, { skuId: "s1", locationId: WH, state: "ready", ...(bin ? { binId: bin } : {}) });
    expect(balances(after, { locationId: WH }).map((r) => [r.binId, r.qty])).toEqual([["A-02-01", 2]]);
    expect(left()).toBe(2);
    expect(at(after, ST, "on-the-way")).toBe(10);
  });
  it("is refused beyond the total ready stock, and availableToSend counts every bin", () => {
    const mv = [binned(undefined, 3), binned("A-01-01", 5)];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(8);
    const s = must(dispatchTransfer(picked, wh, mv));
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock/);
  });
});

describe("round 2 rules", () => {
  it("a dispatch beyond the net total ready is refused by the guard even when one source row is negative", () => {
    const mv = [binned0(-2), binned0(5, "A-01-01")];
    const t: Transfer = { ...base, status: "picked", lines: [{ skuId: "s1", qty: 5, pickedQty: 5 }] };
    const r = must(dispatchTransfer(t, wh, mv));
    expect(validateMovementBatch(mv, r.movements)[0]).toMatch(/Not enough stock: s1/);
  });
  it("a request refuses a SKU that is not in the catalogue", () => {
    const input = { fromLocationId: WH, toLocationId: ST, ownerId: "co-in", lines: [{ skuId: "nope", qty: 1 }] };
    expect(requestProblems(input, ["s1"])).toContain("Choose a SKU from the style list.");
    expect(requestProblems(input)).toEqual([]);
  });
  it("a bin move refuses a bin that is not in the place", () => {
    const input = { locationId: WH, fromBin: "A-01-01", toBin: "Z-9", lines: [{ skuId: "s1", state: "ready" as const, ownerId: "co-in", qty: 1 }], placeBins: ["A-01-01", "A-01-02"] };
    expect(planBinMove(input, { name: "w", role: "warehouse" }, AT, "x")).toEqual({ ok: false, error: "Choose bins that belong to this place." });
    expect(planBinMove({ ...input, toBin: "A-01-02" }, { name: "w", role: "warehouse" }, AT, "x").ok).toBe(true);
  });
});

const binned0 = (qty: number, bin?: string) =>
  stamp({ at: AT, skuId: "s1", locationId: WH, ...(bin ? { binId: bin } : {}), state: "ready", ownerId: "co-in", qty, kind: "opening", by: "Seed" });

describe("rules", () => {
  const picked: Transfer = { ...base, status: "picked", lines: base.lines.map((l) => ({ ...l, pickedQty: l.qty })) };
  it("the guard refuses dispatch beyond ready stock", () => {
    const s = must(dispatchTransfer(picked, wh, ledger(9, 8)));
    const problems = validateMovementBatch(ledger(9, 8), s.movements);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/Not enough stock: s1/);
    expect(availableToSend(ledger(9), "s1", WH, "co-in")).toBe(9);
  });
  it("steps only run from their own status", () => {
    expect(dispatchTransfer(base, wh, []).ok).toBe(false);
    expect(pickTransfer(picked, {}, wh).ok).toBe(false);
    expect(receiveTransfer(picked, {}, wh).ok).toBe(false);
    expect(resolveTransfer(picked, [], "", wh).ok).toBe(false);
  });
  it("pick refuses more than requested and an empty pick", () => {
    expect(pickTransfer(base, { s1: 11 }, wh).ok).toBe(false);
    expect(pickTransfer(base, { s1: 0, s2: 0 }, wh).ok).toBe(false);
  });
  it("roles: store cannot pick or dispatch; designer cannot receive", () => {
    expect(pickTransfer(base, {}, store).ok).toBe(false);
    expect(dispatchTransfer(picked, store, []).ok).toBe(false);
    const dispatched = { ...picked, status: "dispatched" as const };
    expect(receiveTransfer(dispatched, {}, ctxOf("designer")).ok).toBe(false);
    expect(receiveTransfer(dispatched, {}, ctxOf("founder")).ok).toBe(true);
  });
  it("a store receives only at its own place", () => {
    const dispatched = { ...picked, status: "dispatched" as const };
    const other = receiveTransfer(dispatched, {}, ctxOf("store", "loc-store-b"));
    expect(other.ok).toBe(false);
    expect(receiveTransfer(dispatched, {}, store).ok).toBe(true);
  });
  it("excess receipt is refused with 'Count again'", () => {
    const dispatched = { ...picked, status: "dispatched" as const };
    const r = receiveTransfer(dispatched, { s1: 11 }, store);
    expect(r).toEqual({ ok: false, error: "Count again" });
  });
});

describe("cancel", () => {
  it("before dispatch writes nothing; after dispatch is refused", () => {
    for (const status of ["requested", "picked"] as const) {
      const s = cancelTransfer({ ...base, status }, wh);
      expect(s.ok && s.patch.status).toBe("cancelled");
      expect(s.ok && s.movements).toEqual([]);
    }
    expect(cancelTransfer({ ...base, status: "dispatched" }, wh).ok).toBe(false);
    expect(cancelTransfer(base, ctxOf("designer")).ok).toBe(false);
  });
});

describe("short receipt and resolve", () => {
  const short = () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = apply(t, mv, pickTransfer(t, {}, wh)));
    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 7, s2: 5 }, store)));
    return { t, mv };
  };
  it("is received-short; only received pieces become ready", () => {
    const { t, mv } = short();
    expect(t.status).toBe("received-short");
    expect(accountedFor(t, [])).toEqual({ done: 0, of: 3 });
    expect(at(mv, ST, "ready")).toBe(7);
    expect(at(mv, ST, "on-the-way")).toBe(3);
  });
  it("resolve must account for every missing piece", () => {
    const { t } = short();
    const r = resolveTransfer(t, [{ skuId: "s1", found: 1, claimed: 1, writtenOff: 0 }], "", store);
    expect(r).toEqual({ ok: false, error: "2 of 3 pieces are accounted for. Account for every missing piece." });
    expect(resolveTransfer(t, [{ skuId: "s1", found: 2, claimed: 2, writtenOff: 0 }], "", store).ok).toBe(false);
  });
  it("found, claimed and written off total the missing; on-the-way ends at zero; ready gets only the found", () => {
    const { t, mv } = short();
    const done = apply(t, mv, resolveTransfer(t, [{ skuId: "s1", found: 1, claimed: 1, writtenOff: 1 }], "Water damage", store));
    expect(done.t.status).toBe("closed");
    expect(done.t.resolution?.reason).toBe("Water damage");
    expect(at(done.mv, ST, "on-the-way")).toBe(0);
    expect(at(done.mv, ST, "ready")).toBe(8);
    const adj = done.mv.filter((m) => m.kind === "adjustment");
    expect(adj.map((m) => [m.qty, m.reason])).toEqual([[-1, "courier claim"], [-1, "Water damage"]]);
  });
  it("a write-off needs a reason; claim and found do not", () => {
    const { t } = short();
    expect(resolveTransfer(t, [{ skuId: "s1", found: 0, claimed: 0, writtenOff: 3 }], "  ", store).ok).toBe(false);
    expect(resolveTransfer(t, [{ skuId: "s1", found: 2, claimed: 1, writtenOff: 0 }], "", store).ok).toBe(true);
  });
  it("another store cannot resolve; a missing line count stays unresolved", () => {
    const { t } = short();
    expect(resolveTransfer(t, [{ skuId: "s1", found: 3, claimed: 0, writtenOff: 0 }], "", ctxOf("store", "loc-store-b")).ok).toBe(false);
    expect(resolveTransfer(t, [{ skuId: "s1", found: 3, claimed: 0, writtenOff: 0 }], "", ctxOf("designer")).ok).toBe(false);
  });
});

describe("bin moves", () => {
  const line = { skuId: "s1", state: "ready" as const, ownerId: "co-in", qty: 4 };
  const input = { locationId: WH, fromBin: "A-01-01", toBin: "A-01-02", lines: [line] };
  it("posts a pair of bin-move movements under one refId", () => {
    const r = planBinMove(input, { name: "w", role: "warehouse" }, AT, "bm-1");
    expect(r.ok && r.movements.map((m) => [m.binId, m.qty, m.kind, m.refId])).toEqual([["A-01-01", -4, "bin-move", "bm-1"], ["A-01-02", 4, "bin-move", "bm-1"]]);
  });
  it("refuses the same bin, no lines, zero quantity", () => {
    expect(planBinMove({ ...input, toBin: "A-01-01" }, { name: "w", role: "warehouse" }, AT, "x")).toEqual({ ok: false, error: "Choose two different bins." });
    expect(planBinMove({ ...input, lines: [] }, { name: "w", role: "warehouse" }, AT, "x").ok).toBe(false);
    expect(planBinMove({ ...input, lines: [{ ...line, qty: 0 }] }, { name: "w", role: "warehouse" }, AT, "x").ok).toBe(false);
  });
  it("a store cannot move held or rejected stock, nor at another place; the warehouse can", () => {
    const held = { ...input, locationId: ST, lines: [{ ...line, state: "held" as const }] };
    const me = { name: "s", role: "store" as const, locationId: ST };
    expect(planBinMove(held, me, AT, "x").ok).toBe(false);
    expect(planBinMove({ ...held, lines: [{ ...line, state: "rejected" }] }, me, AT, "x").ok).toBe(false);
    expect(planBinMove({ ...held, lines: [line] }, me, AT, "x").ok).toBe(true);
    expect(planBinMove({ ...held, lines: [line] }, { ...me, locationId: "loc-other" }, AT, "x").ok).toBe(false);
    expect(planBinMove({ ...input, lines: [{ ...line, state: "held" }] }, { name: "w", role: "warehouse" }, AT, "x").ok).toBe(true);
    expect(planBinMove(input, { name: "d", role: "designer" }, AT, "x").ok).toBe(false);
  });
  it("the ledger guard refuses a move beyond the bin's stock", () => {
    const r = planBinMove(input, { name: "w", role: "warehouse" }, AT, "bm-2");
    if (!r.ok) throw new Error(r.error);
    expect(validateMovementBatch([stamp({ at: AT, skuId: "s1", locationId: WH, binId: "A-01-01", state: "ready", ownerId: "co-in", qty: 3, kind: "opening", by: "x" })], r.movements)[0]).toMatch(/Not enough stock/);
  });
});
