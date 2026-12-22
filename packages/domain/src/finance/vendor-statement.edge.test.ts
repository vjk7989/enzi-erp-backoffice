// E22.5 edges (R6, ADR-217 + addendum 1): what is in and out of the statement, refunds, opening, range ends, same-day order,
// currencies and suppliers apart, empty range, no -0.
import { describe, expect, it } from "vitest";

import { vendorStatement, type StatementInput } from "./vendor-statement";

type Invoice = StatementInput["invoices"][number];
type Note = StatementInput["notes"][number];
type Run = StatementInput["runs"][number];
type Event = StatementInput["events"][number];

const invoice = (over: Partial<Invoice> = {}): Invoice => ({
  id: "i1", number: "INV-1", supplierId: "s1", poId: "p1", invoiceDate: "2026-05-01", dueDate: "2026-06-01", status: "approved", currency: "INR", totalMinor: 1000, ...over,
});
const note = (over: Partial<Note> = {}): Note => ({
  id: "n1", number: "DN-1", supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: "2026-05-02", currency: "INR", totalMinor: 300, ...over,
});
const run = (over: Partial<Run> = {}, amountMinor = 700, supplierId = "s1", reference = "PMT-1"): Run => ({
  status: "paid", currency: "INR", paidOn: "2026-05-03", items: [{ supplierId, invoiceIds: ["i1"], creditNoteIds: ["n1"], amountMinor, reference }], ...over,
});
const refund = (date: string, ...creditIds: string[]): Event => ({ kind: "refund", date, creditIds });
const make = (over: Partial<StatementInput> = {}) =>
  vendorStatement({ invoices: [], notes: [], runs: [], events: [], supplierId: "s1", currency: "INR", from: "2026-04-01", to: "2026-12-22", ...over });
const refs = (s: ReturnType<typeof make>) => s.rows.map((r) => r.reference);

describe("vendorStatement edges (R6, ADR-217)", () => {
  it("AC1: invoice, acknowledged debit note, paid run run up then net to 0", () => {
    const s = make({ invoices: [invoice()], notes: [note()], runs: [run()] });
    expect(s.rows.map((r) => [r.kind, r.debit, r.credit, r.balance])).toEqual([
      ["invoice", 0, 1000, 1000],
      ["debit-note", 300, 0, 700],
      ["payment", 700, 0, 0],
    ]);
    expect(s.closing).toBe(0);
  });

  it("AC1: every non-draft invoice status counts; only draft is left out", () => {
    const statuses = ["approved", "paid", "matched", "difference", "on-hold"] as const;
    const s = make({ invoices: [invoice({ status: "draft", number: "INV-D" }), ...statuses.map((status, n) => invoice({ status, number: `INV-${n}` }))] });
    expect(refs(s)).not.toContain("INV-D");
    expect(s.closing).toBe(1000 * statuses.length);
  });

  it("AC1: draft, approved, file-generated and cancelled runs are left out; a paid run's other suppliers are not ours", () => {
    const other = run({}, 500, "s2", "PMT-S2");
    const s = make({ runs: [run({ status: "draft" }), run({ status: "approved" }), run({ status: "file-generated" }), run({ status: "cancelled" }), other] });
    expect(s).toEqual({ opening: 0, rows: [], closing: 0 });
  });

  it("AC1: a raised note is out, an acknowledged or settled one is in", () => {
    expect(make({ notes: [note({ status: "raised" })] }).rows).toEqual([]);
    expect(make({ notes: [note({ status: "acknowledged" })] }).closing).toBe(-300);
    expect(make({ notes: [note({ status: "settled" })] }).closing).toBe(-300);
  });

  it("AC1: a credit-note request counts only once credited; a goods return never counts", () => {
    expect(make({ notes: [note({ type: "credit-note-request" }), note({ type: "credit-note-request", credited: false })] }).rows).toEqual([]);
    expect(make({ notes: [note({ type: "goods-return" }), note({ type: "goods-return", status: "settled" })] }).rows).toEqual([]);
    const credited = make({ notes: [note({ type: "credit-note-request", credited: true, number: "CNR-1" })] });
    expect(credited.rows.map((r) => [r.kind, r.reference, r.debit])).toEqual([["credit-note-request", "CNR-1", 300]]);
  });

  it("addendum 1: a refunded debit note nets to 0, with the refund row on the refund date", () => {
    const s = make({ notes: [note({ status: "settled" })], events: [refund("2026-06-10", "n1")] });
    expect(s.rows.map((r) => [r.date, r.kind, r.reference, r.debit, r.credit, r.balance])).toEqual([
      ["2026-05-02", "debit-note", "DN-1", 300, 0, -300],
      ["2026-06-10", "refund", "DN-1", 0, 300, 0],
    ]);
  });

  it("addendum 1: an applied credit (settlement) adds no row; a refund of a goods return or another supplier's credit adds none", () => {
    const s = make({
      notes: [note({ id: "gr", type: "goods-return", status: "settled", number: "GR-1" }), note({ id: "x", supplierId: "s2", number: "DN-X" })],
      events: [{ kind: "settlement", date: "2026-06-01", creditIds: ["gr", "x"] }, refund("2026-06-02", "gr"), refund("2026-06-03", "x")],
    });
    expect(s.rows).toEqual([]);
  });

  it("AC1: the opening is built from rows before From, including a refund before From", () => {
    const s = make({
      invoices: [invoice()],
      notes: [note({ status: "settled" })],
      events: [refund("2026-05-20", "n1")],
      runs: [run({ paidOn: "2026-06-01" }, 1000)],
      from: "2026-06-01",
    });
    // 1000 - 300 + 300 = 1000 before From; the payment on From is in the range.
    expect(s.opening).toBe(1000);
    expect(s.rows.map((r) => [r.kind, r.balance])).toEqual([["payment", 0]]);
    expect(s.closing).toBe(0);
  });

  it("both range ends are inclusive; a row a day either side is out of the rows", () => {
    const invoices = ["2026-05-31", "2026-06-01", "2026-06-30", "2026-07-01"].map((invoiceDate, n) => invoice({ invoiceDate, number: `INV-${n}`, totalMinor: 10 ** n }));
    const s = make({ invoices, from: "2026-06-01", to: "2026-06-30" });
    expect(refs(s)).toEqual(["INV-1", "INV-2"]);
    expect([s.opening, s.closing]).toEqual([1, 111]);
  });

  it("addendum 1: same day orders invoices, notes, payments, refunds, then number", () => {
    const day = "2026-05-05";
    const s = make({
      invoices: [invoice({ invoiceDate: day, number: "INV-9" }), invoice({ invoiceDate: day, number: "INV-1" })],
      notes: [note({ id: "a", number: "DN-2", raisedOn: day, status: "settled" }), note({ id: "b", type: "advance", number: "ADV-1", raisedOn: day })],
      runs: [run({ paidOn: day }, 5, "s1", "PMT-B"), run({ paidOn: day }, 5, "s1", "PMT-A")],
      events: [refund(day, "a")],
    });
    expect(s.rows.map((r) => [r.kind, r.reference])).toEqual([
      ["invoice", "INV-1"],
      ["invoice", "INV-9"],
      ["advance", "ADV-1"],
      ["debit-note", "DN-2"],
      ["payment", "PMT-A"],
      ["payment", "PMT-B"],
      ["refund", "DN-2"],
    ]);
  });

  it("AC1: two currencies give two separate statements; a run in the other currency is not counted", () => {
    const input = {
      invoices: [invoice(), invoice({ id: "u", number: "INV-U", currency: "USD", totalMinor: 50 })],
      notes: [note({ currency: "USD", totalMinor: 20 })],
      runs: [run({ currency: "USD" }, 30)],
    };
    const inr = make(input);
    const usd = make({ ...input, currency: "USD" });
    expect(refs(inr)).toEqual(["INV-1"]);
    expect(inr.closing).toBe(1000);
    expect(refs(usd)).toEqual(["INV-U", "DN-1", "PMT-1"]);
    expect(usd.closing).toBe(0);
  });

  it("AC4: nothing in range gives the opening only, with closing = opening", () => {
    const s = make({ invoices: [invoice()], notes: [note()], from: "2026-10-01", to: "2026-10-31" });
    expect(s).toEqual({ opening: 700, rows: [], closing: 700 });
  });

  it("an empty book is all zeros, never -0", () => {
    const empty = make();
    expect(Object.is(empty.opening, 0) && Object.is(empty.closing, 0)).toBe(true);
    const netted = make({ invoices: [invoice({ totalMinor: 300 })], notes: [note()], from: "2026-12-01" });
    expect(Object.is(netted.opening, 0)).toBe(true);
    expect(Object.is(netted.closing, 0)).toBe(true);
  });

  it("From after To gives no rows and closing = opening", () => {
    const s = make({ invoices: [invoice()], from: "2026-06-01", to: "2026-05-01" });
    expect(s).toEqual({ opening: 1000, rows: [], closing: 1000 });
  });
});
