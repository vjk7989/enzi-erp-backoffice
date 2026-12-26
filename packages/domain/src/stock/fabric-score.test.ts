import { afterEach, describe, expect, it } from "vitest";

import { setPolicySource } from "../policy";
import { fabricScore, overFabricLimit } from "./fabric-score";
import { receiptMovements } from "./receipt-stock";
import { recordRollCheck, rollDecision } from "./roll";

afterEach(() => setPolicySource(() => ({})));

describe("fabricScore", () => {
  it("is points per 100 square metres", () => {
    expect(fabricScore(72, 100, 150)).toEqual({ score: 48 });
    expect(fabricScore(60, 100, 150)).toEqual({ score: 40 });
    expect(fabricScore(0, 100, 150)).toEqual({ score: 0 });
  });

  it("asks for each missing, zero or negative number", () => {
    const wrong: [number, number, number][] = [[-1, 100, 150], [NaN, 100, 150], [1, 0, 150], [1, 100, -5]];
    for (const bad of wrong) expect(fabricScore(...bad)).toHaveProperty("error");
  });

  it("is over only above the policy limit", () => {
    expect(overFabricLimit({ score: 40 })).toBe(false);
    expect(overFabricLimit({ score: 40.01 })).toBe(true);
    expect(overFabricLimit(undefined)).toBe(false);
    setPolicySource(() => ({ "quality.fabricPointsLimit": 50 }));
    expect(overFabricLimit({ score: 48 })).toBe(false);
  });
});

describe("a checked roll", () => {
  const qc = { role: "qc" as const, name: "Meera" };
  const row = { code: "GRN-1-01", materialId: "m1", receiptId: "r1", locationId: "l1" };
  const receipt = {
    id: "r1",
    number: "GRN-1",
    status: "posted" as const,
    poId: "po1",
    locationId: "l1",
    receivedOn: "2026-12-26",
    lines: [{ poLineId: "p1", materialId: "m1", uom: "m" as const, qty: 100, qc: "awaiting-inspection" as const, rolls: [{ qty: 100, dyeLot: "D" }] }],
  };
  const ledger = receiptMovements(receipt as never, "co", [{ id: "m1", kind: "fabric" }] as never, "T", "2026-12-26T09:00:00.000Z").map((x, i) => ({ ...x, id: `mv${i}` })) as never;

  it("gets the check on its receipt line, by someone who may decide it", () => {
    const lines = recordRollCheck(receipt, row.code, { points: 72, lengthM: 100, widthCm: 150 }, qc, "t", ledger);
    expect(lines[0]!.rolls![0]!.check).toEqual({ points: 72, lengthM: 100, widthCm: 150, score: 48, at: "t", by: "Meera" });
    expect(() => recordRollCheck(receipt, row.code, { points: 1, lengthM: 1, widthCm: 1 }, { role: "warehouse", name: "R" }, "t", ledger)).toThrow(/Only quality control/);
    expect(() => recordRollCheck(receipt, row.code, { points: 1, lengthM: 1, widthCm: 1 }, qc, "t", [])).toThrow(/already decided/);
  });

  it("over the limit passes only with a note, which the ledger keeps", () => {
    const over = { ...row, check: { points: 72, lengthM: 100, widthCm: 150, score: 48, at: "t", by: "Meera" } };
    expect(() => rollDecision(over, "ready", qc, "t", ledger, { note: " " })).toThrow("Roll GRN-1-01 scores 48.00, over the limit. Add a note to pass it.");
    expect(rollDecision(over, "ready", qc, "t", ledger, { note: "Used for linings" }).map((x) => x.reason)).toEqual(["Used for linings", "Used for linings"]);
    expect(rollDecision(row, "ready", qc, "t", ledger, { note: "x" }).map((x) => x.reason)).toEqual([undefined, undefined]);
  });
});
