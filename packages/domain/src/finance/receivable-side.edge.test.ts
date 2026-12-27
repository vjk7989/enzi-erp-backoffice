// E25.2 edges: one ageing and one running balance for both sides. The supplier figures are worked out by hand; the customer
// side takes advances as negatives under Not due and raises the balance on the debit side.
import { describe, expect, it } from "vitest";

import { ageingOf, apAgeing, type PayableInvoice, type PayableNote } from "./payables";
import { runningStatement, vendorStatement } from "./vendor-statement";

const TODAY = "2026-12-27";
const inv = (id: string, over: Partial<PayableInvoice & { invoiceDate: string }> = {}) => ({
  id, number: `INV-${id}`, supplierId: "s1", poId: "po1", invoiceDate: "2026-04-01", dueDate: TODAY, status: "approved" as const, currency: "INR", totalMinor: 1000, ...over,
});
const note = (id: string, over: Partial<PayableNote> = {}): PayableNote => ({
  id, number: `DN-${id}`, supplierId: "s1", type: "debit-note", status: "acknowledged", raisedOn: TODAY, currency: "INR", totalMinor: 100, ...over,
});
const row = (date: string, debit: number, credit: number) => ({ date, debit, credit });

describe("supplier side is unchanged (E25.2 AC1)", () => {
  it("ageing: two currencies, credits larger than bills, suppliers in id order, and only the old fields", () => {
    const ageing = apAgeing(
      [
        inv("1", { supplierId: "s2", currency: "USD", dueDate: "2026-11-27", totalMinor: 700 }), // 30 days
        inv("2", { supplierId: "s2", dueDate: "2026-11-26", totalMinor: 1000 }), // 31 days
        inv("3", { supplierId: "s1", dueDate: "2026-09-27", totalMinor: 50 }), // 91 days
      ],
      [note("1", { supplierId: "s2", raisedOn: "2026-11-26", totalMinor: 1500 }), note("2", { supplierId: "s1", type: "advance", totalMinor: 80 })],
      TODAY,
    );
    const zero = { notDue: 0, d1to30: 0, d31to60: 0, d61to90: 0, d90plus: 0, total: 0 };
    // toStrictEqual: a leaked `parties` or `partyId` fails.
    expect(ageing).toStrictEqual([
      {
        currency: "INR",
        suppliers: [
          { ...zero, supplierId: "s1", notDue: -80, d90plus: 50, total: -30 },
          { ...zero, supplierId: "s2", d31to60: -500, total: -500 },
        ],
        totals: { ...zero, notDue: -80, d31to60: -500, d90plus: 50, total: -530 },
      },
      { currency: "USD", suppliers: [{ ...zero, supplierId: "s2", d1to30: 700, total: 700 }], totals: { ...zero, d1to30: 700, total: 700 } },
    ]);
  });

  it("statement: credits larger than bills before the period open below zero; same-day rows run on in document order", () => {
    const s = vendorStatement({
      invoices: [
        inv("0", { invoiceDate: "2026-03-31", totalMinor: 1000 }),
        inv("1", { totalMinor: 400 }),
        inv("9", { currency: "USD", totalMinor: 9999 }),
      ],
      notes: [note("0", { raisedOn: "2026-03-31", totalMinor: 2500 }), note("1", { type: "advance", raisedOn: "2026-04-01", totalMinor: 200 })],
      runs: [{ status: "paid", currency: "INR", paidOn: "2026-04-01", items: [{ supplierId: "s1", invoiceIds: ["1"], creditNoteIds: [], amountMinor: 300, reference: "PMT-1" }] }],
      events: [],
      supplierId: "s1", currency: "INR", from: "2026-04-01", to: "2026-04-30",
    });
    expect(s).toStrictEqual({
      opening: -1500,
      rows: [
        { date: "2026-04-01", kind: "invoice", reference: "INV-1", debit: 0, credit: 400, balance: -1100 },
        { date: "2026-04-01", kind: "advance", reference: "DN-1", debit: 200, credit: 0, balance: -1300 },
        { date: "2026-04-01", kind: "payment", reference: "PMT-1", debit: 300, credit: 0, balance: -1600 },
      ],
      closing: -1600,
    });
  });
});

describe("ageingOf for customers", () => {
  it("puts both sides of every bucket border in the right column (due today is not overdue, R16)", () => {
    const dues = ["2026-12-28", "2026-12-27", "2026-12-26", "2026-11-27", "2026-11-26", "2026-10-28", "2026-10-27", "2026-09-28", "2026-09-27"];
    const [inr] = ageingOf(dues.map((due, i) => ({ partyId: "c1", currency: "INR", due, minor: 10 ** i })), TODAY);
    expect(inr!.totals).toEqual({ notDue: 11, d1to30: 1100, d31to60: 110_000, d61to90: 11_000_000, d90plus: 100_000_000, total: 111_111_111 });
  });

  it("an advance dated today stays under Not due, does not eat the overdue amount, and may leave a customer below zero", () => {
    const [inr] = ageingOf(
      [
        { partyId: "c2", currency: "INR", due: TODAY, minor: -5000 },
        { partyId: "c1", currency: "INR", due: "2026-12-26", minor: 8000 },
        { partyId: "c1", currency: "INR", due: TODAY, minor: -8000 },
      ],
      TODAY,
    );
    expect(inr!.parties.map((p) => [p.partyId, p.notDue, p.d1to30, p.total])).toEqual([["c1", -8000, 8000, 0], ["c2", -5000, 0, -5000]]);
    expect(inr!.totals).toMatchObject({ notDue: -13000, d1to30: 8000, total: -5000 });
  });

  it("no rows give no currencies", () => expect(ageingOf([], TODAY)).toEqual([]));
});

describe("runningStatement on the debit side", () => {
  // Section 4: invoice 84,000; receipt 50,000; 10 pieces back 8,400; 25,600 open. Then the cheque bounces (R13).
  const rows = [
    { ...row("2026-12-19", 84_000_00, 0), document: "Tax invoice" },
    { ...row("2026-12-22", 0, 50_000_00), document: "Receipt" },
    { ...row("2026-12-22", 0, 8_400_00), document: "Credit note" },
    { ...row("2026-12-31", 50_000_00, 0), document: "Receipt cancelled" },
  ];

  it("runs the worked example, both period ends included, and keeps each row's own fields", () => {
    const s = runningStatement(rows, "2026-12-19", "2026-12-31", "debit");
    expect(s.opening).toBe(0);
    expect(s.rows.map((r) => [r.document, r.balance])).toEqual([
      ["Tax invoice", 84_000_00], ["Receipt", 34_000_00], ["Credit note", 25_600_00], ["Receipt cancelled", 75_600_00],
    ]);
    expect(s.closing).toBe(75_600_00);
    expect(rows[0]).not.toHaveProperty("balance");
  });

  it("a period with no rows closes at its opening and ignores later rows; no rows at all is 0, not -0", () => {
    expect(runningStatement(rows, "2026-12-23", "2026-12-30", "debit")).toEqual({ opening: 25_600_00, rows: [], closing: 25_600_00 });
    expect(runningStatement([], "2026-12-01", "2026-12-31", "debit")).toStrictEqual({ opening: 0, rows: [], closing: 0 });
  });

  it("an advance before the first invoice opens below zero", () => {
    const s = runningStatement([row("2026-11-30", 0, 500), row("2026-12-01", 300, 0)], "2026-12-01", "2026-12-31", "debit");
    expect([s.opening, s.closing]).toEqual([-500, -200]);
  });
});
