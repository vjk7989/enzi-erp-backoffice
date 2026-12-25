import { describe, expect, it } from "vitest";
import { MOVEMENT_KINDS, MovementSchema, supplierReturnOut, validateMovementBatch, type Movement, type StockState } from "../stock/ledger";
import type { Actor } from "./requisition";
import { acknowledgeReturn, sendReturn, sendRows, settleReturn, type ReturnLine, type ReturnNote, type SendRow } from "./return-note";

const FAB = "mat-fab";
const AT = "2026-12-10T09:00:00.000Z";
const ctx = (role: Actor["role"] = "warehouse") => ({ user: { id: "u", name: "Rajesh", role } satisfies Actor, at: AT });
const line = (o: Partial<ReturnLine> = {}): ReturnLine => ({ poLineId: "l1", materialId: FAB, description: "Twill", qty: 40, uom: "m", rate: 312, taxPct: 5, ...o });
const grt = (lines: ReturnLine[] = [line()], o: Partial<ReturnNote> = {}) =>
  ({ id: "n1", number: "GRT-000003", type: "goods-return", status: "raised", history: [], ...o, lines }) as Pick<ReturnNote, "id" | "number" | "type" | "status" | "lines" | "history">;
const at = (...skuIdsByLine: string[][]) => ({ ownerId: "co-in", locationId: "wh", skuIdsByLine: skuIdsByLine.length ? skuIdsByLine : [[FAB]] });
const row = (o: Partial<SendRow> = {}): SendRow => ({ skuId: FAB, state: "rejected", have: 100, qty: 40, ...o });
const stock = (state: StockState, qty: number, o: { skuId?: string; binId?: string; lotId?: string; ownerId?: string; locationId?: string } = {}) =>
  ({ skuId: FAB, locationId: "wh", ownerId: "co-in", state, qty, ...o });
const errorOf = (r: { ok: boolean; error?: string }) => (r.ok ? "" : (r.error ?? ""));
const sent = (r: ReturnType<typeof sendReturn>) => {
  if (!r.ok) throw new Error(r.error);
  return r.patch;
};

describe("sendRows: what is offered and how it is prefilled", () => {
  it("orders by state, then unbinned, then SKU, bin and roll", () => {
    const ledger = [
      stock("ready", 1, { skuId: "sku-a" }),
      stock("held", 1, { skuId: "sku-a" }),
      stock("rejected", 1, { skuId: "sku-a", binId: "B2" }),
      stock("rejected", 1, { skuId: "sku-a", binId: "B1", lotId: "R2" }),
      stock("rejected", 1, { skuId: "sku-a", binId: "B1", lotId: "R1" }),
      stock("rejected", 1, { skuId: "sku-b" }),
    ];
    const rows = sendRows(grt([line({ qty: 4 })]), [["sku-a", "sku-b"]], ledger, "wh", "co-in");
    expect(rows.map((r) => [r.state, r.skuId, r.binId, r.lotId, r.qty])).toEqual([
      ["rejected", "sku-b", undefined, undefined, 1],
      ["rejected", "sku-a", "B1", "R1", 1],
      ["rejected", "sku-a", "B1", "R2", 1],
      ["rejected", "sku-a", "B2", undefined, 1],
      ["held", "sku-a", undefined, undefined, 0],
      ["ready", "sku-a", undefined, undefined, 0],
    ]);
  });

  it("never offers other states, owners, places, items, or emptied and negative rows", () => {
    const ledger = [
      ...(["awaiting-inspection", "reserved", "on-the-way", "rework"] as const).map((s) => stock(s, 50)),
      stock("ready", 50, { ownerId: "co-sg" }),
      stock("ready", 50, { locationId: "shop" }),
      stock("ready", 50, { skuId: "mat-other" }),
      stock("held", 5, { binId: "B1" }),
      stock("held", -5, { binId: "B1" }),
      stock("rejected", -3),
    ];
    expect(sendRows(grt(), [[FAB]], ledger, "wh", "co-in")).toEqual([]);
    expect(sendRows(grt(), [[FAB]], [], "wh", "co-in")).toEqual([]);
  });

  it("two lines sharing a SKU share its rows without counting them twice", () => {
    const rows = sendRows(grt([line({ qty: 10 }), line({ qty: 5 })]), [[FAB], [FAB]], [stock("rejected", 12), stock("held", 10)], "wh", "co-in");
    expect(rows.map((r) => r.qty)).toEqual([12, 3]);
  });
});

describe("sendReturn: what leaves", () => {
  it("writes the exact bin and roll, with the note as reference", () => {
    const { movements } = sent(sendReturn(grt(), [row({ binId: "B1", lotId: "R1", have: 25, qty: 25 }), row({ state: "ready", lotId: "R2", qty: 15 })], at(), ctx()));
    const common = { kind: "supplier-return", skuId: FAB, locationId: "wh", ownerId: "co-in", refType: "return-note", refId: "n1", at: AT, by: "Rajesh" };
    expect(movements).toEqual([
      { ...common, state: "rejected", binId: "B1", lotId: "R1", qty: -25 },
      { ...common, state: "ready", lotId: "R2", qty: -15 },
    ]);
  });

  it("fills the first of two lines sharing a SKU first, and keeps rate and tax", () => {
    const note = grt([line({ qty: 10, rate: 100 }), line({ qty: 5, rate: 90, taxPct: 12 })]);
    const { patch } = sent(sendReturn(note, [row({ qty: 12 })], at([FAB], [FAB]), ctx()));
    expect(patch.lines).toEqual([line({ qty: 10, rate: 100 }), line({ qty: 2, rate: 90, taxPct: 12 })]);
    expect(patch.history.at(-1)!.text).toBe("Rajesh sent GRT-000003 back to the supplier. 15 raised, 12 sent.");
  });

  it("a line with nothing sent drops off and its zero row writes no movement; the input is untouched", () => {
    const note = grt([line({ qty: 10 }), line({ materialId: "mat-b", qty: 5 })]);
    const before = structuredClone(note);
    const { patch, movements } = sent(sendReturn(note, [row({ qty: 0 }), row({ skuId: "mat-b", qty: 5 })], at([FAB], ["mat-b"]), ctx()));
    expect(patch.lines.map((l) => l.materialId)).toEqual(["mat-b"]);
    expect(movements.map((m) => m.skuId)).toEqual(["mat-b"]);
    expect(note).toEqual(before);
  });

  it("the full quantity leaves no short text, also when decimals add up to it", () => {
    const { patch } = sent(sendReturn(grt([line({ qty: 0.3 })]), [row({ qty: 0.1 }), row({ state: "held", qty: 0.2 })], at(), ctx()));
    expect(patch.lines[0]!.qty).toBe(0.3);
    expect(patch.history.at(-1)!.text).toBe("Rajesh sent GRT-000003 back to the supplier.");
  });
});

describe("sendReturn: refusals", () => {
  it("quantities: exactly what is there and what was raised passes, 0.001 more does not", () => {
    expect(sendReturn(grt(), [row({ have: 40, qty: 40 })], at(), ctx()).ok).toBe(true);
    expect(sendReturn(grt(), [row({ have: 39.999, qty: 40 })], at(), ctx()).ok).toBe(false);
    expect(sendReturn(grt(), [row({ qty: 40.001 })], at(), ctx()).ok).toBe(false);
  });

  it.each([
    ["negative", [row({ qty: -1 }), row({ qty: 40 })]],
    ["not a number", [row({ qty: NaN })]],
    ["infinite", [row({ have: Infinity, qty: Infinity })]],
    ["no rows", []],
    ["all zero", [row({ qty: 0 })]],
    ["an item not on the note", [row(), row({ skuId: "mat-other", qty: 1 })]],
  ] as [string, SendRow[]][])("%s", (_n, rows) => {
    expect(errorOf(sendReturn(grt(), rows, at(), ctx()))).not.toBe("");
  });

  it("one line over its quantity is refused even when the note total is not exceeded", () => {
    const note = grt([line({ qty: 10 }), line({ materialId: "mat-b", qty: 10 })]);
    expect(sendReturn(note, [row({ qty: 15 })], at([FAB], ["mat-b"]), ctx()).ok).toBe(false);
  });

  it("garments go in whole pieces only; materials keep 3 decimals", () => {
    const tee = grt([line({ materialId: "mat-gar-tee", uom: "pcs" })]);
    expect(errorOf(sendReturn(tee, [row({ skuId: "sku-tee-m", qty: 1.5 })], at(["sku-tee-m"]), ctx()))).toContain("whole pieces");
    expect(sendReturn(tee, [row({ skuId: "sku-tee-m", qty: 2 })], at(["sku-tee-m"]), ctx()).ok).toBe(true);
    expect(sent(sendReturn(grt(), [row({ qty: 12.345 })], at(), ctx())).movements[0]!.qty).toBe(-12.345);
  });

  it("a line with no item is named", () => {
    const note = grt([line(), line({ materialId: undefined, description: "Loose buttons" })]);
    expect(errorOf(sendReturn(note, [row()], at([FAB], []), ctx()))).toContain("Loose buttons");
  });

  it("wrong type, wrong status and roles without the right", () => {
    for (const type of ["debit-note", "credit-note-request"] as const) expect(sendReturn(grt([line()], { type }), [row()], at(), ctx()).ok, type).toBe(false);
    for (const status of ["sent", "acknowledged", "settled"] as const) expect(sendReturn(grt([line()], { status }), [row()], at(), ctx()).ok, status).toBe(false);
    for (const role of ["designer", "qc", "auditor"] as const) expect(sendReturn(grt(), [row()], at(), ctx(role)).ok, role).toBe(false);
    for (const role of ["sourcing", "finance", "founder", "warehouse"] as const) expect(sendReturn(grt(), [row()], at(), ctx(role)).ok, role).toBe(true);
  });
});

describe("after the send", () => {
  it("a goods return is acknowledged only from sent, then settles; an old acknowledged one still settles", () => {
    const f = ctx("finance");
    for (const status of ["raised", "acknowledged", "settled"] as const) expect(acknowledgeReturn({ type: "goods-return", status, history: [] }, f).ok, status).toBe(false);
    const ack = acknowledgeReturn({ type: "goods-return", status: "sent", history: [] }, f);
    expect(ack.ok && settleReturn(ack.patch, f).ok).toBe(true);
    expect(acknowledgeReturn({ type: "goods-return", status: "sent", history: [] }, ctx("warehouse")).ok).toBe(false);
    expect(settleReturn({ status: "sent", history: [] }, f).ok).toBe(false);
  });

  it.each(["debit-note", "credit-note-request"] as const)("a %s still goes from raised straight to acknowledged", (type) => {
    expect(acknowledgeReturn({ type, status: "raised", history: [] }, ctx("finance")).ok).toBe(true);
    expect(acknowledgeReturn({ type, status: "sent", history: [] }, ctx("finance")).ok).toBe(false);
  });
});

describe("supplier-return in the ledger", () => {
  const out = (qty: number, lotId = "R1") => supplierReturnOut({ skuId: FAB, locationId: "wh", ownerId: "co-in", state: "held", binId: "B1", lotId, qty, at: AT, by: "x", refId: "n1" });
  const have = { ...out(1), id: "m", createdAt: AT, updatedAt: AT, kind: "opening", qty: 5 } as Movement;

  it("is the last kind, valid when stored, and cannot take a roll below zero", () => {
    expect(MOVEMENT_KINDS.at(-1)).toBe("supplier-return");
    expect(MovementSchema.safeParse({ ...out(5), id: "x", createdAt: AT, updatedAt: AT }).success).toBe(true);
    expect(validateMovementBatch([have], [out(5)])).toEqual([]);
    expect(validateMovementBatch([have], [out(5.001)])).toHaveLength(1);
    expect(validateMovementBatch([have], [out(3), out(3)])).toHaveLength(1);
    expect(validateMovementBatch([have], [out(1, "R2")])).toHaveLength(1);
  });

  it.each([0, -1, NaN, 0.0004])("refuses to build a row for %s", (qty) => {
    expect(() => out(qty)).toThrow();
  });
});
