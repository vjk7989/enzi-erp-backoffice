import { describe, expect, it } from "vitest";
import { planPutaway, putawayQueue, suggestBins, PUTAWAY_STATES, type PutawayBin } from "./putaway";
import { validateMovementBatch, type Movement, type NewMovement } from "../stock/ledger";

const L = "l1";
const AT = "2026-01-01T00:00:00.000Z";
const me = { name: "w", role: "warehouse" as const };
type O = { binId?: string; state?: string; ownerId?: string; lotId?: string; locationId?: string };
const mv = (skuId: string, qty: number, o: O = {}) => ({
  skuId,
  locationId: o.locationId ?? L,
  qty,
  state: (o.state ?? "ready") as never,
  ownerId: o.ownerId ?? "co",
  ...(o.binId ? { binId: o.binId } : {}),
  ...(o.lotId ? { lotId: o.lotId } : {}),
});
/** style-colour = the part before the last "-" (size), e.g. "a-red-s" -> "a-red". */
const sc = (s: string) => s.slice(0, s.lastIndexOf("-"));
const bin = (code: string, zoneKind: PutawayBin["zoneKind"] = "storage", x: Partial<PutawayBin> = {}): PutawayBin => ({ code, locationId: L, zoneKind, ...x });
const full = (m: NewMovement | ReturnType<typeof mv>, n: number): Movement =>
  ({ kind: "opening", at: AT, by: "seed", refId: "seed", ...m, id: `m${n}`, createdAt: AT, updatedAt: AT }) as Movement;
const sortRows = <T extends { skuId: string; state: string; ownerId: string }>(rows: T[]) =>
  [...rows].sort((a, b) => `${a.skuId}|${a.state}|${a.ownerId}`.localeCompare(`${b.skuId}|${b.state}|${b.ownerId}`));

describe("putawayQueue edges", () => {
  it("empty ledger -> empty queue", () => expect(putawayQueue([], L)).toEqual([]));

  it("stock moved into a bin and back out is queued again", () => {
    const ledger = [mv("a-red-s", 5), mv("a-red-s", -5), mv("a-red-s", 5, { binId: "A-1" }), mv("a-red-s", -3, { binId: "A-1" }), mv("a-red-s", 3)];
    expect(putawayQueue(ledger, L)).toEqual([{ skuId: "a-red-s", state: "ready", ownerId: "co", qty: 3 }]);
  });

  it("fully put away stock leaves nothing (netted zero dropped)", () => {
    const ledger = [mv("a-red-s", 5), mv("a-red-s", -5), mv("a-red-s", 5, { binId: "A-1" })];
    expect(putawayQueue(ledger, L)).toEqual([]);
  });

  it("keeps owners apart and ignores other locations", () => {
    const ledger = [mv("a-red-s", 2, { ownerId: "co" }), mv("a-red-s", 4, { ownerId: "partner" }), mv("a-red-s", 9, { locationId: "l2" })];
    expect(sortRows(putawayQueue(ledger, L))).toEqual([
      { skuId: "a-red-s", state: "ready", ownerId: "co", qty: 2 },
      { skuId: "a-red-s", state: "ready", ownerId: "partner", qty: 4 },
    ]);
    expect(putawayQueue(ledger, "l2")).toEqual([{ skuId: "a-red-s", state: "ready", ownerId: "co", qty: 9 }]);
    expect(putawayQueue(ledger, "nowhere")).toEqual([]);
  });

  it("lists each putaway state and excludes awaiting-inspection, reserved, on-the-way", () => {
    const ledger = ["ready", "held", "rejected", "rework", "awaiting-inspection", "reserved", "on-the-way"].map((s) => mv("a-red-s", 1, { state: s }));
    expect(putawayQueue(ledger, L).map((r) => r.state).sort()).toEqual([...PUTAWAY_STATES].sort());
  });

  it("negative no-bin balance (bad data) is not queued", () => {
    expect(putawayQueue([mv("a-red-s", -2)], L)).toEqual([]);
  });

  it("fractional residue that nets to zero is dropped", () => {
    expect(putawayQueue([mv("a-red-s", 0.1), mv("a-red-s", 0.2), mv("a-red-s", -0.3)], L)).toEqual([]);
  });

  it("keeps lots apart, each row with its lotId and a clean 3-decimal qty", () => {
    const r = putawayQueue([mv("a-red-s", 0.1, { lotId: "L1" }), mv("a-red-s", 0.2, { lotId: "L1" }), mv("a-red-s", 2, { lotId: "L2" }), mv("a-red-s", 1)], L);
    expect(sortRows(r).map((x) => [x.lotId, x.qty])).toEqual(expect.arrayContaining([["L1", 0.3], ["L2", 2], [undefined, 1]]));
    expect(r).toHaveLength(3);
    expect(r.find((x) => x.lotId === undefined)).not.toHaveProperty("lotId");
  });

  it("a lot that nets to zero is dropped while the other lot stays", () => {
    const r = putawayQueue([mv("a-red-s", 2, { lotId: "L1" }), mv("a-red-s", -2, { lotId: "L1" }), mv("a-red-s", 1, { lotId: "L2" })], L);
    expect(r).toEqual([{ skuId: "a-red-s", state: "ready", ownerId: "co", lotId: "L2", qty: 1 }]);
  });

  it("does not mutate the ledger", () => {
    const ledger = [mv("a-red-s", 2), mv("a-red-s", 3)];
    const copy = structuredClone(ledger);
    putawayQueue(ledger, L);
    expect(ledger).toEqual(copy);
  });
});

describe("suggestBins edges", () => {
  it("a bin exactly full is skipped; full minus one takes one", () => {
    const bins = [bin("A-1", "storage", { maxPieces: 5 }), bin("A-2", "storage", { maxPieces: 5 })];
    const ledger = [mv("a-red-s", 5, { binId: "A-1" }), mv("a-red-m", 4, { binId: "A-2" })];
    const r = suggestBins(L, "a-red-l", "ready", 1, bins, ledger, sc);
    expect(r).toEqual({ parts: [{ binId: "A-2", qty: 1 }], left: 0 });
  });

  it("splits across three bins: same style-colour first, then empties by code", () => {
    const bins = [bin("A-3", "storage", { maxPieces: 4 }), bin("A-1", "storage", { maxPieces: 4 }), bin("A-2", "storage", { maxPieces: 4 })];
    const ledger = [mv("a-red-s", 2, { binId: "A-3" })];
    const r = suggestBins(L, "a-red-m", "ready", 9, bins, ledger, sc);
    expect(r).toEqual({ parts: [{ binId: "A-3", qty: 2 }, { binId: "A-1", qty: 4 }, { binId: "A-2", qty: 3 }], left: 0 });
  });

  it("same style-colour, different size counts as same style-colour", () => {
    const bins = [bin("A-1"), bin("A-2")];
    const r = suggestBins(L, "a-red-xl", "ready", 3, bins, [mv("a-red-s", 1, { binId: "A-2" })], sc);
    expect(r.parts).toEqual([{ binId: "A-2", qty: 3 }]);
  });

  it("another colour of the same style is not same style-colour; an occupied foreign bin is never used", () => {
    const bins = [bin("A-1"), bin("A-2")];
    const r = suggestBins(L, "a-blue-s", "ready", 3, bins, [mv("a-red-s", 1, { binId: "A-1" })], sc);
    expect(r.parts).toEqual([{ binId: "A-2", qty: 3 }]);
  });

  it("an empty oneStyleColour bin takes any style-colour", () => {
    const r = suggestBins(L, "z-pink-s", "ready", 2, [bin("A-1", "storage", { oneStyleColour: true })], [], sc);
    expect(r).toEqual({ parts: [{ binId: "A-1", qty: 2 }], left: 0 });
  });

  it("a oneStyleColour bin holding the same style-colour is filled", () => {
    const bins = [bin("A-1", "storage", { oneStyleColour: true, maxPieces: 3 })];
    expect(suggestBins(L, "a-red-m", "ready", 2, bins, [mv("a-red-s", 1, { binId: "A-1" })], sc)).toEqual({ parts: [{ binId: "A-1", qty: 2 }], left: 0 });
  });

  it("records: a oneStyleColour bin already holding a mix (legacy) is never offered", () => {
    const bins = [bin("A-1", "storage", { oneStyleColour: true })];
    const ledger = [mv("a-red-s", 1, { binId: "A-1" }), mv("b-red-s", 1, { binId: "A-1" })];
    const r = suggestBins(L, "a-red-m", "ready", 2, bins, ledger, sc);
    expect(r).toEqual({ parts: [], left: 2, error: "No bin has room for 2 of 2 pieces." });
  });

  it("a mixed bin without the rule is still offered for a style-colour it holds", () => {
    const ledger = [mv("a-red-s", 1, { binId: "A-1" }), mv("b-red-s", 1, { binId: "A-1" })];
    expect(suggestBins(L, "a-red-m", "ready", 2, [bin("A-1")], ledger, sc).parts).toEqual([{ binId: "A-1", qty: 2 }]);
  });

  it("a bin whose maxPieces was lowered below its pieces is never offered", () => {
    const bins = [bin("A-1", "storage", { maxPieces: 3 }), bin("A-2")];
    const r = suggestBins(L, "a-red-m", "ready", 2, bins, [mv("a-red-s", 5, { binId: "A-1" })], sc);
    expect(r.parts).toEqual([{ binId: "A-2", qty: 2 }]);
    expect(r.parts.every((p) => p.qty > 0)).toBe(true);
  });

  it("maxPieces 0 bin is never offered", () => {
    const r = suggestBins(L, "a-red-m", "ready", 1, [bin("A-1", "storage", { maxPieces: 0 })], [], sc);
    expect(r).toEqual({ parts: [], left: 1, error: "No bin has room for 1 of 1 pieces." });
  });

  it("numeric code order: A-01-09 before A-01-10, A-1-9 before A-1-10", () => {
    expect(suggestBins(L, "a-red-s", "ready", 1, [bin("A-01-10"), bin("A-01-09")], [], sc).parts).toEqual([{ binId: "A-01-09", qty: 1 }]);
    expect(suggestBins(L, "a-red-s", "ready", 1, [bin("A-1-10"), bin("A-1-9")], [], sc).parts).toEqual([{ binId: "A-1-9", qty: 1 }]);
  });

  it("same-style bins also come in numeric code order", () => {
    const bins = [bin("A-10", "storage", { maxPieces: 2 }), bin("A-9", "storage", { maxPieces: 2 })];
    const ledger = [mv("a-red-s", 1, { binId: "A-10" }), mv("a-red-s", 1, { binId: "A-9" })];
    expect(suggestBins(L, "a-red-s", "ready", 2, bins, ledger, sc).parts).toEqual([{ binId: "A-9", qty: 1 }, { binId: "A-10", qty: 1 }]);
  });

  it("pieces of a same-code bin at another location do not fill this bin", () => {
    const bins = [bin("A-1", "storage", { maxPieces: 3 })];
    const ledger = [mv("b-red-s", 3, { binId: "A-1", locationId: "l2" })];
    expect(suggestBins(L, "a-red-s", "ready", 3, bins, ledger, sc)).toEqual({ parts: [{ binId: "A-1", qty: 3 }], left: 0 });
  });

  it("capacity counts pieces in every state", () => {
    const bins = [bin("A-1", "storage", { maxPieces: 6 })];
    const ledger = ["ready", "reserved", "held", "awaiting-inspection"].map((s) => mv("a-red-s", 1, { binId: "A-1", state: s }));
    expect(suggestBins(L, "a-red-s", "ready", 5, bins, ledger, sc)).toEqual({ parts: [{ binId: "A-1", qty: 2 }], left: 3, error: "No bin has room for 3 of 5 pieces." });
  });

  it("no storage zones at all -> nothing, with the sentence", () => {
    const r = suggestBins(L, "a-red-s", "ready", 4, [bin("R-1", "returns"), bin("F-1", "floor")], [], sc);
    expect(r).toEqual({ parts: [], left: 4, error: "No bin has room for 4 of 4 pieces." });
  });

  it("no bins at all -> nothing, with the sentence", () => {
    expect(suggestBins(L, "a-red-s", "held", 1, [], [], sc)).toEqual({ parts: [], left: 1, error: "No bin has room for 1 of 1 pieces." });
  });

  it.each(["held", "rejected", "rework"] as const)("%s never goes to storage", (state) => {
    expect(suggestBins(L, "a-red-s", state, 1, [bin("A-1")], [], sc).parts).toEqual([]);
  });

  it("ready never goes to returns", () => {
    expect(suggestBins(L, "a-red-s", "ready", 1, [bin("R-1", "returns")], [], sc).parts).toEqual([]);
  });

  const WHOLE = "Quantity must be a whole number of pieces above zero.";
  it.each([0, -3, -0.5, 2.5, 0.001, Number.NaN, Number.POSITIVE_INFINITY])("qty %s is refused with a sentence, no parts, no throw", (q) => {
    const r = suggestBins(L, "a-red-s", "ready", q, [bin("A-1"), bin("A-2")], [], sc);
    expect(r.parts).toEqual([]);
    expect(r.error).toBe(WHOLE);
  });

  it("qty 1 (smallest whole) is accepted", () => {
    expect(suggestBins(L, "a-red-s", "ready", 1, [bin("A-1")], [], sc)).toEqual({ parts: [{ binId: "A-1", qty: 1 }], left: 0 });
  });

  it("bins at another place are ignored, even with the same code", () => {
    const bins = [bin("A-0", "storage", { locationId: "l2" }), bin("A-1", "storage", { locationId: "l2" }), bin("A-1", "storage", { maxPieces: 2 })];
    const r = suggestBins(L, "a-red-s", "ready", 3, bins, [], sc);
    expect(r).toEqual({ parts: [{ binId: "A-1", qty: 2 }], left: 1, error: "No bin has room for 1 of 3 pieces." });
  });

  it("a location with no bins of its own gets nothing", () => {
    expect(suggestBins("l9", "a-red-s", "ready", 1, [bin("A-1")], [], sc).parts).toEqual([]);
  });

  it("an unknown SKU (styleColourOf -> undefined) is not matched with another unknown SKU in a oneStyleColour bin", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : (undefined as unknown as string));
    const bins = [bin("A-1", "storage", { oneStyleColour: true })];
    const r = suggestBins(L, "x-1", "ready", 1, bins, [mv("y-9", 1, { binId: "A-1" })], known);
    expect(r.parts).toEqual([]);
  });

  it("an unknown SKU still gets an empty bin", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : (undefined as unknown as string));
    const r = suggestBins(L, "x-1", "ready", 1, [bin("A-1", "storage", { oneStyleColour: true }), bin("A-2")], [mv("a-red-s", 1, { binId: "A-1" })], known);
    expect(r.parts).toEqual([{ binId: "A-2", qty: 1 }]);
  });

  it("an unknown style-colour never groups, not even with the same unknown SKU", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : undefined);
    const r = suggestBins(L, "x-1", "ready", 1, [bin("A-1"), bin("A-2")], [mv("x-1", 1, { binId: "A-1" })], known);
    expect(r.parts).toEqual([{ binId: "A-2", qty: 1 }]);
  });

  it("does not mutate bins or ledger", () => {
    const bins = [bin("A-2"), bin("A-1", "storage", { maxPieces: 1 })];
    const ledger = [mv("a-red-s", 1, { binId: "A-2" })];
    const [b0, l0] = [structuredClone(bins), structuredClone(ledger)];
    suggestBins(L, "a-red-s", "ready", 3, bins, ledger, sc);
    expect([bins, ledger]).toEqual([b0, l0]);
  });
});

describe("planPutaway edges", () => {
  const line = (state: string, qty = 2, skuId = "a-red-s", ownerId = "co") => ({ skuId, state: state as never, ownerId, qty });
  const bins = [bin("A-1", "storage", { maxPieces: 5 }), bin("A-2", "storage", { maxPieces: 5, oneStyleColour: true }), bin("R-1", "returns")];
  const base = { locationId: L, toBin: "A-1", bins, ledger: [] as ReturnType<typeof mv>[], styleColourOf: sc };
  const run = (x: object) => planPutaway({ ...base, lines: [line("ready")], ...x } as never, me, AT, "p");
  const err = (x: object) => {
    const r = run(x);
    return r.ok ? "" : r.error;
  };

  it("empty toBin -> Choose both bins.", () => expect(err({ toBin: "" })).toBe("Choose both bins."));
  it("no lines -> Add at least one line.", () => expect(err({ lines: [] })).toBe("Add at least one line."));
  it("qty 0 line refused", () => expect(err({ lines: [line("ready", 0)] })).toBe("Every line needs a quantity above zero."));

  it("a bin with that code at another place is refused", () => {
    const r = err({ toBin: "B-9", bins: [...bins, bin("B-9", "storage", { locationId: "l2" })] });
    expect(r).toBe("Choose bins that belong to this place.");
  });

  it("a same-code bin elsewhere does not lend its rules: this place's bin decides", () => {
    const two = [bin("A-1", "storage", { locationId: "l2", maxPieces: 0 }), bin("A-1", "storage", { maxPieces: 5 })];
    expect(err({ bins: two })).toBe("");
    const swap = [bin("A-1", "returns", { locationId: "l2" }), bin("A-1", "storage")];
    expect(err({ bins: swap })).toBe("");
  });

  it("wrong zone: ready into returns / held into storage", () => {
    expect(err({ toBin: "R-1" })).toBe("This bin is in the wrong zone: ready stock goes to a storage zone.");
    expect(err({ lines: [line("held")] })).toBe("This bin is in the wrong zone: held, rejected and rework stock go to the returns zone.");
    expect(err({ lines: [line("rework")], toBin: "R-1" })).toBe("");
    expect(err({ lines: [line("rejected")], toBin: "R-1" })).toBe("");
  });

  it("mixed ready + held lines into one bin are refused as wrong zone", () => {
    expect(err({ lines: [line("ready"), line("held")] })).toMatch(/^This bin is in the wrong zone/);
    expect(err({ lines: [line("ready"), line("held")], toBin: "R-1" })).toMatch(/^This bin is in the wrong zone/);
  });

  it("exactly fills the bin; one more is refused", () => {
    const ledger = [mv("a-red-m", 3, { binId: "A-1" })];
    expect(err({ ledger, lines: [line("ready", 2)] })).toBe("");
    expect(err({ ledger, lines: [line("ready", 3)] })).toBe("Bin A-1 has room for 2 more pieces, not 3.");
  });

  it("partial over capacity on one line is refused whole", () => {
    expect(err({ lines: [line("ready", 7)] })).toBe("Bin A-1 has room for 5 more pieces, not 7.");
  });

  it("several lines that fit alone but not together are refused", () => {
    const lines = [line("ready", 3, "a-red-s"), line("ready", 3, "a-red-m")];
    expect(lines.every((l) => err({ lines: [l] }) === "")).toBe(true);
    expect(err({ lines })).toBe("Bin A-1 has room for 5 more pieces, not 6.");
  });

  it("an over-capacity bin (maxPieces lowered) says room for 0", () => {
    expect(err({ ledger: [mv("a-red-s", 8, { binId: "A-1" })], lines: [line("ready", 1)] })).toBe("Bin A-1 has room for 0 more pieces, not 1.");
  });

  it("capacity counts pieces of every state in the bin", () => {
    const ledger = [mv("a-red-s", 2, { binId: "A-1", state: "reserved" }), mv("a-red-s", 2, { binId: "A-1", state: "held" })];
    expect(err({ ledger, lines: [line("ready", 2)] })).toBe("Bin A-1 has room for 1 more pieces, not 2.");
  });

  it("a bin with no maxPieces is unlimited", () => {
    expect(err({ toBin: "R-1", lines: [line("held", 100000)] })).toBe("");
  });

  it("foreign style-colour into a oneStyleColour bin is refused; same style other size is fine", () => {
    const ledger = [mv("a-red-s", 1, { binId: "A-2" })];
    expect(err({ toBin: "A-2", ledger, lines: [line("ready", 1, "b-red-s")] })).toBe("Bin A-2 holds one style and colour only.");
    expect(err({ toBin: "A-2", ledger, lines: [line("ready", 1, "a-red-xl")] })).toBe("");
  });

  it("an empty oneStyleColour bin refuses two style-colours in one putaway", () => {
    expect(err({ toBin: "A-2", lines: [line("ready", 1, "a-red-s"), line("ready", 1, "b-red-s")] })).toBe("Bin A-2 holds one style and colour only.");
  });

  it("records: a legacy mixed oneStyleColour bin refuses even a style it holds", () => {
    const ledger = [mv("a-red-s", 1, { binId: "A-2" }), mv("b-red-s", 1, { binId: "A-2" })];
    expect(err({ toBin: "A-2", ledger, lines: [line("ready", 1, "a-red-m")] })).toBe("Bin A-2 holds one style and colour only.");
  });

  it("two unknown SKUs (styleColourOf -> undefined) are not treated as one style-colour", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : (undefined as unknown as string));
    const ledger = [mv("y-9", 1, { binId: "A-2" })];
    expect(err({ toBin: "A-2", ledger, styleColourOf: known, lines: [line("ready", 1, "x-1")] })).toBe("We can't tell this item's style and colour.");
  });

  it("an unknown style-colour goes into an empty oneStyleColour bin alone, or with more of the same SKU", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : undefined);
    expect(err({ toBin: "A-2", styleColourOf: known, lines: [line("ready", 1, "x-1")] })).toBe("");
    expect(err({ toBin: "A-2", styleColourOf: known, ledger: [mv("x-1", 1, { binId: "A-2" })], lines: [line("ready", 1, "x-1")] })).toBe("");
  });

  it("an unknown style-colour cannot join a known one in a oneStyleColour bin, either way round", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : undefined);
    const msg = "We can't tell this item's style and colour.";
    expect(err({ toBin: "A-2", styleColourOf: known, ledger: [mv("a-red-s", 1, { binId: "A-2" })], lines: [line("ready", 1, "x-1")] })).toBe(msg);
    expect(err({ toBin: "A-2", styleColourOf: known, ledger: [mv("x-1", 1, { binId: "A-2" })], lines: [line("ready", 1, "a-red-s")] })).toBe(msg);
    expect(err({ toBin: "A-2", styleColourOf: known, lines: [line("ready", 1, "x-1"), line("ready", 1, "a-red-s")] })).toBe(msg);
  });

  it("an unknown style-colour into a bin without the rule is fine", () => {
    const known = (s: string) => (s.startsWith("a-") ? sc(s) : undefined);
    expect(err({ styleColourOf: known, ledger: [mv("a-red-s", 1, { binId: "A-1" })], lines: [line("ready", 1, "x-1")] })).toBe("");
  });

  it.each([1.5, 0.001, Number.NaN, -1])("a line of qty %s is refused with a sentence, never a throw", (q) => {
    expect(() => err({ lines: [line("ready", q)] })).not.toThrow();
    expect(err({ lines: [line("ready", q)] })).toMatch(/^Every line needs a (whole number of pieces|quantity above zero)\.$/);
  });

  it("reserved and on-the-way lines are refused by planBinMove", () => {
    expect(err({ lines: [line("ready"), line("reserved")] })).toBe("Reserved stock is tied to its order or transfer, so it cannot move between bins.");
    expect(err({ lines: [line("on-the-way")] })).toBe("Stock on the way is not in a bin yet, so it cannot be moved.");
  });

  it("a user without stock.move is refused first", () => {
    const r = planPutaway({ ...base, lines: [line("ready")] }, { name: "f", role: "finance" as never }, AT, "p");
    expect(r).toEqual({ ok: false, error: "You cannot move stock between bins." });
  });

  it("a store at another place is refused", () => {
    const r = planPutaway({ ...base, lines: [line("ready")] }, { name: "s", role: "store", locationId: "l2" }, AT, "p");
    expect(r).toEqual({ ok: false, error: "A store moves stock only at its own place." });
  });

  it("movements are paired no-bin -> bin, net zero, keep owner and state, one refId", () => {
    const lines = [line("ready", 2, "a-red-s", "co"), line("ready", 1, "a-red-m", "partner")];
    const r = run({ lines });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.movements).toHaveLength(4);
    expect(r.movements.reduce((n, m) => n + m.qty, 0)).toBe(0);
    for (let k = 0; k < r.movements.length; k += 2) {
      const [out, inn] = [r.movements[k]!, r.movements[k + 1]!];
      expect(out.binId).toBeUndefined();
      expect(inn.binId).toBe("A-1");
      expect([out.skuId, out.ownerId, out.state, out.locationId]).toEqual([inn.skuId, inn.ownerId, inn.state, inn.locationId]);
      expect(out.qty).toBe(-inn.qty);
    }
    expect(new Set(r.movements.map((m) => `${m.kind}|${m.refType}|${m.refId}|${m.by}|${m.at}`))).toEqual(new Set([`bin-move|bin-move|p|w|${AT}`]));
  });

  it("the plan leaves a valid ledger when the queued stock is there", () => {
    const ledger = [mv("a-red-s", 2), mv("a-red-m", 1, { ownerId: "partner" })];
    const existing = ledger.map(full);
    const queue = putawayQueue(ledger, L);
    const r = run({ ledger, lines: queue });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(validateMovementBatch(existing, r.movements)).toEqual([]);
      expect(putawayQueue([...ledger, ...r.movements], L)).toEqual([]);
    }
  });

  it("the plan for more than the queued stock is caught by the ledger", () => {
    const ledger = [mv("a-red-s", 1)];
    const r = run({ ledger, lines: [line("ready", 2)] });
    expect(r.ok && validateMovementBatch(ledger.map(full), r.movements).length).toBe(1);
  });

  it("keeps the lot: putting away a lotted queue row leaves a valid ledger", () => {
    const ledger = [mv("a-red-s", 2, { lotId: "LOT-1" })];
    const queue = putawayQueue(ledger, L);
    expect(queue).toEqual([{ skuId: "a-red-s", state: "ready", ownerId: "co", lotId: "LOT-1", qty: 2 }]);
    const r = run({ ledger, lines: queue });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.movements.map((m) => [m.binId, m.lotId, m.qty])).toEqual([[undefined, "LOT-1", -2], ["A-1", "LOT-1", 2]]);
    expect(validateMovementBatch(ledger.map(full), r.movements)).toEqual([]);
    expect(putawayQueue([...ledger, ...r.movements], L)).toEqual([]);
  });

  it("two lots of one SKU put away together keep their own lot on each pair", () => {
    const ledger = [mv("a-red-s", 1, { lotId: "LOT-1" }), mv("a-red-s", 2, { lotId: "LOT-2" }), mv("a-red-s", 1)];
    const r = run({ ledger, lines: putawayQueue(ledger, L) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.movements.every((m) => !("lotId" in m) || m.lotId)).toBe(true);
    expect(validateMovementBatch(ledger.map(full), r.movements)).toEqual([]);
    expect(putawayQueue([...ledger, ...r.movements], L)).toEqual([]);
  });

  it("a line with the wrong lot is caught by the ledger", () => {
    const ledger = [mv("a-red-s", 2, { lotId: "LOT-1" })];
    const r = run({ ledger, lines: [{ ...line("ready", 2), lotId: "LOT-9" }] });
    expect(r.ok && validateMovementBatch(ledger.map(full), r.movements).length).toBe(1);
  });

  it("does not mutate its input", () => {
    const input = { ...base, ledger: [mv("a-red-m", 1, { binId: "A-1" })], lines: [line("ready", 2)] };
    const copy = structuredClone({ ...input, styleColourOf: undefined });
    planPutaway(input, me, AT, "p");
    planPutaway({ ...input, toBin: "R-1" }, me, AT, "p");
    expect({ ...input, styleColourOf: undefined }).toEqual(copy);
  });
});
