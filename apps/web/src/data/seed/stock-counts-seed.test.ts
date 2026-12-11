import { AdjustmentSchema, adjustmentProblems } from "@enzi/domain/stock/adjustment";
import { CountSchema, differencePieces, isComplete, snapshot } from "@enzi/domain/stock/count";
import { MovementSchema, balances, validateMovementBatch } from "@enzi/domain/stock/ledger";
import { describe, expect, it } from "vitest";
import locations from "./locations.json";
import adjustments from "./stock/adjustments.json";
import counts from "./stock/counts.json";
import movements from "./stock/movements.json";

const stamp = { createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" };
const ledger = movements.map((m) => MovementSchema.parse({ ...m, ...stamp }));
const cs = counts.map((c) => CountSchema.parse({ ...c, ...stamp }));

describe("adjustments seed", () => {
  const rows = adjustments.map((a) => AdjustmentSchema.parse({ ...a, ...stamp }));
  it("has two valid, numbered adjustments at real places", () => {
    expect(rows.map((a) => a.number)).toEqual(["ADJ-000001", "ADJ-000002"]);
    for (const a of rows) {
      expect(adjustmentProblems(a)).toEqual([]);
      for (const l of a.lines) expect(locations.map((x) => x.id)).toContain(l.locationId);
    }
  });
  it("would be accepted by the ledger guard", () => {
    for (const a of rows) {
      const batch = a.lines.map((l) => ({ ...l, at: a.at, kind: "adjustment" as const, by: a.by }));
      expect(validateMovementBatch(ledger, batch)).toEqual([]);
    }
    expect(balances(ledger).filter((r) => r.negative)).toEqual([]);
  });
});

describe("counts seed", () => {
  it("has the planned Bandra section count, a submitted one with a difference and an approved one", () => {
    expect(cs.map((c) => [c.number, c.status])).toEqual([["CNT-000001", "planned"], ["CNT-000002", "submitted"], ["CNT-000003", "approved"]]);
    expect(cs[0]).toMatchObject({ type: "section", locationId: "loc-store-bandra", lines: [] });
    expect(differencePieces(cs[1].lines)).toBeGreaterThan(0);
    expect(isComplete(cs[1])).toBe(true);
  });
  it("freezes expected quantities that match the ledger at that time", () => {
    for (const c of cs.slice(1)) {
      const s = snapshot({ locationId: c.locationId, zones: c.zones, bins: c.bins, lines: [] }, ledger, c.frozenAt!);
      expect(s.lines.map(({ skuId, ownerId, expected }) => [skuId, ownerId, expected])).toEqual(c.lines.map(({ skuId, ownerId, expected }) => [skuId, ownerId, expected]));
    }
  });
});
