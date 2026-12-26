// E32.8 edges: a return for a receipt takes that receipt's own rejects first. The basics are in return-note.test.ts.
import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import { sendRows, type ReturnLine, type ReturnNote } from "./return-note";

const AT = "2026-12-10T09:00:00.000Z";
const SIZES = ["l", "m", "xs"]; // in the order the rows are named

let n = 0;
/** Rejected at "wh" from receipt A, unless said otherwise. */
const move = (skuId: string, qty: number, o: Partial<Movement> = {}): Movement => ({
  id: `m${++n}`, at: AT, createdAt: AT, updatedAt: AT, by: "x", skuId, locationId: "wh", ownerId: "co-in",
  state: "rejected", qty, kind: "state-change", refType: "receipt", refId: "A", ...o,
});
/** Rejected at "wh" from another receipt. */
const other = (skuId: string, qty: number, o: Partial<Movement> = {}) => move(skuId, qty, { refId: "B", ...o });

type Note = Pick<ReturnNote, "id" | "type" | "status" | "receiptId" | "lines">;
const line = (qty: number): ReturnLine => ({ poLineId: "l1", description: "Goods", qty, uom: "pcs", rate: 1, taxPct: 0 });
const note = (id: string, status: Note["status"], ...qty: number[]): Note => ({ id, type: "goods-return", status, receiptId: "A", lines: qty.map(line) });

const rowsOf = (moves: Movement[], own: Note, others: Note[] = [own], place = "wh", skus = SIZES) => sendRows(own, own.lines.map(() => skus), moves, place, "co-in", others);
/** What each SKU (and roll) is filled with; untouched rows are left out. */
const fill = (...a: Parameters<typeof rowsOf>) => Object.fromEntries(rowsOf(...a).filter((r) => r.qty > 0).map((r) => [r.lotId ?? r.skuId, r.qty]));

describe("edge: the receipt's own rejects go first (E32.8)", () => {
  it("two sizes of one line: both are taken before another size; one short of both stops there", () => {
    const moves = [other("l", 9), move("m", 3), move("xs", 2)];
    expect(fill(moves, note("g", "raised", 4))).toEqual({ m: 3, xs: 1 });
    expect(fill(moves, note("g", "raised", 5))).toEqual({ m: 3, xs: 2 });
    expect(fill(moves, note("g", "raised", 6))).toEqual({ l: 1, m: 3, xs: 2 });
  });

  it("two lines sharing a SKU share the receipt's rejects: they are not counted twice", () => {
    // xs: 3 from this receipt and 2 from another, in one row
    const moves = [other("l", 4), move("xs", 3), other("xs", 2)];
    expect(fill(moves, note("g", "raised", 2, 1))).toEqual({ xs: 3 });
    expect(fill(moves, note("g", "raised", 2, 2))).toEqual({ l: 1, xs: 3 });
  });

  it("a SKU rejected from this receipt and elsewhere: only the receipt's part goes first, then the usual order", () => {
    const moves = [other("l", 2), move("m", 3), other("m", 5)];
    expect(fill(moves, note("g", "raised", 4))).toEqual({ l: 1, m: 3 });
    expect(fill(moves, note("g", "raised", 9))).toEqual({ l: 2, m: 7 });
  });

  it("rolls in metres: the receipt's rolls before an earlier roll, with no rounding dust", () => {
    const moves = [other("fab", 10.5, { lotId: "R-1" }), move("fab", 12.345, { lotId: "R-2" }), move("fab", 7.655, { lotId: "R-3" })];
    const rolls = (qty: number) => fill(moves, note("g", "raised", qty), [], "wh", ["fab"]);
    expect(rolls(19.999)).toEqual({ "R-2": 12.345, "R-3": 7.654 });
    expect(rolls(20.1)).toEqual({ "R-1": 0.1, "R-2": 12.345, "R-3": 7.655 });
  });

  it("rejects already sent do not count again; another return still to be sent takes nothing off", () => {
    // 5 rejected here, 2 of them sent on g0; 4 more xs are from another receipt
    const moves = [other("m", 9), move("xs", 5), other("xs", 4), move("xs", -2, { kind: "supplier-return", refType: "return-note", refId: "g0" })];
    const own = note("g", "raised", 5);
    const sent = note("g0", "sent", 2);
    expect(fill(moves, own, [sent, own])).toEqual({ m: 2, xs: 3 });
    expect(fill(moves, own, [sent, own, note("g2", "raised", 3)])).toEqual({ m: 2, xs: 3 });
  });

  it("at another place than the receipt's rejects, the usual order holds", () => {
    const shop = { locationId: "shop" };
    const moves = [move("xs", 3), other("m", 3, shop), other("xs", 3, shop)];
    expect(fill(moves, note("g", "raised", 3), [], "shop")).toEqual({ m: 3 });
  });

  it("the rows and their order are those of a return without a receipt; the rest follows rejected, held, ready", () => {
    const moves = [other("l", 1), move("m", 2, { binId: "b1" }), other("xs", 1), move("l", 4, { state: "held" }), move("m", 9, { state: "ready", kind: "opening" })];
    const own = note("g", "raised", 7);
    const shape = (n: Note) => rowsOf(moves, n).map(({ qty: _, ...r }) => r);
    expect(shape(own)).toEqual(shape({ ...own, receiptId: undefined }));
    expect(rowsOf(moves, own).map((r) => [r.state, r.skuId, r.binId, r.qty])).toEqual([
      ["rejected", "l", undefined, 1], ["rejected", "xs", undefined, 1], ["rejected", "m", "b1", 2], ["held", "l", undefined, 3], ["ready", "m", undefined, 0],
    ]);
  });
});
