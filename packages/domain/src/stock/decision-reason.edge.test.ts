// E32.2 edge cases: the reason on a hold or reject (rule R1), for garments and rolls.
import { describe, expect, it } from "vitest";
import type { Actor } from "../procurement/purchase-order";
import { MovementSchema, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { decisionProblem, reasonFor, releaseStock, type ReleaseInput } from "./receipt-stock";
import { rollDecision } from "./roll";

const ASK = "Choose what is wrong before you hold or reject.";
const day = (n: number) => `2026-12-${n}T09:00:00.000Z`;
const by = (role: Actor["role"]): Actor => ({ id: "u", name: "Meera Iyer", role });
const receipt = { type: "receipt", id: "rcp-1" } as const;
const pieces = (over: Partial<ReleaseInput> = {}): ReleaseInput => ({
  source: receipt, skuId: "s", locationId: "l", ownerId: "co-in", from: "awaiting-inspection", to: "held", qty: 4, at: day(12), by: by("qc"), ...over,
});
let n = 0;
const stored = (batch: readonly NewMovement[]): Movement[] => batch.map((m) => ({ ...m, id: `m${n++}`, createdAt: m.at, updatedAt: m.at }));
const arrived = (over: Partial<NewMovement> = {}) =>
  stored([{ at: day(10), by: "x", skuId: "s", locationId: "l", ownerId: "co-in", state: "awaiting-inspection", kind: "receipt", qty: 10, refType: "receipt", refId: "rcp-1", ...over }]);
const add = (ledger: Movement[], batch: readonly NewMovement[]) => {
  expect(validateMovementBatch(ledger, batch)).toEqual([]);
  return [...ledger, ...stored(batch)];
};
const ROLL = { code: "GRN-1-01", materialId: "s", receiptId: "rcp-1", locationId: "l" };
const rollLedger = arrived({ lotId: ROLL.code });

describe("edge: a hold or reject needs a defect type", () => {
  it.each(["held", "rejected"] as const)("%s without a type, or with an empty one, is refused for pieces and for a roll", (to) => {
    for (const defectTypeId of [undefined, ""]) {
      expect(decisionProblem(to, defectTypeId)).toBe(ASK);
      expect(() => releaseStock(pieces({ to, defectTypeId, note: "only a note" }))).toThrow(ASK);
      expect(() => rollDecision(ROLL, to, by("qc"), day(12), rollLedger, { defectTypeId, note: "only a note" })).toThrow(ASK);
    }
    expect(() => rollDecision(ROLL, to, by("qc"), day(12), rollLedger)).toThrow(ASK);
  });

  it("a type does not widen the right: the warehouse still gets the permission sentence", () => {
    expect(() => releaseStock(pieces({ defectTypeId: "def-stain", by: by("warehouse") }))).toThrow(/^Only quality control or the founder/);
    expect(() => rollDecision(ROLL, "held", by("warehouse"), day(12), rollLedger, { defectTypeId: "def-stain" })).toThrow(/^Only quality control or the founder/);
  });
});

describe("edge: what the two rows of the change keep", () => {
  const both = (to: ReleaseInput["to"], why: { defectTypeId?: string; note?: string }) => [
    releaseStock(pieces({ to, ...why })),
    rollDecision(ROLL, to, by("qc"), day(12), rollLedger, why),
  ];

  it("the type and the trimmed note, on both; a blank note is left out", () => {
    for (const rows of both("rejected", { defectTypeId: "def-stain", note: "  oil on hem " }))
      expect(rows.map((m) => [m.qty < 0, m.defectTypeId, m.reason])).toEqual([[true, "def-stain", "oil on hem"], [false, "def-stain", "oil on hem"]]);
    for (const rows of both("held", { defectTypeId: "def-stain", note: "   " }))
      for (const m of rows) expect(m).not.toHaveProperty("reason");
  });

  it("a pass needs no type and keeps neither, even when both are given", () => {
    for (const why of [{}, { defectTypeId: "def-stain", note: "oil" }])
      for (const rows of both("ready", why)) {
        expect(rows).toHaveLength(2);
        for (const m of rows) for (const key of ["defectTypeId", "reason"]) expect(m).not.toHaveProperty(key);
      }
  });
});

describe("edge: reasonFor", () => {
  it("part held, then rejected for another reason: each state has its own, and the pieces still waiting have none", () => {
    let ledger = add(arrived(), releaseStock(pieces({ defectTypeId: "def-stain", note: "oil" })));
    const at = (state: Movement["state"]) => reasonFor(ledger, { source: receipt, skuId: "s", state });
    expect(at("held")).toEqual({ defectTypeId: "def-stain", note: "oil", at: day(12), by: "Meera Iyer" });
    expect(at("awaiting-inspection")).toBeUndefined();
    ledger = add(ledger, releaseStock(pieces({ from: "held", to: "rejected", defectTypeId: "def-fabric-hole", at: day(13) })));
    expect(at("rejected")).toEqual({ defectTypeId: "def-fabric-hole", at: day(13), by: "Meera Iyer" });
  });

  it("the latest decision counts, whatever the order of the ledger", () => {
    const ledger = stored([
      ...releaseStock(pieces({ defectTypeId: "def-stain", qty: 1, at: day(12) })),
      ...releaseStock(pieces({ defectTypeId: "def-open-seam", qty: 1, at: day(14) })),
    ]);
    for (const rows of [ledger, [...ledger].reverse()]) expect(reasonFor(rows, { source: receipt, skuId: "s", state: "held" })?.defectTypeId).toBe("def-open-seam");
  });

  it("two receipts and a transfer with the same SKU, and two rolls of one receipt, keep their own", () => {
    const sources = [receipt, { type: "receipt", id: "rcp-2" }, { type: "transfer", id: "rcp-1" }] as const;
    const types = ["def-stain", "def-open-seam", "def-wrong-label"];
    const ledger = stored(sources.flatMap((source, i) => releaseStock(pieces({ source, defectTypeId: types[i] }))));
    expect(sources.map((source) => reasonFor(ledger, { source, skuId: "s", state: "held" })?.defectTypeId)).toEqual(types);

    const second = { ...ROLL, code: "GRN-1-02" };
    const stock = [...rollLedger, ...arrived({ lotId: second.code })];
    const rolls = stored([ROLL, second].flatMap((r, i) => rollDecision(r, "held", by("qc"), day(12), stock, { defectTypeId: types[i] })));
    expect([ROLL, second].map((r) => reasonFor(rolls, { source: receipt, skuId: "s", lotId: r.code, state: "held" })?.defectTypeId)).toEqual(types.slice(0, 2));
  });

  it("a hold from before E32 is still a valid row and has no reason", () => {
    const old = stored(releaseStock(pieces({ defectTypeId: "x" }))).map(({ defectTypeId: _, ...m }) => m);
    for (const m of old) expect(MovementSchema.safeParse(m).success).toBe(true);
    expect(reasonFor(old, { source: receipt, skuId: "s", state: "held" })).toBeUndefined();
  });
});
