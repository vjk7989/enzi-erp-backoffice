// E32.2 and E38.11 edge cases: the reason on a hold or reject (rule R1), for garments and rolls, and every reason still there.
import { describe, expect, it } from "vitest";
import type { Actor } from "../procurement/purchase-order";
import { MovementSchema, validateMovementBatch, type Movement, type NewMovement } from "./ledger";
import { decisionProblem, reasonsFor, releaseStock, type ReleaseInput } from "./receipt-stock";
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
/** The same rows as they were written before E32. */
const untyped = (batch: readonly NewMovement[]): Movement[] => stored(batch).map(({ defectTypeId: _, ...m }) => m);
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

describe("edge: reasonsFor", () => {
  it("part held, then rejected for another reason: each state has its own, and the pieces still waiting have none", () => {
    let ledger = add(arrived(), releaseStock(pieces({ defectTypeId: "def-stain", note: "oil" })));
    const at = (state: Movement["state"]) => reasonsFor(ledger, { source: receipt, skuId: "s", state });
    expect(at("held")).toEqual([{ defectTypeId: "def-stain", note: "oil", qty: 4, at: day(12), by: "Meera Iyer" }]);
    expect(at("awaiting-inspection")).toEqual([]);
    ledger = add(ledger, releaseStock(pieces({ from: "held", to: "rejected", defectTypeId: "def-fabric-hole", at: day(13) })));
    expect(at("rejected")).toEqual([{ defectTypeId: "def-fabric-hole", qty: 4, at: day(13), by: "Meera Iyer" }]);
    expect(at("held")).toEqual([]);
  });

  it("the latest decision comes first, whatever the order of the ledger", () => {
    const ledger = stored([
      ...releaseStock(pieces({ defectTypeId: "def-stain", qty: 1, at: day(12) })),
      ...releaseStock(pieces({ defectTypeId: "def-open-seam", qty: 1, at: day(14) })),
    ]);
    for (const rows of [ledger, [...ledger].reverse()])
      expect(reasonsFor(rows, { source: receipt, skuId: "s", state: "held" }).map((r) => r.defectTypeId)).toEqual(["def-open-seam", "def-stain"]);
  });

  it("two receipts and a transfer with the same SKU, and two rolls of one receipt, keep their own", () => {
    const sources = [receipt, { type: "receipt", id: "rcp-2" }, { type: "transfer", id: "rcp-1" }] as const;
    const types = ["def-stain", "def-open-seam", "def-wrong-label"];
    const ledger = stored(sources.flatMap((source, i) => releaseStock(pieces({ source, defectTypeId: types[i] }))));
    expect(sources.map((source) => reasonsFor(ledger, { source, skuId: "s", state: "held" }).map((r) => r.defectTypeId))).toEqual(types.map((t) => [t]));

    const second = { ...ROLL, code: "GRN-1-02" };
    const stock = [...rollLedger, ...arrived({ lotId: second.code })];
    const rolls = stored([ROLL, second].flatMap((r, i) => rollDecision(r, "held", by("qc"), day(12), stock, { defectTypeId: types[i] })));
    expect([ROLL, second].map((r) => reasonsFor(rolls, { source: receipt, skuId: "s", lotId: r.code, state: "held" }).map((x) => x.defectTypeId))).toEqual([[types[0]], [types[1]]]);
    expect(reasonsFor(rolls, { source: receipt, skuId: "s", state: "held" })).toEqual([]);
  });

  it("a hold from before E32 is still a valid row and has no defect type", () => {
    const old = untyped(releaseStock(pieces({ defectTypeId: "x" })));
    for (const m of old) expect(MovementSchema.safeParse(m).success).toBe(true);
    expect(reasonsFor(old, { source: receipt, skuId: "s", state: "held" })).toEqual([{ qty: 4, at: day(12), by: "Meera Iyer" }]);
  });
});

describe("edge: several reasons in one state (E38.11)", () => {
  const hold = (defectTypeId: string, qty: number, d: number, over: Partial<ReleaseInput> = {}) => releaseStock(pieces({ defectTypeId, qty, at: day(d), ...over }));
  const leave = (to: "ready" | "rejected", qty: number, d: number, over: Partial<ReleaseInput> = {}) =>
    releaseStock(pieces({ from: "held", to, qty, at: day(d), ...(to === "rejected" ? { defectTypeId: "def-fabric-hole" } : {}), ...over }));
  const read = (ledger: readonly Movement[], state: Movement["state"] = "held", skuId = "s") => reasonsFor(ledger, { source: receipt, skuId, state }).map((r) => [r.defectTypeId, r.qty]);
  /** 2 for shade on the 12th, then 1 for a stitch on the 13th. */
  const two = () => add(add(arrived(), hold("shade", 2, 12)), hold("stitch", 1, 13));

  it.each([
    [1, [["stitch", 1], ["shade", 1]]],
    [2, [["stitch", 1]]],
    [3, []],
  ])("%i of 3 pieces leave, passed or rejected: the oldest hold is used up first", (qty, left) => {
    for (const to of ["ready", "rejected"] as const) {
      const ledger = add(two(), leave(to, qty, 14));
      expect(read(ledger), to).toEqual(left);
      expect(read(ledger, "rejected"), to).toEqual(to === "rejected" ? [["def-fabric-hole", qty]] : []);
      expect(read(ledger, "ready"), to).toEqual(to === "ready" ? [[undefined, qty]] : []);
    }
  });

  it("the same defect type twice is one entry: pieces added up, with the note, date and person of the latest", () => {
    const ledger = add(add(arrived(), hold("shade", 2, 12, { note: "old note" })), hold("shade", 3, 13, { by: { ...by("qc"), name: "Asha Rao" } }));
    const why = (rows: readonly Movement[]) => reasonsFor(rows, { source: receipt, skuId: "s", state: "held" });
    expect(why(ledger)).toEqual([{ defectTypeId: "shade", qty: 5, at: day(13), by: "Asha Rao" }]);
    expect(why(add(ledger, leave("ready", 4, 14)))).toEqual([{ defectTypeId: "shade", qty: 1, at: day(13), by: "Asha Rao" }]);
  });

  it("a type held again takes its latest place, and the oldest pieces still go first", () => {
    const ledger = add(two(), hold("shade", 1, 14));
    expect(read(ledger)).toEqual([["shade", 3], ["stitch", 1]]);
    expect(read(add(ledger, leave("ready", 2, 15)))).toEqual([["shade", 1], ["stitch", 1]]);
    expect(read(add(ledger, leave("ready", 3, 15)))).toEqual([["shade", 1]]);
  });

  it("pieces that left before a hold do not count against it", () => {
    expect(read(add(add(two(), leave("ready", 3, 14)), hold("stain", 2, 15)))).toEqual([["stain", 2]]);
  });

  it("the ledger may come in any order, and is not changed", () => {
    const ledger = add(add(two(), leave("ready", 2, 14)), hold("stain", 1, 15));
    const shuffled = ledger.map((_, i) => ledger[(i * 4) % ledger.length]!);
    expect(new Set(shuffled).size).toBe(ledger.length);
    for (const rows of [ledger, [...ledger].reverse(), shuffled]) {
      const before = [...rows];
      expect(read(Object.freeze(rows))).toEqual([["stain", 1], ["stitch", 1]]);
      expect(rows).toEqual(before);
    }
  });

  it("pieces leaving from another SKU, receipt, transfer or roll take nothing from these holds", () => {
    const others: Partial<ReleaseInput>[] = [{ skuId: "s2" }, { source: { type: "receipt", id: "rcp-2" } }, { source: { type: "transfer", id: "rcp-1" } }];
    const ledger = [...two(), ...stored(others.flatMap((o) => [...hold("stain", 2, 13, o), ...leave("ready", 2, 14, o)])), ...stored(leave("ready", 2, 14)).map((m) => ({ ...m, lotId: ROLL.code }))];
    expect(read(ledger)).toEqual([["stitch", 1], ["shade", 2]]);
    expect(read(ledger, "held", "s2")).toEqual([]);
  });

  it("rows from before E32 next to a typed hold: their own entry, used up by age like the others", () => {
    const oldFirst = [...arrived(), ...untyped(hold("x", 2, 11)), ...stored(hold("shade", 1, 12))];
    expect(read(oldFirst)).toEqual([["shade", 1], [undefined, 2]]);
    expect(read(add(oldFirst, leave("ready", 2, 14)))).toEqual([["shade", 1]]);
    const oldLast = [...arrived(), ...stored(hold("shade", 1, 11)), ...untyped(hold("x", 2, 12))];
    expect(read(add(oldLast, leave("ready", 1, 14)))).toEqual([[undefined, 2]]);
  });

  it("metres in fractions of a roll leave no crumbs", () => {
    const row = (state: Movement["state"], qty: number, d: number, defectTypeId?: string) => ({ ...arrived({ lotId: ROLL.code, kind: "state-change", state, qty, at: day(d) })[0]!, ...(defectTypeId ? { defectTypeId } : {}) });
    const metres = (rows: Movement[]) => reasonsFor(rows, { source: receipt, skuId: "s", lotId: ROLL.code, state: "held" }).map((r) => [r.defectTypeId, r.qty]);
    const held = [row("held", 0.1, 11, "shade"), row("held", 0.2, 12, "shade")];
    expect(metres(held)).toEqual([["shade", 0.3]]);
    expect(metres([...held, row("held", -0.3, 13)])).toEqual([]);
  });
});
