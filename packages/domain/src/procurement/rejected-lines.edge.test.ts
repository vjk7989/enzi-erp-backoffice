// E32.6 edges: what of a receipt's rejected goods may still be sent back (R9). The basics are in return-note.test.ts.
import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import type { Receipt } from "./receipt";
import { rejectedLines, rejectedStock, type ReturnLine, type ReturnNote } from "./return-note";

const AT = "2026-12-10T09:00:00.000Z";
const FAB = "mat-twl-navy";
const TEE = "mat-gar-tee";
const materials = [
  { id: FAB, name: "Twill", kind: "fabric" as const },
  { id: TEE, name: "Tee", kind: "garment" as const, styleCode: "tee", colourCode: "navy" },
];

let n = 0;
/** A rejected quantity on receipt A, unless said otherwise. */
const move = (qty: number, o: Partial<Movement> = {}): Movement => ({
  id: `m${++n}`, at: AT, createdAt: AT, updatedAt: AT, by: "x", skuId: FAB, locationId: "wh", ownerId: "co-in",
  state: "rejected", qty, kind: "state-change", refType: "receipt", refId: "A", ...o,
});
/** Stock leaving on goods return `id`. */
const gone = (id: string, qty: number, o: Partial<Movement> = {}) => move(-qty, { kind: "supplier-return", refType: "return-note", refId: id, ...o });
const bin = (qty: number, binId: string) => [move(-qty, { kind: "bin-move", refType: "bin-move", refId: "p" }), move(qty, { kind: "bin-move", refType: "bin-move", refId: "p", binId })];

type Line = Receipt["lines"][number];
const got = (qty: number, o: Partial<Line> = {}): Line => ({ poLineId: "l1", materialId: FAB, uom: "m", qty, qc: "passed", ...o });
const receipt = (id: string, ...lines: Line[]) => ({ id, lines });
const TEN = receipt("A", got(10));

type Note = Pick<ReturnNote, "id" | "type" | "status" | "receiptId" | "lines">;
const back = (qty: number, poLineId = "l1"): ReturnLine => ({ poLineId, description: "Goods", qty, uom: "m", rate: 1, taxPct: 0 });
const grt = (id: string, status: Note["status"], qty: number, o: Partial<Note> = {}): Note => ({ id, type: "goods-return", status, receiptId: "A", lines: [back(qty)], ...o });

const offer = (r: ReturnType<typeof receipt>, moves: Movement[], notes: Note[] = []) =>
  Object.fromEntries(rejectedLines(r, moves, materials, notes).map((l) => [l.poLineId, l.qty]));

describe("edge: whose rejects they are", () => {
  it("two receipts of one item at one place: sending or raising a return for one leaves the other's offer alone", () => {
    const B = receipt("B", got(10, { poLineId: "l2" }));
    const moves = [move(3), move(2, { refId: "B" })];
    expect([offer(TEN, moves), offer(B, moves)]).toEqual([{ l1: 3 }, { l2: 2 }]);

    const raised = [grt("g", "raised", 3)];
    expect([offer(TEN, moves, raised), offer(B, moves, raised)]).toEqual([{}, { l2: 2 }]);

    const sent = [grt("g", "sent", 3)];
    const after = [...moves, gone("g", 3)];
    expect([offer(TEN, after, sent), offer(B, after, sent)]).toEqual([{}, { l2: 2 }]);
  });

  it("two receipt lines on one order line give one line with both", () => {
    expect(offer(receipt("A", got(4), got(6)), [move(7)])).toEqual({ l1: 7 });
  });

  it("two order lines of the same item: after a return on the first, the rest is offered up to what each line still allows", () => {
    const two = receipt("A", got(4), got(4, { poLineId: "l2" }));
    expect(offer(two, [move(5)])).toEqual({ l1: 4, l2: 1 });
    // 4 went back on the first line, so the 1 still here can only go back on the second.
    expect(offer(two, [move(5), gone("g", 4)], [grt("g", "sent", 4)])).toEqual({ l2: 1 });
  });

  it("adds the sizes of a garment line, and leaves out a size the receipt did not bring", () => {
    const tees = receipt("A", got(10, { materialId: TEE, uom: "pcs", sizes: [{ size: "S", qty: 4 }, { size: "M", qty: 6 }] }));
    const size = (s: string, qty: number) => move(qty, { skuId: `sku-tee-navy-${s}` });
    expect(offer(tees, [size("s", 1), size("m", 2), size("l", 5)])).toEqual({ l1: 3 });
  });
});

describe("edge: how much is left", () => {
  it("rolls keep their decimals, with no rounding dust when all of it is covered", () => {
    const rolls = receipt("A", got(50.5));
    const moves = [move(12.345, { lotId: "R-1" }), move(7.655, { lotId: "R-2" }), move(0.1, { lotId: "R-3" }), move(0.2, { lotId: "R-4" })];
    expect(offer(rolls, moves)).toEqual({ l1: 20.3 });
    expect(offer(rolls, moves, [grt("g", "raised", 0.3)])).toEqual({ l1: 20 });
    expect(offer(rolls, moves, [grt("g", "raised", 20.3)])).toEqual({});
    expect(rejectedStock({ type: "receipt", id: "A" }, [...moves, gone("g", 12.345, { lotId: "R-1" })], [grt("g", "sent", 12.345)]).map((r) => [r.lotId, r.qty])).toEqual([["R-2", 7.655], ["R-3", 0.1], ["R-4", 0.2]]);
  });

  it("part sent, then more rejected, with a second return waiting", () => {
    const moves = [move(3), gone("g1", 2), move(4)];
    const sent = grt("g1", "acknowledged", 2);
    expect(offer(TEN, moves, [sent])).toEqual({ l1: 5 });
    expect(offer(TEN, moves, [sent, grt("g2", "raised", 4)])).toEqual({ l1: 1 });
  });

  it("pieces sent out of a bin come off once", () => {
    expect(offer(TEN, [move(5), ...bin(5, "B-1"), gone("g", 2, { binId: "B-1" })], [grt("g", "sent", 2)])).toEqual({ l1: 3 });
  });

  it("never more than the receipt still allows, on both sides of the limit", () => {
    // The earlier return took ready goods, so all 3 rejects are still here.
    const after = (sent: number) => offer(TEN, [move(3), gone("g", sent, { state: "ready" })], [grt("g", "sent", sent)]);
    expect([after(7), after(8), after(10)]).toEqual([{ l1: 3 }, { l1: 2 }, {}]);
  });

  it("only an unsent goods return for this receipt, or for its order, covers pieces", () => {
    const moves = [move(3)];
    expect(offer(TEN, moves, [grt("g", "raised", 2, { receiptId: "B" })])).toEqual({ l1: 3 });
    expect(offer(TEN, moves, [grt("g", "raised", 2, { type: "debit-note" })])).toEqual({ l1: 3 });
    expect(offer(TEN, moves, [grt("g", "raised", 2, { receiptId: undefined })])).toEqual({ l1: 1 });
    // The stock left but the note was not saved as sent: still taken off once.
    expect(offer(TEN, [move(3), gone("g", 2)], [grt("g", "raised", 2)])).toEqual({ l1: 1 });
  });
});
