import { describe, expect, it } from "vitest";

import { vendorStatement, type StatementInput } from "./vendor-statement";

type Invoice = StatementInput["invoices"][number];
type Note = StatementInput["notes"][number];
type Run = StatementInput["runs"][number];

const invoice = (over: Partial<Invoice> = {}): Invoice => ({
  id: "i1", number: "INV-1", supplierId: "s1", poId: "p1", invoiceDate: "2026-05-01", dueDate: "2026-06-01", status: "approved", currency: "INR", totalMinor: 1000, ...over,
});
const note = (over: Partial<Note> = {}): Note => ({
  id: "n1", number: "DN-1", supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: "2026-05-02", currency: "INR", totalMinor: 300, ...over,
});
const run = (over: Partial<Run> = {}, amountMinor = 700): Run => ({
  status: "paid", currency: "INR", paidOn: "2026-05-03", items: [{ supplierId: "s1", invoiceIds: ["i1"], creditNoteIds: ["n1"], amountMinor, reference: "PMT-SG-0001-1" }], ...over,
});
const make = (over: Partial<StatementInput> = {}) =>
  vendorStatement({ invoices: [invoice()], notes: [note()], runs: [run()], events: [], supplierId: "s1", currency: "INR", from: "2026-04-01", to: "2026-12-31", ...over });

describe("vendorStatement (R6)", () => {
  it("invoice, debit note and paid run net to 0 with a running balance", () => {
    const s = make();
    expect(s.rows.map((r) => [r.reference, r.debit, r.credit, r.balance])).toEqual([
      ["INV-1", 0, 1000, 1000],
      ["DN-1", 300, 0, 700],
      ["PMT-SG-0001-1", 700, 0, 0],
    ]);
    expect([s.opening, s.closing]).toEqual([0, 0]);
  });

  it("a refunded credit nets back to the opening balance; a settlement adds no row", () => {
    const refund = { kind: "refund" as const, date: "2026-05-04", creditIds: ["n1"] };
    const s = make({ invoices: [], runs: [], notes: [note({ status: "settled" })], events: [refund, { ...refund, kind: "settlement" }] });
    expect(s.rows.map((r) => [r.kind, r.reference, r.debit, r.credit, r.balance])).toEqual([
      ["debit-note", "DN-1", 300, 0, -300],
      ["refund", "DN-1", 0, 300, 0],
    ]);
    expect(s.closing).toBe(s.opening);
  });

  it("leaves out drafts, unpaid and cancelled runs, raised notes, goods returns and uncredited requests", () => {
    const s = make({
      invoices: [invoice({ status: "draft" })],
      notes: [note({ status: "raised" }), note({ type: "credit-note-request" }), note({ type: "goods-return" })],
      runs: [run({ status: "cancelled" }), run({ status: "approved" })],
    });
    expect(s).toEqual({ opening: 0, rows: [], closing: 0 });
  });

  it("counts settled notes, advances and credited requests", () => {
    const s = make({ invoices: [], runs: [], notes: [note({ status: "settled" }), note({ type: "advance" }), note({ type: "credit-note-request", credited: true })] });
    expect(s.closing).toBe(-900);
  });

  it("builds the opening from rows before From and stops at To", () => {
    const s = make({ from: "2026-05-02", to: "2026-05-02" });
    expect(s.opening).toBe(1000);
    expect(s.rows.map((r) => r.reference)).toEqual(["DN-1"]);
    expect(s.closing).toBe(700);
  });

  it("orders a day as invoices, then notes, then payments, then number", () => {
    const day = "2026-05-01";
    const s = make({ invoices: [invoice({ number: "INV-2" }), invoice()], notes: [note({ raisedOn: day })], runs: [run({ paidOn: day })] });
    expect(s.rows.map((r) => r.reference)).toEqual(["INV-1", "INV-2", "DN-1", "PMT-SG-0001-1"]);
  });

  it("keeps each currency and supplier apart", () => {
    const invoices = [invoice(), invoice({ currency: "USD", totalMinor: 50 }), invoice({ supplierId: "s2" })];
    expect(make({ invoices, notes: [], runs: [] }).closing).toBe(1000);
    expect(make({ invoices, currency: "USD" }).closing).toBe(50);
  });
});
