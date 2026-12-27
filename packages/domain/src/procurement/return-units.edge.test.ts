// E40.3 edges: goods returns between the order's unit and the material's own unit. Figures by hand.
// gap = round3(0.005 x stock units per order unit) + 0.001: m in stock as kg 0.002 kg, kg in stock as m 0.024 m.
import { describe, expect, it } from "vitest";
import type { Movement } from "../stock/ledger";
import type { Receipt } from "./receipt";
import { lineInStock, rejectedLines, returnTotals, sendReturn, sendRows, stockPerUnit, type ReturnLine, type ReturnNote, type SendRow } from "./return-note";

type Rc = Pick<Receipt, "id" | "status" | "lines">;
const SKU = "mat-1";
const AT = "2026-12-01T00:00:00.000Z";
const ctx = { user: { id: "u1", name: "A", role: "founder" as const }, at: "2026-12-02T00:00:00.000Z" };
const fabric = [{ id: SKU, name: "Ember", kind: "fabric" as const }];

const rc = (uom: "m" | "kg", qty: number, stock?: { qty: number; uom: "m" | "kg" }, id = "rc", status: Rc["status"] = "posted"): Rc => ({
  id, status, lines: [{ poLineId: "l1", materialId: SKU, uom, qty, qc: "passed", ...(stock ? { stock } : {}) }],
});
/** 300 m at 4.6 m per kg in three rolls of 21.739 kg. */
const METRES = rc("m", 300, { qty: 65.217, uom: "kg" });
/** 65.22 kg at 4.6 m per kg; 21.74 kg is 100.004 m. */
const KILOS = rc("kg", 65.22, { qty: 300.012, uom: "m" });

let n = 0;
const move = (qty: number, o: Partial<Movement> = {}): Movement => ({
  id: `m${++n}`, createdAt: AT, updatedAt: AT, kind: "receipt", skuId: SKU, qty, state: "rejected", locationId: "wh", ownerId: "co-in", at: AT, by: "A", refType: "receipt", refId: "rc", ...o,
});
const line = (qty: number, uom: ReturnLine["uom"] = "m", o: Partial<ReturnLine> = {}): ReturnLine => ({ poLineId: "l1", materialId: SKU, description: "Ember", qty, uom, rate: 90, taxPct: 5, ...o });
const grt = (lines: ReturnLine[], receiptId = "rc"): Note => ({ id: "n1", number: "GRT-1", type: "goods-return" as const, status: "raised" as const, receiptId, lines, history: [] });
type Note = Pick<ReturnNote, "id" | "number" | "type" | "status" | "receiptId" | "lines" | "history">;
const prefill = (note: Note, ledger: Movement[], receipts: Rc[]) => sendRows(note, note.lines.map(() => [SKU]), ledger, "wh", "co-in", [], receipts);
const row = (qty: number): SendRow => ({ skuId: SKU, state: "rejected", have: 1000, qty });
const send = (note: Note, rows: SendRow[], receipts: Rc[] | undefined) =>
  sendReturn(note, rows, { ownerId: "co-in", locationId: "wh", skuIdsByLine: note.lines.map(() => [SKU]), receipts }, ctx);
/** The order quantities on the note after sending, or the refusal. */
const after = (note: Note, qty: number, receipts: Rc[] | undefined) => {
  const r = send(note, [row(qty)], receipts);
  return r.ok ? r.patch.patch.lines.map((l) => l.qty) : r.error;
};

const DIRECTIONS = [
  { name: "ordered in m, stocked in kg", receipt: METRES, qty: 100, uom: "m" as const, full: 21.739, inside: [21.737, 21.741], above: 21.742, excess: "0.003 kg", below: 21.736, part: 99.99 },
  { name: "ordered in kg, stocked in m", receipt: KILOS, qty: 21.74, uom: "kg" as const, full: 100.004, inside: [99.98, 100.028], above: 100.029, excess: "0.025 m", below: 99.979, part: 21.73 },
];

describe("300 m in three rolls, one rejected", () => {
  it("offers 100 m, takes 21.739 kg from that roll, and the note's money does not change", () => {
    const ledger = [move(21.739, { state: "ready", lotId: "R1" }), move(21.739, { lotId: "R2" }), move(21.739, { state: "ready", lotId: "R3" })];
    expect(rejectedLines(METRES, ledger, fabric, [])).toEqual([{ poLineId: "l1", qty: 100 }]);
    const note = grt([line(100)]);
    const rows = prefill(note, ledger, [METRES]);
    expect(rows.map((r) => [r.lotId, r.qty])).toEqual([["R2", 21.739], ["R1", 0], ["R3", 0]]);
    const r = send(note, rows, [METRES]);
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.movements.map((m) => [m.lotId, m.qty])).toEqual([["R2", -21.739]]);
    expect(r.patch.patch.lines).toEqual(note.lines);
    // 100 x 90 = 9000, 5 % = 450
    expect(returnTotals({ lines: r.patch.patch.lines, fxRate: 1 })).toMatchObject({ subtotal: 9000, tax: 450, total: 9450 });
    expect(r.patch.patch.history.at(-1)!.text).not.toContain("raised,");
  });
});

describe.each(DIRECTIONS)("the gap: $name", ({ receipt, qty, uom, full, inside, above, excess, below, part }) => {
  const note = grt([line(qty, uom)]);

  it("a send up to the gap either way is in full; past it, short is a part send and over is refused with the unit", () => {
    for (const sent of [full, ...inside]) expect(after(note, sent, [receipt]), `${sent}`).toEqual([qty]);
    expect(after(note, below, [receipt])).toEqual([part]);
    expect(after(note, above, [receipt])).toBe(`mat-1: that is ${excess} more than GRT-1 returns.`);
  });

  it("the prefill takes a rejected row whole up to the gap, and other stock only past it", () => {
    const spare = [move(500, { state: "held", lotId: "H" }), move(500, { state: "ready", lotId: "S" })];
    const at = (rejected: number) => prefill(note, [move(rejected, { lotId: "R" }), ...spare], [receipt]).map((r) => r.qty);
    for (const rejected of inside) expect(at(rejected), `${rejected}`).toEqual([rejected, 0, 0]);
    expect(at(above)).toEqual([full, 0, 0]);
    expect(at(below)).toEqual([below, Number((full - below).toFixed(3)), 0]);
  });
});

it("a gap left after held stock is not made up from ready stock either", () => {
  // 100.004 m wanted, 99.99 m held: 0.014 m is within 0.024
  const ledger = [move(99.99, { state: "held", lotId: "H" }), move(500, { state: "ready", lotId: "S" })];
  expect(prefill(grt([line(21.74, "kg")]), ledger, [KILOS]).map((r) => r.qty)).toEqual([99.99, 0]);
});

it("a part send goes back to 2 decimals and never above what was raised", () => {
  // 7.777 / 0.21739 = 35.774...; 1 / 0.21739 = 4.60002...
  expect(after(grt([line(100)]), 7.777, [METRES])).toEqual([35.77]);
  expect(after(grt([line(100)]), 1, [METRES])).toEqual([4.6]);
  // 12.345 m raised is 2.684 kg (2.68368); 2.681 kg is 12.3327 m
  expect(after(grt([line(12.345)]), 2.681, [METRES])).toEqual([12.33]);
  expect(after(grt([line(12.345)]), 2.684, [METRES])).toEqual([12.345]);
  expect(after(grt([line(100)]), 0, [METRES])).toBe("Enter at least one quantity to send.");
});

describe("two note lines of one SKU: the gaps add up in the refusal", () => {
  // 2 x 100.004 = 200.008 m; two gaps are 0.048 m
  const note = grt([line(21.74, "kg"), line(21.74, "kg", { rate: 80 })]);

  it("over: 0.048 m is taken, 0.049 m is refused", () => {
    expect(after(note, 200.056, [KILOS])).toEqual([21.74, 21.74]);
    expect(after(note, 200.057, [KILOS])).toBe("mat-1: that is 0.049 m more than GRT-1 returns.");
  });
});

it("a second return after a first covers the rest, and a remainder within the gap is not offered", () => {
  const rolls = [move(21.739, { lotId: "R1" }), move(21.739, { lotId: "R2" })];
  const first = { ...grt([line(100)]), status: "raised" as const };
  // raised but not sent: it already covers one roll
  expect(rejectedLines(METRES, rolls, fabric, [first])).toEqual([{ poLineId: "l1", qty: 100 }]);
  const gone = (kg: number) => move(-kg, { lotId: "R1", kind: "supplier-return", refType: "return-note", refId: "n1" });
  const sent = (qty: number) => ({ ...grt([line(qty)]), status: "sent" as const });
  expect(rejectedLines(METRES, [...rolls, gone(21.739)], fabric, [sent(100)])).toEqual([{ poLineId: "l1", qty: 100 }]);
  // 10 kg went as 46 m: 33.478 kg are left, 154 m
  expect(rejectedLines(METRES, [...rolls, gone(10)], fabric, [sent(46)])).toEqual([{ poLineId: "l1", qty: 154 }]);
  // one roll only: 0.002 kg left is rounding, 0.003 kg is 0.01 m
  expect(rejectedLines(METRES, [rolls[0]!, gone(21.737)], fabric, [sent(100)])).toEqual([]);
  expect(rejectedLines(METRES, [rolls[0]!, gone(21.736)], fabric, [sent(99.99)])).toEqual([{ poLineId: "l1", qty: 0.01 }]);
});

it("two receipts of one order line at different rates: the note's own receipt decides, without one both together; a draft never counts", () => {
  const all = [rc("m", 100, { qty: 25, uom: "kg" }, "a"), rc("m", 100, { qty: 20, uom: "kg" }, "b"), rc("m", 100, { qty: 90, uom: "kg" }, "c", "draft")];
  for (const [id, perUnit, kg] of [["a", 0.25, 25], ["b", 0.2, 20], [undefined, 0.225, 22.5]] as const) {
    expect(stockPerUnit("l1", all, id)).toBeCloseTo(perUnit, 9);
    expect(lineInStock(line(100), all, id)).toMatchObject({ qty: kg, uom: "kg" });
    const note = { ...grt([line(100)]), receiptId: id };
    expect(prefill(note, [move(60, { refId: "z" })], all).map((r) => r.qty)).toEqual([kg]);
    expect(after(note, kg, all)).toEqual([100]);
  }
  expect(stockPerUnit("l1", all, "c")).toBe(1);
  expect(stockPerUnit("other-line", all)).toBe(1);
  expect(stockPerUnit("l1", [])).toBe(1);
});

it("an old receipt without `stock` and a line in the material's own unit work as before: no gap, no unit in the sentence, 3 decimals kept", () => {
  for (const uom of ["m", "kg"] as const) {
    const old = rc(uom, 300);
    const note = grt([line(100, uom)]);
    for (const receipts of [[old], undefined]) {
      expect(after(note, 99.999, receipts)).toEqual([99.999]);
      expect(after(note, 100.001, receipts)).toBe("mat-1: that is 0.001 more than GRT-1 returns.");
      expect(prefill(note, [move(99.999, { lotId: "R" }), move(500, { state: "ready", lotId: "S" })], receipts ?? []).map((r) => r.qty)).toEqual([99.999, 0.001]);
    }
    expect(rejectedLines(old, [move(0.001)], fabric, [])).toEqual([{ poLineId: "l1", qty: 0.001 }]);
  }
});

it("garments beside a converted fabric keep whole pieces and an exact limit", () => {
  const S = "sku-pace-tee-ember-s";
  const both: Rc = { ...METRES, lines: [...METRES.lines, { poLineId: "l2", materialId: "mat-gar", uom: "pcs", qty: 10, qc: "passed", sizes: [{ size: "S", qty: 10 }] }] };
  const note = grt([line(100), line(3, "pcs", { poLineId: "l2", materialId: "mat-gar" })]);
  const go = (pcs: number) => sendReturn(note, [row(21.739), { skuId: S, state: "rejected", have: 10, qty: pcs }], { ownerId: "co-in", locationId: "wh", skuIdsByLine: [[SKU], [S]], receipts: [both] }, ctx);
  const ok = go(2);
  expect(ok.ok && ok.patch.patch.lines.map((l) => l.qty)).toEqual([100, 2]);
  expect(go(4)).toEqual({ ok: false, error: `${S}: that is 1 more than GRT-1 returns.` });
  expect(go(1.5)).toEqual({ ok: false, error: `${S}: send whole pieces.` });
});
