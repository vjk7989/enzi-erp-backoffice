import { describe, expect, it } from "vitest";
import type { PurchaseOrder } from "./purchase-order";
import type { Actor } from "./requisition";
import type { Receipt } from "./receipt";
import {
  ReturnNoteSchema,
  acknowledgeReturn,
  availableQty,
  nextReturnNumber,
  prefillLines,
  returnProblems,
  penaltyLine,
  rejectedLines,
  returnTotals,
  sendReturn,
  sendRows,
  settleReturn,
  type ReturnLine,
} from "./return-note";

const po = { lines: [{ id: "l1", materialId: "m1", qty: 1200, uom: "m", rate: 312, taxPct: 5, tolerancePct: 5, dueDate: "2026-12-05", receivedQty: 1080, invoicedQty: 1200 }] } as unknown as PurchaseOrder;
const receipt = { lines: [{ poLineId: "l1", materialId: "m1", uom: "m", qty: 1080, qc: "passed" }] } as unknown as Receipt;
const sourcing: Actor = { id: "u", name: "Aditi", role: "sourcing" };
const ctx = (user = sourcing) => ({ user, at: "2026-12-10T09:00:00.000Z" });
const line = (o: Partial<ReturnLine> = {}): ReturnLine => ({ poLineId: "l1", description: "Jersey", qty: 120, uom: "m", rate: 312, taxPct: 5, ...o });
const note = (o: object = {}) => ({ id: "n1", type: "credit-note-request" as const, lines: [line()], ...o });

describe("amounts", () => {
  it("120 m at ₹312 plus 5% is ₹39,312", () => {
    expect(returnTotals({ lines: [line()], fxRate: 1 })).toEqual({ subtotal: 37440, tax: 1872, total: 39312, totalInr: 39312 });
  });
  it("converts to rupees at the note's rate and sums lines", () => {
    const t = returnTotals({ lines: [line({ qty: 10, rate: 5, taxPct: 0 }), line({ qty: 1, rate: 0.5, taxPct: 0 })], fxRate: 80 });
    expect(t.total).toBe(50.5);
    expect(t.totalInr).toBe(4040);
  });
  it("is zero with no lines", () => expect(returnTotals({ lines: [], fxRate: 1 }).total).toBe(0));
});

describe("numbering", () => {
  it("uses DN, CNR and GRT prefixes and continues per type", () => {
    expect(nextReturnNumber("debit-note", [])).toBe("DN-000001");
    expect(nextReturnNumber("credit-note-request", ["CNR-000004", "DN-000009"])).toBe("CNR-000005");
    expect(nextReturnNumber("goods-return", ["GRT-000001"])).toBe("GRT-000002");
  });
});

describe("availableQty and prefill", () => {
  const l = po.lines[0];
  it("a shortfall type covers ordered minus received", () => {
    expect(availableQty("credit-note-request", l, undefined, [])).toBe(120);
    expect(availableQty("debit-note", l, undefined, [])).toBe(120);
  });
  it("a goods return covers the receipt quantity, or what arrived without a receipt", () => {
    expect(availableQty("goods-return", l, receipt, [])).toBe(1080);
    expect(availableQty("goods-return", l, undefined, [])).toBe(1080);
  });
  it("a debit note and a credit note request share one shortfall; goods returns are separate; a note does not count against itself", () => {
    const others = [note({ id: "a", lines: [line({ qty: 100 })] }), note({ id: "b", type: "goods-return", lines: [line({ qty: 500 })] })];
    expect(availableQty("credit-note-request", l, undefined, others)).toBe(20);
    expect(availableQty("debit-note", l, undefined, others)).toBe(20);
    expect(availableQty("credit-note-request", l, undefined, others, "a")).toBe(120);
    expect(availableQty("goods-return", l, receipt, others)).toBe(580);
  });
  it("prefills the shortfall at the order's rate", () => {
    expect(prefillLines("credit-note-request", po, undefined, [], () => "Jersey")).toEqual([
      { poLineId: "l1", materialId: "m1", description: "Jersey", qty: 120, uom: "m", rate: 312, taxPct: 5 },
    ]);
  });
  it("prefills nothing when nothing is short, nothing has arrived, or it is all claimed", () => {
    const full = { lines: [{ ...po.lines[0], receivedQty: 1200 }] };
    const none = { lines: [{ ...po.lines[0], receivedQty: 0 }] };
    expect(prefillLines("debit-note", full, undefined, [], () => "x")).toEqual([]);
    expect(prefillLines("debit-note", none, undefined, [], () => "x")).toEqual([]);
    expect(prefillLines("credit-note-request", po, undefined, [note()], () => "x")).toEqual([]);
    expect(prefillLines("goods-return", none, undefined, [], () => "x")).toEqual([]);
  });
});

describe("returnProblems", () => {
  it("accepts up to the shortfall and refuses above it", () => {
    expect(returnProblems(note({ lines: [line({ qty: 120 })] }), po, undefined, [])).toEqual([]);
    expect(returnProblems(note({ lines: [line({ qty: 121 })] }), po, undefined, [])[0]).toMatch(/at most 120 m can be claimed, not 121/);
  });
  it("refuses a goods return above the received quantity", () => {
    expect(returnProblems(note({ type: "goods-return", lines: [line({ qty: 1081 })] }), po, receipt, [])[0]).toMatch(/at most 1080 m can be returned/);
  });
  it("says nothing is left when it is all covered", () => {
    expect(returnProblems(note({ id: "n2" }), po, undefined, [note()])[0]).toMatch(/Nothing is left/);
  });
  it("leaves free-text lines alone and flags a line that is not on the order", () => {
    expect(returnProblems(note({ lines: [line({ poLineId: undefined, qty: 9999 })] }), po, undefined, [])).toEqual([]);
    expect(returnProblems(note({ lines: [line({ poLineId: "zz" })] }), po, undefined, [])[0]).toMatch(/not on this purchase order/);
  });
});

describe("acknowledge and settle", () => {
  const raised = { status: "raised" as const, history: [] };
  it("settles only after it is acknowledged", () => {
    const r = settleReturn(raised, ctx());
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/acknowledge it before/) });
    const a = acknowledgeReturn(raised, ctx());
    expect(a.ok && a.patch.status).toBe("acknowledged");
    const s = settleReturn({ status: "acknowledged", history: a.ok ? a.patch.history : [] }, ctx());
    expect(s.ok && s.patch.status).toBe("settled");
    expect(s.ok && s.patch.history).toHaveLength(2);
  });
  it("cannot acknowledge twice or after settling", () => {
    expect(acknowledgeReturn({ status: "acknowledged", history: [] }, ctx()).ok).toBe(false);
    expect(acknowledgeReturn({ status: "settled", history: [] }, ctx()).ok).toBe(false);
    expect(settleReturn({ status: "settled", history: [] }, ctx()).ok).toBe(false);
  });
  it("is closed to the designer, QC and the warehouse", () => {
    for (const role of ["designer", "qc", "warehouse"] as const) {
      expect(acknowledgeReturn(raised, ctx({ id: "x", name: "X", role })).ok).toBe(false);
    }
    expect(acknowledgeReturn(raised, ctx({ id: "f", name: "Farah", role: "finance" })).ok).toBe(true);
  });
});

describe("ReturnNoteSchema", () => {
  const ok = { id: "r", createdAt: "", updatedAt: "", number: "DN-000001", type: "debit-note", supplierId: "s", poId: "p", lines: [line()], reason: "Short", currency: "INR", fxRate: 1, status: "raised", raisedOn: "2026-12-10", history: [] };
  it("needs a reason, a line and an order", () => {
    expect(ReturnNoteSchema.safeParse(ok).success).toBe(true);
    expect(ReturnNoteSchema.safeParse({ ...ok, reason: "  " }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ ...ok, lines: [] }).success).toBe(false);
    expect(ReturnNoteSchema.safeParse({ ...ok, poId: "" }).success).toBe(false);
  });
});

describe("penaltyLine", () => {
  it("is one piece at the penalty, with no tax", () => {
    expect(penaltyLine(1, 1).description).toBe("Late delivery penalty: 1 day");
    expect(penaltyLine(125.5, 16)).toEqual({ description: "Late delivery penalty: 16 days", qty: 1, uom: "pcs", rate: 125.5, taxPct: 0 });
  });
});

describe("sending a goods return", () => {
  const stock = (state: "ready" | "held" | "rejected", qty: number, binId?: string) =>
    ({ skuId: "m1", locationId: "wh", ownerId: "co-in", state, qty, ...(binId ? { binId } : {}) });
  const grt = { id: "n1", number: "GRT-000003", type: "goods-return" as const, status: "raised" as const, lines: [line({ materialId: "m1", qty: 40 })], history: [] };
  const at = { ownerId: "co-in", locationId: "wh", skuIdsByLine: [["m1"]] };

  it("prefills rejected, then held, then ready, unbinned first", () => {
    const rows = sendRows(grt, at.skuIdsByLine, [stock("ready", 100), stock("rejected", 5, "b1"), stock("rejected", 10), stock("held", 15)], "wh", "co-in");
    expect(rows.map((r) => [r.state, r.binId, r.qty])).toEqual([["rejected", undefined, 10], ["rejected", "b1", 5], ["held", undefined, 15], ["ready", undefined, 10]]);
  });

  describe("a return for a receipt takes that receipt's rejects first (E32.8)", () => {
    const rejected = (skuId: string, qty: number, refId: string, binId?: string) =>
      ({ skuId, locationId: "wh", ownerId: "co-in", state: "rejected" as const, qty, kind: "state-change" as const, refType: "receipt" as const, refId, ...(binId ? { binId } : {}) });
    const forReceipt = (qty: number) => ({ lines: [line({ qty })], receiptId: "r1" });
    const filled = (n: { lines: ReturnLine[]; receiptId?: string }, ledger: ReturnType<typeof rejected>[]) =>
      sendRows(n, [["xs", "m"]], ledger, "wh", "co-in").map((r) => [r.skuId, r.binId, r.qty]);
    const ledger = [rejected("m", 3, "r0"), rejected("xs", 3, "r1")];

    it("fills the receipt's size, not another rejected at the same place", () => {
      expect(filled(forReceipt(3), ledger)).toEqual([["m", undefined, 0], ["xs", undefined, 3]]);
    });
    it("finds the receipt's rejects in a bin", () => {
      expect(filled(forReceipt(3), [rejected("m", 3, "r0"), rejected("xs", 3, "r1", "b1")])).toEqual([["m", undefined, 0], ["xs", "b1", 3]]);
    });
    it("takes what is still needed in the usual order", () => {
      expect(filled(forReceipt(5), ledger)).toEqual([["m", undefined, 2], ["xs", undefined, 3]]);
    });
    it("leaves a note without a receipt as before", () => {
      expect(filled({ lines: [line({ qty: 3 })] }, ledger)).toEqual([["m", undefined, 3], ["xs", undefined, 0]]);
    });
  });

  it("sends short: the line drops, the history says so, the row goes out negative", () => {
    const r = sendReturn(grt, [{ skuId: "m1", state: "held", binId: "b1", have: 35, qty: 35 }], at, ctx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.patch.patch.lines[0]!.qty).toBe(35);
    expect(r.patch.patch.history[0]!.text).toContain("sent GRT-000003 back to the supplier. 40 raised, 35 sent.");
    expect(r.patch.movements).toMatchObject([{ kind: "supplier-return", state: "held", binId: "b1", qty: -35, refId: "n1" }]);
  });

  it("refuses nothing, too much, and acknowledging before the send", () => {
    const row = { skuId: "m1", state: "ready" as const, have: 100, qty: 0 };
    expect(sendReturn(grt, [row], at, ctx()).ok).toBe(false);
    expect(sendReturn(grt, [{ ...row, qty: 41 }], at, ctx()).ok).toBe(false);
    expect(acknowledgeReturn(grt, ctx()).ok).toBe(false);
    expect(acknowledgeReturn({ ...grt, status: "sent" }, ctx()).ok).toBe(true);
  });
});

describe("rejected goods still here", () => {
  const at = "2026-12-10T09:00:00.000Z";
  const move = (state: "rejected" | "ready", qty: number, o: object = {}) =>
    ({ id: "m", at, createdAt: at, updatedAt: at, by: "x", skuId: "mat-fab", lotId: "R-1", locationId: "wh", ownerId: "co-in", state, qty, kind: "state-change" as const, refType: "receipt", refId: "rcp", ...o });
  const rc = { id: "rcp", lines: [{ poLineId: "l1", materialId: "mat-fab", uom: "m", qty: 10, qc: "passed" }] } as unknown as Receipt;
  const fabric = [{ id: "mat-fab", name: "Jersey", kind: "fabric" as const }];
  const grt = (status: "raised" | "sent", qty: number) => ({ id: "g1", type: "goods-return" as const, status, receiptId: "rcp", lines: [line({ qty })] });
  const lines = (moves: ReturnType<typeof move>[], others: Parameters<typeof rejectedLines>[3] = []) => rejectedLines(rc, moves, fabric, others);

  it("offers what is rejected, less an unsent return", () => {
    expect(lines([move("rejected", 3)])).toEqual([{ poLineId: "l1", qty: 3 }]);
    expect(lines([move("rejected", 3)], [grt("raised", 2)])).toEqual([{ poLineId: "l1", qty: 1 }]);
    expect(lines([move("rejected", 3)], [grt("raised", 3)])).toEqual([]);
  });

  it("takes a sent return off once, even while other rejected stock is at the place", () => {
    const gone = move("rejected", -2, { kind: "supplier-return", refType: "return-note", refId: "g1" });
    const other = move("rejected", 5, { refType: "customer-return", refId: "cr" });
    expect(lines([move("rejected", 3), other, gone], [grt("sent", 2)])).toEqual([{ poLineId: "l1", qty: 1 }]);
  });

  it("counts binned pieces and never more than the place holds rejected", () => {
    const binned = [move("rejected", -3, { kind: "bin-move", refType: "bin-move" }), move("rejected", 3, { kind: "bin-move", refType: "bin-move", binId: "B1" })];
    expect(lines([move("rejected", 3), ...binned])).toEqual([{ poLineId: "l1", qty: 3 }]);
    expect(lines([move("rejected", 3), move("rejected", -1, { kind: "adjustment", refType: undefined })])).toEqual([{ poLineId: "l1", qty: 2 }]);
  });
});
