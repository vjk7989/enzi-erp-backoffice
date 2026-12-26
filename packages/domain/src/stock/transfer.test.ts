import { describe, expect, it } from "vitest";
import { balances, onHand, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { planBinMove } from "./bin-move";
import { transferPickRows } from "../warehouse/pick";
import {
  accountedFor,
  availableToSend,
  cancelTransfer,
  dispatchTransfer,
  landingState,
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
/** The kinds of WH and ST: every transfer here goes from the warehouse to a store. */
const KINDS = { from: "warehouse", to: "store" } as const;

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
/** The rows a desktop pick would use: everything asked, taken from where it is. */
const rowsFor = (t: Transfer, mv: Movement[]) => transferPickRows(t.lines, mv, t.fromLocationId, t.ownerId).rows;
/** A transfer picked the way the screen does, with its reservation in the ledger. */
const pickedWith = (mv: Movement[], t: Transfer = base) => apply(t, mv, pickTransfer(t, rowsFor(t, mv), wh));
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
  it("pick reserves ready stock; dispatch takes it from reserved and puts it on-the-way; receive makes it ready", () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = pickedWith(mv));
    expect(t.status).toBe("picked");
    expect(t.lines.map((l) => l.pickedQty)).toEqual([10, 5]);
    expect(at(mv, WH, "reserved")).toBe(10);
    expect(at(mv, WH, "ready")).toBe(10);

    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    expect(t.status).toBe("dispatched");
    expect(at(mv, WH, "ready")).toBe(10);
    expect(at(mv, WH, "reserved")).toBe(0);
    expect(at(mv, ST, "on-the-way")).toBe(10);
    expect(at(mv, ST, "ready")).toBe(0);

    ({ t, mv } = apply(t, mv, receiveTransfer(t, {}, store, KINDS)));
    expect(t.status).toBe("received");
    expect(t.receivedAt).toBe(AT);
    expect(at(mv, ST, "on-the-way")).toBe(0);
    expect(at(mv, ST, "ready")).toBe(10);
    expect(at(mv, ST, "ready", "s2")).toBe(5);
    expect(balances(mv).filter((r) => r.negative)).toEqual([]);
    expect(t.history.map((h) => h.text)).toHaveLength(3);
  });
  it("one refId and refType on every movement of a step", () => {
    const { t, mv } = pickedWith(ledger(20, 8));
    const s = must(dispatchTransfer(t, wh, mv));
    expect(s.ok && s.movements.every((m) => m.refId === "t1" && m.refType === "transfer")).toBe(true);
    expect(s.ok && s.movements.map((m) => m.kind)).toEqual(["transfer-out", "transfer-in", "transfer-out", "transfer-in"]);
  });
  it("a partial pick dispatches only what was picked", () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = apply(t, mv, pickTransfer(t, [{ skuId: "s1", qty: 4 }], wh, { s1: "Not found", s2: "Not found" })));
    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    expect(at(mv, ST, "on-the-way")).toBe(4);
    expect(at(mv, ST, "on-the-way", "s2")).toBe(0);
  });
});

describe("pick reserves bin by bin; dispatch takes this transfer's reservation", () => {
  const binned = (bin: string | undefined, qty: number, kind: NewMovement["kind"] = "opening") =>
    stamp({ at: AT, skuId: "s1", locationId: WH, ...(bin ? { binId: bin } : {}), state: "ready", ownerId: "co-in", qty, kind, by: "Seed" });
  const one: Transfer = { ...base, lines: [{ skuId: "s1", qty: 10 }] };
  const stockOf = () => [binned(undefined, 3), binned("A-02-01", 4), binned("A-01-01", 5)];

  it("pick writes a ready to reserved pair per bin, binned first in path order", () => {
    const mv = stockOf();
    const s = must(pickTransfer(one, rowsFor(one, mv), wh));
    const reserved = s.movements.filter((m) => m.state === "reserved");
    expect(reserved.map((m) => [m.binId, m.qty])).toEqual([["A-01-01", 5], ["A-02-01", 4], [undefined, 1]]);
    expect(s.movements.every((m) => m.kind === "state-change" && m.refType === "transfer" && m.refId === "t1")).toBe(true);
    expect(validateMovementBatch(mv, s.movements)).toEqual([]);
  });
  it("dispatch takes the reserved pieces bin by bin and leaves other stock alone", () => {
    const { t, mv } = pickedWith(stockOf(), one);
    const s = must(dispatchTransfer(t, wh, mv));
    const outs = s.movements.filter((m) => m.kind === "transfer-out");
    expect(outs.map((m) => [m.binId, m.state, m.qty])).toEqual([["A-01-01", "reserved", -5], ["A-02-01", "reserved", -4], [undefined, "reserved", -1]]);
    expect(s.movements.filter((m) => m.kind === "transfer-in").map((m) => [m.locationId, m.binId, m.state, m.qty])).toEqual([[ST, undefined, "on-the-way", 10]]);
    const after = [...mv, ...s.movements.map(stamp)];
    expect(balances(after, { locationId: WH }).map((r) => [r.binId, r.state, r.qty])).toEqual([[undefined, "ready", 2]]);
  });
  it("never reserves more than is ready; the ledger refuses a forced row", () => {
    const mv = [binned(undefined, 3), binned("A-01-01", 5)];
    expect(availableToSend(mv, "s1", WH, "co-in")).toBe(8);
    expect(transferPickRows(one.lines, mv, WH, "co-in").unfilled).toEqual([{ skuId: "s1", qty: 2 }]);
    const s = must(pickTransfer(one, [{ skuId: "s1", binId: "A-01-01", qty: 10 }], wh));
    expect(validateMovementBatch(mv, s.movements)[0]).toMatch(/Not enough stock/);
  });
  it("another transfer's reservation is not taken", () => {
    const mine = pickedWith([binned("A-01-01", 10)], one);
    const other = stamp({ at: AT, skuId: "s1", locationId: WH, binId: "A-01-01", state: "reserved", ownerId: "co-in", qty: 4, kind: "state-change", refType: "transfer", refId: "t9", by: "x" });
    const s = must(dispatchTransfer(mine.t, wh, [...mine.mv, other]));
    expect(s.movements.filter((m) => m.kind === "transfer-out").map((m) => m.qty)).toEqual([-10]);
  });
  it("dispatch is refused when nothing is held for the transfer", () => {
    expect(dispatchTransfer({ ...one, status: "picked", lines: [{ skuId: "s1", qty: 10, pickedQty: 10 }] }, wh, stockOf()).ok).toBe(false);
  });
});

describe("short picks and cartons", () => {
  it("names the item in the pick sentence when given a name function", () => {
    const s = pickTransfer(base, [{ skuId: "s1", qty: 1 }], wh, {}, (id) => `Item ${id}`);
    expect(s).toMatchObject({ error: expect.stringMatching(/^Say why fewer than \d+ pieces of Item s1 were picked\./) });
  });

  const mv0 = () => ledger(20, 8);
  it("a short line needs a reason, which is kept", () => {
    const rows = [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 3 }];
    expect(pickTransfer(base, rows, wh).ok).toBe(false);
    expect(pickTransfer(base, rows, wh, { s2: "  " }).ok).toBe(false);
    const s = must(pickTransfer(base, rows, wh, { s2: " Bin was empty " }));
    expect(s.ok && s.patch.lines?.map((l) => l.shortReason)).toEqual([undefined, "Bin was empty"]);
  });
  it("a double pick is refused", () => {
    const { t } = pickedWith(mv0());
    expect(pickTransfer(t, [{ skuId: "s1", qty: 1 }], wh).ok).toBe(false);
  });
  it("once a carton exists, cartons must hold every picked piece", () => {
    const { t, mv } = pickedWith(mv0());
    const full = [{ code: "TR-000001-C1", lines: [{ skuId: "s1", qty: 10 }] }, { code: "TR-000001-C2", lines: [{ skuId: "s2", qty: 5 }] }];
    expect(dispatchTransfer({ ...t, cartons: full.slice(0, 1) }, wh, mv).ok).toBe(false);
    expect(dispatchTransfer({ ...t, cartons: full.slice(0, 1) }, wh, mv, (id) => `Item ${id}`)).toMatchObject({ error: expect.stringMatching(/^Put every picked piece of Item s\d into a carton/) });
    expect(dispatchTransfer({ ...t, cartons: full }, wh, mv).ok).toBe(true);
    expect(dispatchTransfer(t, wh, mv).ok).toBe(true);
  });
  it("lotted stock is picked, reserved and dispatched with its lot", () => {
    const lot = (l: string, q: number) => stamp({ at: AT, skuId: "s1", locationId: WH, lotId: l, state: "ready", ownerId: "co-in", qty: q, kind: "opening", by: "Seed" });
    const one: Transfer = { ...base, lines: [{ skuId: "s1", qty: 5 }] };
    const stock = [lot("L1", 2), lot("L2", 4)];
    const rows = transferPickRows(one.lines, stock, WH, "co-in").rows;
    expect(rows.map((r) => [r.lotId, r.qty]).sort()).toEqual([["L1", 2], ["L2", 3]]);
    const { t, mv } = pickedWith(stock, one);
    const out = must(dispatchTransfer(t, wh, mv)).movements.filter((m) => m.kind === "transfer-out");
    expect(out.map((m) => [m.lotId, m.qty]).sort()).toEqual([["L1", -2], ["L2", -3]]);
  });
  it("refuses a carton with a lookalike code, an empty or repeated carton, or an item not on the transfer", () => {
    const { t, mv } = pickedWith(mv0());
    const lines = [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }];
    const go = (cartons: Transfer["cartons"]) => dispatchTransfer({ ...t, cartons }, wh, mv).ok;
    expect(go([{ code: "TR-000001-X-C1", lines }])).toBe(false);
    expect(go([{ code: "TR-000001-C1", lines }, { code: "TR-000001-C1", lines: [{ skuId: "s1", qty: 1 }] }])).toBe(false);
    expect(go([{ code: "TR-000001-C1", lines: [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }] }, { code: "TR-000001-C2", lines: [{ skuId: "zz", qty: 1 }] }])).toBe(false);
  });
  it("a reason for 'constructor' is not read from the prototype", () => {
    const t: Transfer = { ...base, lines: [{ skuId: "constructor", qty: 2 }] };
    expect(pickTransfer(t, [{ skuId: "constructor", qty: 1 }], wh).ok).toBe(false);
  });
  it("carton codes must be <number>-C<n>", () => {
    const { t, mv } = pickedWith(mv0());
    const bad = [{ code: "TR-000002-C1", lines: [{ skuId: "s1", qty: 10 }, { skuId: "s2", qty: 5 }] }];
    expect(dispatchTransfer({ ...t, cartons: bad }, wh, mv).ok).toBe(false);
  });
});

describe("round 2 rules", () => {
  it("a pick proposal never exceeds the net total ready even when one source row is negative", () => {
    const mv = [binned0(-2), binned0(5, "A-01-01")];
    const r = transferPickRows([{ skuId: "s1", qty: 5 }], mv, WH, "co-in");
    expect(r.rows).toEqual([{ skuId: "s1", binId: "A-01-01", qty: 3 }]);
    expect(r.unfilled).toEqual([{ skuId: "s1", qty: 2 }]);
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
  it("the guard refuses a pick beyond ready stock", () => {
    const s = must(pickTransfer(base, base.lines.map((l) => ({ skuId: l.skuId, qty: l.qty })), wh));
    const problems = validateMovementBatch(ledger(9, 8), s.movements);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/Not enough stock: s1/);
    expect(availableToSend(ledger(9), "s1", WH, "co-in")).toBe(9);
  });
  it("steps only run from their own status", () => {
    expect(dispatchTransfer(base, wh, []).ok).toBe(false);
    expect(pickTransfer(picked, [{ skuId: "s1", qty: 1 }], wh).ok).toBe(false);
    expect(receiveTransfer(picked, {}, wh, KINDS).ok).toBe(false);
    expect(resolveTransfer(picked, [], "", wh, KINDS).ok).toBe(false);
  });
  it("pick refuses more than requested and an empty pick", () => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: 11 }], wh, { s1: "x", s2: "x" }).ok).toBe(false);
    expect(pickTransfer(base, [], wh, { s1: "x", s2: "x" }).ok).toBe(false);
  });
  it("roles: store cannot pick or dispatch; designer cannot receive", () => {
    expect(pickTransfer(base, [{ skuId: "s1", qty: 1 }], store).ok).toBe(false);
    expect(dispatchTransfer(picked, store, []).ok).toBe(false);
    const dispatched = { ...picked, status: "dispatched" as const };
    expect(receiveTransfer(dispatched, {}, ctxOf("designer"), KINDS).ok).toBe(false);
    expect(receiveTransfer(dispatched, {}, ctxOf("founder"), KINDS).ok).toBe(true);
  });
  it("a store receives only at its own place", () => {
    const dispatched = { ...picked, status: "dispatched" as const };
    const other = receiveTransfer(dispatched, {}, ctxOf("store", "loc-store-b"), KINDS);
    expect(other.ok).toBe(false);
    expect(receiveTransfer(dispatched, {}, store, KINDS).ok).toBe(true);
  });
  it("excess receipt is refused with 'Count again'", () => {
    const dispatched = { ...picked, status: "dispatched" as const };
    const r = receiveTransfer(dispatched, { s1: 11 }, store, KINDS);
    expect(r).toEqual({ ok: false, error: "Count again" });
  });
});

describe("cancel", () => {
  it("a requested transfer writes nothing; a picked one puts its reservation back in the same bins; after dispatch it is refused", () => {
    expect(must(cancelTransfer(base, wh, [])).movements).toEqual([]);
    const stock = [binned0(6, "A-01-01"), binned0(9)];
    const { t, mv } = pickedWith(stock, { ...base, lines: [{ skuId: "s1", qty: 10 }] });
    const s = must(cancelTransfer(t, wh, mv));
    expect(s.patch.status).toBe("cancelled");
    expect(validateMovementBatch(mv, s.movements)).toEqual([]);
    const after = [...mv, ...s.movements.map(stamp)];
    expect(balances(after, { locationId: WH }).map((r) => [r.binId, r.state, r.qty])).toEqual([["A-01-01", "ready", 6], [undefined, "ready", 9]]);
    expect(cancelTransfer({ ...base, status: "picked" }, wh, [])).toEqual({ ok: false, error: "Reload and try again." });
    expect(cancelTransfer({ ...base, status: "dispatched" }, wh, []).ok).toBe(false);
    expect(cancelTransfer(base, ctxOf("designer"), []).ok).toBe(false);
  });
});

describe("short receipt and resolve", () => {
  const short = () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = pickedWith(mv));
    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 7, s2: 5 }, store, KINDS)));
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
    const r = resolveTransfer(t, [{ skuId: "s1", found: 1, claimed: 1, writtenOff: 0 }], "", store, KINDS);
    expect(r).toEqual({ ok: false, error: "2 of 3 pieces are accounted for. Account for every missing piece." });
    expect(resolveTransfer(t, [{ skuId: "s1", found: 2, claimed: 2, writtenOff: 0 }], "", store, KINDS).ok).toBe(false);
  });
  it("found, claimed and written off total the missing; on-the-way ends at zero; ready gets only the found", () => {
    const { t, mv } = short();
    const done = apply(t, mv, resolveTransfer(t, [{ skuId: "s1", found: 1, claimed: 1, writtenOff: 1 }], "Water damage", store, KINDS));
    expect(done.t.status).toBe("closed");
    expect(done.t.resolution?.reason).toBe("Water damage");
    expect(at(done.mv, ST, "on-the-way")).toBe(0);
    expect(at(done.mv, ST, "ready")).toBe(8);
    const adj = done.mv.filter((m) => m.kind === "adjustment");
    expect(adj.map((m) => [m.qty, m.reason])).toEqual([[-1, "courier claim"], [-1, "Water damage"]]);
  });
  it("a write-off needs a reason; claim and found do not", () => {
    const { t } = short();
    expect(resolveTransfer(t, [{ skuId: "s1", found: 0, claimed: 0, writtenOff: 3 }], "  ", store, KINDS).ok).toBe(false);
    expect(resolveTransfer(t, [{ skuId: "s1", found: 2, claimed: 1, writtenOff: 0 }], "", store, KINDS).ok).toBe(true);
  });
  it("another store cannot resolve; a missing line count stays unresolved", () => {
    const { t } = short();
    expect(resolveTransfer(t, [{ skuId: "s1", found: 3, claimed: 0, writtenOff: 0 }], "", ctxOf("store", "loc-store-b"), KINDS).ok).toBe(false);
    expect(resolveTransfer(t, [{ skuId: "s1", found: 3, claimed: 0, writtenOff: 0 }], "", ctxOf("designer"), KINDS).ok).toBe(false);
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

describe("store returns wait for inspection", () => {
  const places = { from: "store", to: "warehouse" } as const;
  it("only store to warehouse waits", () => {
    expect(landingState("store", "warehouse")).toBe("awaiting-inspection");
    expect(landingState("warehouse", "store")).toBe("ready");
    expect(landingState("store", "store")).toBe("ready");
    expect(landingState("warehouse", "warehouse")).toBe("ready");
  });
  it("received and later found pieces both land awaiting inspection, so none can be sent", () => {
    let mv = ledger(20, 8);
    let t = base;
    ({ t, mv } = pickedWith(mv));
    ({ t, mv } = apply(t, mv, dispatchTransfer(t, wh, mv)));
    ({ t, mv } = apply(t, mv, receiveTransfer(t, { s1: 7 }, store, places)));
    ({ t, mv } = apply(t, mv, resolveTransfer(t, [{ skuId: "s1", found: 3, claimed: 0, writtenOff: 0 }], "", store, places)));
    expect(at(mv, ST, "awaiting-inspection")).toBe(10);
    expect(at(mv, ST, "ready")).toBe(0);
    expect(availableToSend(mv, "s1", ST, "co-in")).toBe(0);
  });
});
