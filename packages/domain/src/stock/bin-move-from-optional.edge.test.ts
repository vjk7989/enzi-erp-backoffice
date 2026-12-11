import { describe, expect, it } from "vitest";
import { planBinMove } from "./bin-move";

const AT = "2026-01-01T00:00:00.000Z";
const me = { name: "w", role: "warehouse" as const };
const line = { skuId: "s1", state: "ready" as const, ownerId: "co", qty: 2 };
const err = (x: object) => {
  const r = planBinMove({ locationId: "l1", toBin: "B-02", lines: [line], ...x } as never, me, AT, "r");
  return r.ok ? "" : r.error;
};

describe("planBinMove with an optional fromBin (S4.1.4)", () => {
  it("omitted fromBin plans a no-bin -> bin pair", () => {
    const r = planBinMove({ locationId: "l1", toBin: "B-02", lines: [line] }, me, AT, "r");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.movements.map((m) => [m.binId, m.qty])).toEqual([[undefined, -2], ["B-02", 2]]);
      expect("binId" in r.movements[0]!).toBe(false);
    }
  });
  it("explicit undefined fromBin behaves like omitted", () => expect(err({ fromBin: undefined })).toBe(""));
  it("an empty fromBin string is still refused", () => expect(err({ fromBin: "" })).toBe("Choose both bins."));
  it("an empty toBin is refused with or without fromBin", () => {
    expect(err({ toBin: "" })).toBe("Choose both bins.");
    expect(err({ fromBin: "A-01", toBin: "" })).toBe("Choose both bins.");
  });
  it("placeBins checks only toBin when fromBin is omitted", () => {
    expect(err({ placeBins: ["B-02"] })).toBe("");
    expect(err({ placeBins: ["A-01"] })).toBe("Choose bins that belong to this place.");
    expect(err({ placeBins: [] })).toBe("Choose bins that belong to this place.");
  });
  it("placeBins still checks a given fromBin", () => {
    expect(err({ fromBin: "Z-9", placeBins: ["B-02"] })).toBe("Choose bins that belong to this place.");
    expect(err({ fromBin: "A-01", placeBins: ["A-01", "B-02"] })).toBe("");
  });
  it("reserved and on-the-way stock are refused from no bin too", () => {
    expect(err({ lines: [{ ...line, state: "reserved" }] })).toMatch(/^Reserved stock/);
    expect(err({ lines: [{ ...line, state: "on-the-way" }] })).toMatch(/^Stock on the way/);
  });
  it("a store still cannot put away held stock", () => {
    const store = { name: "s", role: "store" as const, locationId: "l1" };
    const r = planBinMove({ locationId: "l1", toBin: "B-02", lines: [{ ...line, state: "held" }] }, store, AT, "r");
    expect(r).toEqual({ ok: false, error: "A store cannot move held or rejected stock." });
  });
  it("a fractional line is refused, a whole one carries its lot on both legs", () => {
    expect(err({ lines: [{ ...line, qty: 1.5 }] })).toBe("Every line needs a whole number of pieces.");
    const r = planBinMove({ locationId: "l1", toBin: "B-02", lines: [{ ...line, lotId: "LOT-1" }] }, me, AT, "r");
    expect(r.ok && r.movements.map((m) => m.lotId)).toEqual(["LOT-1", "LOT-1"]);
  });
});
