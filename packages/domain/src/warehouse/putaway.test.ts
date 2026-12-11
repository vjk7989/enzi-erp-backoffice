import { describe, expect, it } from "vitest";
import { planPutaway, putawayQueue, suggestBins, type PutawayBin } from "./putaway";

const L = "l1";
const mv = (skuId: string, qty: number, o: { binId?: string; state?: string; ownerId?: string } = {}) =>
  ({ skuId, locationId: L, qty, state: (o.state ?? "ready") as never, ownerId: o.ownerId ?? "co", ...(o.binId ? { binId: o.binId } : {}) });
const sc = (s: string) => s.split("-")[0];
const bin = (code: string, zoneKind: "storage" | "returns" = "storage", x: Partial<PutawayBin> = {}): PutawayBin => ({ code, locationId: L, zoneKind, ...x });
const me = { name: "w", role: "warehouse" as const };
const AT = "2026-01-01T00:00:00.000Z";

describe("putawayQueue", () => {
  it("lists unbinned ready/held/rejected/rework only, per sku x state x owner", () => {
    const ledger = [
      mv("a-s", 5), mv("a-s", 3), mv("a-s", 2, { state: "held" }), mv("a-m", 4, { binId: "A-1" }),
      mv("a-l", 1, { state: "reserved" }), mv("a-l", 1, { state: "awaiting-inspection" }), mv("a-l", 1, { state: "on-the-way" }),
      mv("a-x", 3), mv("a-x", -3),
      { ...mv("a-s", 9), locationId: "other" },
    ];
    expect(putawayQueue(ledger, L)).toEqual([
      { skuId: "a-s", state: "ready", ownerId: "co", qty: 8 },
      { skuId: "a-s", state: "held", ownerId: "co", qty: 2 },
    ]);
  });
});

describe("suggestBins", () => {
  it("same style-colour with room first, then first empty bin by numeric code", () => {
    const bins = [bin("A-10", "storage"), bin("A-2", "storage"), bin("A-3", "storage", { maxPieces: 10 })];
    const ledger = [mv("a-s", 6, { binId: "A-3" }), mv("b-s", 1, { binId: "A-10" })];
    const r = suggestBins(L, "a-m", "ready", 7, bins, ledger, sc);
    expect(r).toEqual({ parts: [{ binId: "A-3", qty: 4 }, { binId: "A-2", qty: 3 }], left: 0 });
  });
  it("uses the returns zone for held, rejected and rework", () => {
    const bins = [bin("A-1"), bin("R-1", "returns")];
    expect(suggestBins(L, "a-s", "rework", 2, bins, [], sc).parts).toEqual([{ binId: "R-1", qty: 2 }]);
  });
  it("never puts a different style-colour in a oneStyleColour bin", () => {
    const bins = [bin("A-1", "storage", { oneStyleColour: true })];
    const r = suggestBins(L, "a-s", "ready", 2, bins, [mv("b-s", 1, { binId: "A-1" })], sc);
    expect(r.parts).toEqual([]);
    expect(r.left).toBe(2);
  });
  it("says so for the remainder instead of a silent partial", () => {
    const r = suggestBins(L, "a-s", "ready", 10, [bin("A-1", "storage", { maxPieces: 4 })], [], sc);
    expect(r.parts).toEqual([{ binId: "A-1", qty: 4 }]);
    expect([r.left, r.error]).toEqual([6, "No bin has room for 6 of 10 pieces."]);
  });
});

describe("planPutaway", () => {
  const line = (state: string, qty = 2, skuId = "a-s") => ({ skuId, state: state as never, ownerId: "co", qty });
  const base = { locationId: L, toBin: "A-1", bins: [bin("A-1", "storage", { maxPieces: 5 }), bin("R-1", "returns")], ledger: [mv("a-m", 2, { binId: "A-1" })], styleColourOf: sc };
  it("writes paired moves from no bin into the bin", () => {
    const r = planPutaway({ ...base, lines: [line("ready")] }, me, AT, "p1");
    expect(r.ok && r.movements.map((m) => [m.binId, m.qty])).toEqual([[undefined, -2], ["A-1", 2]]);
  });
  it("refuses wrong zone, over capacity, foreign style, reserved, on-the-way", () => {
    const err = (x: object) => { const r = planPutaway({ ...base, ...x } as never, me, AT, "p"); return r.ok ? "" : r.error; };
    expect(err({ lines: [line("held")] })).toMatch(/wrong zone/);
    expect(err({ lines: [line("ready", 4)] })).toBe("Bin A-1 has room for 3 more pieces, not 4.");
    expect(err({ lines: [line("ready", 2, "b-s")], bins: [bin("A-1", "storage", { oneStyleColour: true })] , toBin: "A-1" })).toBe("Bin A-1 holds one style and colour only.");
    expect(err({ lines: [line("reserved")] })).toMatch(/Reserved/);
    expect(err({ lines: [line("on-the-way")] })).toMatch(/on the way/);
    expect(err({ lines: [line("ready")], toBin: "Z-9" })).toBe("Choose bins that belong to this place.");
  });
});
