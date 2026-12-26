// E32.4 edge cases: the 4-point score (R4), the note on a pass over the limit (R5) and where the check is stored.
import { afterEach, describe, expect, it } from "vitest";
import { setPolicySource } from "../policy";
import type { Actor } from "../procurement/purchase-order";
import { ReceiptSchema, type Receipt, type ReceiptLine, type RollCheck } from "../procurement/receipt";
import { fabricScore, overFabricLimit } from "./fabric-score";
import { validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { receiptMovements } from "./receipt-stock";
import { recordRollCheck, rollDecision, rollRows } from "./roll";

const AT = "2026-12-26T09:00:00.000Z";
const LATER = "2026-12-26T10:00:00.000Z";
const by = (role: Actor["role"], name = "Meera Iyer"): Actor => ({ id: "u", name, role });
const limit = (value: number) => setPolicySource(() => ({ "quality.fabricPointsLimit": value }));
const line = (materialId: string, uom: ReceiptLine["uom"], rolls?: number[]): ReceiptLine => ({
  poLineId: `pl-${materialId}`,
  materialId,
  uom,
  qty: rolls?.reduce((a, b) => a + b, 0) ?? 500,
  qc: "awaiting-inspection",
  ...(rolls ? { rolls: rolls.map((qty, i) => ({ qty, dyeLot: `DL-${i}` })) } : {}),
});
/** Rolls 01 and 02 on the first line, none on the buttons, 03 and 04 on the rib. */
const receipt = (over: Partial<Receipt> = {}): Receipt => ({
  id: "rcp-1", createdAt: AT, updatedAt: AT, number: "GRN-1", status: "posted", poId: "po-1", locationId: "l", receivedOn: "2026-12-26", receivedBy: "x", notes: "", history: [],
  lines: [line("jersey", "m", [100, 100]), line("button", "pcs"), line("rib", "kg", [20, 25])],
  ...over,
});
const kinds = [{ id: "jersey", name: "J", kind: "fabric" as const }, { id: "rib", name: "R", kind: "fabric" as const }, { id: "button", name: "B", kind: "trim" as const }];
let n = 0;
const stored = (batch: readonly NewMovement[]): Movement[] => batch.map((m) => ({ ...m, id: `m${n++}`, createdAt: m.at, updatedAt: m.at }));
const arrived = stored(receiptMovements(receipt(), "co", kinds, "x", AT));
const row = (code: string, materialId: string, check?: RollCheck) => ({ code, materialId, receiptId: "rcp-1", locationId: "l", check });
const ROLL = row("GRN-1-01", "jersey");
const decide = (to: "ready" | "held" | "rejected", ledger: Movement[] = arrived) => [...ledger, ...stored(rollDecision(ROLL, to, by("qc"), AT, ledger, { defectTypeId: "def-stain", note: "oil" }))];
const checkOf = (points: number): RollCheck => {
  const result = fabricScore(points, 100, 150);
  if ("error" in result) throw new Error(result.error);
  return { points, lengthM: 100, widthCm: 150, score: result.score, at: AT, by: "Meera Iyer" };
};
const INPUT = { points: 72, lengthM: 100, widthCm: 150 };

afterEach(() => setPolicySource(() => ({})));

describe("edge: the score", () => {
  it("gives both spec examples exactly, and rounds to 2 decimals on either side of the limit", () => {
    const cases: [points: number, score: number, over: boolean][] = [
      [72, 48, true],
      [60, 40, false],
      [59.99, 39.99, false],
      [60.007, 40, false], // 40.0046…
      [60.0075, 40.01, true], // 40.005 rounds up
      [60.015, 40.01, true],
      [0, 0, false],
    ];
    for (const [points, score, over] of cases) {
      expect(fabricScore(points, 100, 150), `${points}`).toEqual({ score });
      expect(overFabricLimit(checkOf(points)), `${points}`).toBe(over);
    }
  });

  it("names the number that is missing, zero, negative or endless", () => {
    for (const bad of [NaN, -0.01, Infinity]) expect(fabricScore(bad, 100, 150), `points ${bad}`).toEqual({ error: "Enter the points, 0 or more." });
    for (const bad of [NaN, 0, -1, Infinity]) {
      expect(fabricScore(5, bad, 150), `length ${bad}`).toEqual({ error: "Enter a length above 0." });
      expect(fabricScore(5, 100, bad), `width ${bad}`).toEqual({ error: "Enter a width above 0." });
    }
  });
});

describe("edge: recording a check", () => {
  it("is for quality and the founder, on a roll that waits or is on hold", () => {
    const save = (user: Actor, ledger: Movement[], code = ROLL.code, r = receipt()) => () => recordRollCheck(r, code, INPUT, user, AT, ledger);
    for (const role of ["qc", "founder"] as const) for (const ledger of [arrived, decide("held")]) expect(save(by(role), ledger)()[0]!.rolls![0]!.check?.score).toBe(48);
    for (const role of ["warehouse", "sourcing", "auditor"] as const) expect(save(by(role), arrived), role).toThrow("Only quality control or the founder can record a fabric check.");
    for (const to of ["ready", "rejected"] as const) expect(save(by("qc"), decide(to)), to).toThrow("Roll GRN-1-01 is already decided.");
    expect(save(by("qc"), arrived, "GRN-1-05")).toThrow("Roll GRN-1-05 is no longer there.");
    expect(save(by("qc"), arrived, ROLL.code, receipt({ status: "draft" }))).toThrow("Roll GRN-1-01 is no longer there.");
    expect(() => recordRollCheck(receipt(), ROLL.code, { ...INPUT, widthCm: 0 }, by("qc"), AT, arrived)).toThrow("Enter a width above 0.");
  });

  it("lands on the right roll across several lines, leaves the rest alone, and a second check replaces the first", () => {
    const before = receipt();
    const first = recordRollCheck(before, "GRN-1-03", INPUT, by("qc"), AT, arrived);
    expect(before).toEqual(receipt()); // the receipt handed in is not touched
    const expected = receipt().lines;
    expected[2]!.rolls![0]!.check = checkOf(72);
    expect(first).toEqual(expected);

    const second = recordRollCheck({ ...before, lines: first }, "GRN-1-03", { points: 0, lengthM: 80, widthCm: 160 }, by("founder", "Sujith"), LATER, arrived);
    expected[2]!.rolls![0]!.check = { points: 0, lengthM: 80, widthCm: 160, score: 0, at: LATER, by: "Sujith" };
    expect(second).toEqual(expected);
    const kept = ReceiptSchema.parse(receipt({ lines: second })); // survives being stored
    expect(rollRows({ receipts: [kept], pos: [], ledger: arrived }).map((r) => [r.code, r.check?.score])).toEqual([["GRN-1-01", undefined], ["GRN-1-02", undefined], ["GRN-1-03", 0], ["GRN-1-04", undefined]]);
  });

  it("an old receipt without a check still reads, and its roll takes every decision as before", () => {
    const old = ReceiptSchema.parse(receipt());
    expect(old).toEqual(receipt());
    const [first] = rollRows({ receipts: [old], pos: [], ledger: arrived });
    expect(first).not.toHaveProperty("check");
    expect(rollDecision(first!, "ready", by("qc"), AT, arrived)).toHaveLength(2);
    for (const to of ["held", "rejected"] as const) expect(rollDecision(first!, to, by("qc"), AT, arrived, { defectTypeId: "def-stain" }).at(-1)!.state).toBe(to);
  });
});

describe("edge: deciding a checked roll", () => {
  it("a pass over the limit needs a note, from waiting and from hold; both rows keep it trimmed, without a defect type", () => {
    const over = { ...ROLL, check: checkOf(60.015) };
    for (const ledger of [arrived, decide("held")]) {
      for (const why of [undefined, { note: "" }, { note: "  \n" }, { defectTypeId: "def-stain" }])
        expect(() => rollDecision(over, "ready", by("qc"), LATER, ledger, why)).toThrow("Roll GRN-1-01 scores 40.01, over the limit. Add a note to pass it.");
      const batch = rollDecision(over, "ready", by("qc"), LATER, ledger, { defectTypeId: "def-stain", note: "  linings only " });
      expect(batch.map((m) => [m.qty, m.reason])).toEqual([[-100, "linings only"], [100, "linings only"]]);
      for (const m of batch) expect(m).not.toHaveProperty("defectTypeId");
      expect(validateMovementBatch(ledger, batch)).toEqual([]);
    }
    expect(() => rollDecision(over, "ready", by("warehouse"), LATER, arrived, { note: "ok" })).toThrow(/^Only quality control or the founder/);
  });

  it("exactly at the limit passes in one step and keeps no note; hold and reject over it still ask for the type only", () => {
    for (const m of rollDecision({ ...ROLL, check: checkOf(60) }, "ready", by("qc"), LATER, arrived, { note: "not needed" })) expect(m).not.toHaveProperty("reason");
    const over = { ...ROLL, check: checkOf(72) };
    for (const to of ["held", "rejected"] as const) {
      expect(() => rollDecision(over, to, by("qc"), LATER, arrived, { note: "over" })).toThrow("Choose what is wrong before you hold or reject.");
      expect(rollDecision(over, to, by("qc"), LATER, arrived, { defectTypeId: "def-stain" }).map((m) => [m.defectTypeId, m.reason])).toEqual([["def-stain", undefined], ["def-stain", undefined]]);
    }
  });

  it("follows the limit at the time of the decision, both ways, and the saved check stays as it was", () => {
    const checked = { ...ROLL, check: checkOf(72) };
    const pass = () => rollDecision(checked, "ready", by("qc"), LATER, arrived);
    expect(pass).toThrow(/over the limit/); // 48 against 40
    limit(48);
    expect(pass()).toHaveLength(2);
    limit(47);
    expect(pass).toThrow(/over the limit/);
    limit(201); // not an allowed value, so the default of 40 applies
    expect(pass).toThrow(/over the limit/);
    expect(checked.check).toEqual(checkOf(72));
  });
});
