import { describe, expect, it } from "vitest";
import { rejectedLines, sendReturn, sendRows, stockPerUnit, type ReturnLine } from "./return-note";
import type { Receipt } from "./receipt";
import type { Movement } from "../stock/ledger";

const receipt: Pick<Receipt, "id" | "status" | "lines"> = {
  id: "rc",
  status: "posted",
  lines: [{ poLineId: "l1", materialId: "mat-1", uom: "m", qty: 300, qc: "passed", stock: { qty: 65.217, uom: "kg" } }],
};
const move = (p: Partial<Movement>): Movement => ({ id: "x", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z", kind: "receipt", skuId: "mat-1", qty: 21.739, state: "rejected", locationId: "wh", ownerId: "co-in", at: "2026-12-01T00:00:00.000Z", by: "A", refType: "receipt", refId: "rc", lotId: "R1", ...p });
const line: ReturnLine = { poLineId: "l1", materialId: "mat-1", description: "Ember", qty: 100, uom: "m", rate: 90, taxPct: 5 };
const ctx = { user: { id: "u1", name: "A", role: "founder" as const }, at: "2026-12-02T00:00:00.000Z" };
const note = { id: "n", number: "GRT-1", type: "goods-return" as const, status: "raised" as const, receiptId: "rc", lines: [line], history: [] };
const send = (qty: number, lines = note.lines) =>
  sendReturn({ ...note, lines }, [{ skuId: "mat-1", state: "rejected", lotId: "R1", have: 100, qty }], { ownerId: "co-in", locationId: "wh", skuIdsByLine: [["mat-1"]], receipts: [receipt] }, ctx);

describe("returns of a converted line (E40.3)", () => {
  it("offers metres and takes kilos", () => {
    expect(stockPerUnit("l1", [receipt], "rc")).toBeCloseTo(0.21739, 6);
    const ledger = [move({})];
    expect(rejectedLines(receipt, ledger, [{ id: "mat-1", name: "Ember", kind: "fabric" }], [])).toEqual([{ poLineId: "l1", qty: 100 }]);
    expect(sendRows(note, [["mat-1"]], ledger, "wh", "co-in", [], [receipt]).map((r) => r.qty)).toEqual([21.739]);
  });

  it("keeps the note in metres, in full or in part", () => {
    const full = send(21.739);
    expect(full.ok && full.patch.patch.lines).toEqual([line]);
    const part = send(10);
    expect(part.ok && part.patch.patch.lines[0]!.qty).toBe(46);
    expect(part.ok && part.patch.patch.history[0]!.text).toContain("100 raised, 46 sent.");
    const over = send(22);
    expect(!over.ok && over.error).toBe("mat-1: that is 0.261 kg more than GRT-1 returns.");
  });
});

describe("the rounding gap of a converted line (kg ordered, metres in stock)", () => {
  const kg: typeof receipt = {
    id: "rc",
    status: "posted",
    lines: [{ poLineId: "l1", materialId: "mat-1", uom: "kg", qty: 21.739, qc: "passed", stock: { qty: 99.999, uom: "m" } }],
  };
  const raised = { ...note, lines: [{ ...line, qty: 21.74, uom: "kg" as const }] };
  const prefill = (rejected: number) =>
    sendRows(raised, [["mat-1"]], [move({ qty: rejected }), move({ id: "y", qty: 500, state: "ready", lotId: "R2" })], "wh", "co-in", [], [kg]).map((r) => r.qty);
  const sendMetres = (qty: number) =>
    sendReturn(raised, [{ skuId: "mat-1", state: "rejected", lotId: "R1", have: 200, qty }], { ownerId: "co-in", locationId: "wh", skuIdsByLine: [["mat-1"]], receipts: [kg] }, ctx);

  it("takes the whole rejected roll and nothing from ready stock", () => {
    expect(prefill(99.999)).toEqual([99.999, 0]);
    expect(prefill(100.02)).toEqual([100.02, 0]);
    const held = [move({ qty: 99.99, state: "held" }), move({ id: "y", qty: 500, state: "ready", lotId: "R2" })];
    expect(sendRows(raised, [["mat-1"]], held, "wh", "co-in", [], [kg]).map((r) => r.qty)).toEqual([99.99, 0]);
  });

  it("counts a send within the gap as full, and refuses only above it", () => {
    for (const qty of [99.999, 100.02]) {
      const r = sendMetres(qty);
      expect(r.ok && r.patch.patch.lines).toEqual(raised.lines);
    }
    expect(sendMetres(100.03).ok).toBe(false);
  });

  it("does not offer a sliver again", () => {
    expect(rejectedLines(kg, [move({ qty: 0.02 })], [{ id: "mat-1", name: "Ember", kind: "fabric" }], [])).toEqual([]);
  });
});
