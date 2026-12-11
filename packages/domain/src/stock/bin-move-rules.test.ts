import { describe, expect, it } from "vitest";
import { binMove } from "./ledger";
import { planBinMove } from "./bin-move";

const AT = "2026-01-01T00:00:00.000Z";
const me = { name: "w", role: "warehouse" as const };
const input = (state: "ready" | "reserved" | "on-the-way") => ({ locationId: "l1", fromBin: "A-01", toBin: "B-02", lines: [{ skuId: "s1", state, ownerId: "co", qty: 2 }] });

describe("binMove from no bin", () => {
  const base = { skuId: "s1", locationId: "l1", toBin: "B-02", state: "ready" as const, ownerId: "co", qty: 3, at: AT, by: "x", refId: "r" };
  it("pairs a no-bin leg with a bin leg", () => {
    const [a, b] = binMove(base);
    expect(a.binId).toBeUndefined();
    expect([b.binId, a.qty, b.qty]).toEqual(["B-02", -3, 3]);
  });
  it("still refuses qty zero and the same bin", () => {
    expect(() => binMove({ ...base, qty: 0 })).toThrow();
    expect(() => binMove({ ...base, fromBin: "B-02" })).toThrow("Nothing to change.");
  });
});

describe("planBinMove state rules", () => {
  it("allows ready stock", () => expect(planBinMove(input("ready"), me, AT, "x").ok).toBe(true));
  it("refuses reserved stock", () => {
    expect(planBinMove(input("reserved"), me, AT, "x")).toEqual({ ok: false, error: "Reserved stock is tied to its order or transfer, so it cannot move between bins." });
  });
  it("refuses on-the-way stock", () => {
    expect(planBinMove(input("on-the-way"), me, AT, "x")).toEqual({ ok: false, error: "Stock on the way is not in a bin yet, so it cannot be moved." });
  });
});
