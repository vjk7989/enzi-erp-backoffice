import { describe, expect, it } from "vitest";

import type { CreditNote } from "../sales/invoice";
import type { TrialRow } from "./journal";
import {
  customerStatementRows,
  CustomerReceiptSchema,
  freeForCredit,
  oldestFirst,
  openInvoices,
  owedMinor,
  receiptProblem,
  receivableCheck,
  unusedMinor,
  type CustomerReceipt,
  type ReceiptCheck,
  type ReceiptDraft,
  type ReceivableInvoice,
} from "./receivables";
import { runningStatement } from "./vendor-statement";

// E26.6: expected values are worked out by hand from the epic (R8-R16, section 4). Totals are rupees, receipts are paise.
const TODAY = "2026-12-19";
const inv = (id: string, total: number, extra: Partial<ReceivableInvoice> = {}) =>
  ({ id, number: `N-${id}`, date: "2026-12-19", dueOn: "2027-01-18", customerId: "c1", refType: "business-delivery", totals: { total }, ...extra }) as ReceivableInvoice;
const note = (number: string, of: string, total: number, date = "2026-12-19") => ({ number, date, originalInvoiceNumber: `N-${of}`, totals: { total } }) as CreditNote;
const rct = (n: number, amountMinor: number, uses: Record<string, number>, extra: Partial<CustomerReceipt> = {}): CustomerReceipt => ({
  id: `r${n}`, number: `RCT-00000${n}`, createdAt: "", updatedAt: "", customerId: "c1", kind: "receipt", on: TODAY, amountMinor, ledgerCode: "1100",
  allocations: Object.entries(uses).map(([invoiceId, a]) => ({ invoiceId, amountMinor: a })), ...extra,
});
const bounced = { on: "2026-12-21", reason: "Bounced", by: "Farah" };

describe("open invoices", () => {
  it("overdue is due before today: yesterday comes first, due today does not, and a paid late invoice is not overdue", () => {
    const invoices = [
      inv("paid", 100, { dueOn: "2026-12-01" }),
      inv("today", 100, { dueOn: TODAY }),
      inv("late", 100, { dueOn: "2026-12-18" }),
    ];
    const open = openInvoices(invoices, [], [rct(1, 10_000, { paid: 10_000 })], TODAY);
    // "paid" was due first of all, but nothing is open on it, so only "late" goes to the top.
    expect(open.map((i) => i.id)).toEqual(["late", "paid", "today"]);
  });

  it("orders one due date by number", () => {
    expect(openInvoices([inv("B", 1), inv("A", 1)], [], [], TODAY).map((i) => i.id)).toEqual(["A", "B"]);
  });

  it("leaves out web and till invoices and old rows without a customer or a due date", () => {
    const old = [inv("web", 500, { refType: "order" }), inv("no-customer", 500, { customerId: undefined }), inv("no-due", 500, { dueOn: undefined })];
    expect(openInvoices([...old, inv("A", 100)], [note("CN1", "web", 100)], [], TODAY)).toEqual([
      { id: "A", number: "N-A", customerId: "c1", date: TODAY, dueOn: "2027-01-18", totalMinor: 10_000, creditedMinor: 0, receivedMinor: 0, openMinor: 10_000 },
    ]);
    expect(customerStatementRows("c1", old, [note("CN1", "web", 100)], [])).toEqual([]);
  });

  it("keeps paise exact over several credit notes and part receipts", () => {
    // 1,049.99 - 0.10 - 0.20 - 1,049.68 = 0.01
    const [a] = openInvoices([inv("A", 1049.99)], [note("CN1", "A", 0.1), note("CN2", "A", 0.2)], [rct(1, 104_960, { A: 104_960 }), rct(2, 8, { A: 8 })], TODAY);
    expect(a).toMatchObject({ totalMinor: 104_999, creditedMinor: 30, receivedMinor: 104_968, openMinor: 1 });
  });
});

describe("unused money and what is owed", () => {
  it("an advance puts the customer ahead; a write-off and a cancelled receipt have no unused money", () => {
    expect(unusedMinor(rct(1, 8_400_000, {}))).toBe(8_400_000);
    expect(unusedMinor(rct(2, 2_560_000, { A: 2_560_000 }, { kind: "write-off" }))).toBe(0);
    expect(unusedMinor(rct(3, 5_000_000, {}, { cancelled: bounced }))).toBe(0);
    expect(owedMinor("c1", [], [rct(1, 8_400_000, {}), rct(4, 900, {}, { customerId: "c2" })])).toBe(-8_400_000);
  });

  it("splitting a receipt later does not change what is owed (R11)", () => {
    const owed = (r: CustomerReceipt) => owedMinor("c1", openInvoices([inv("A", 84_000)], [], [r], TODAY), [r]);
    expect(owed(rct(1, 5_000_000, {}))).toBe(3_400_000);
    expect(owed(rct(1, 5_000_000, { A: 5_000_000 }))).toBe(3_400_000);
  });
});

describe("the statement and 1200 agree with what is owed", () => {
  const invoices = [inv("A", 84_000), inv("B", 50_000, { date: "2026-12-20", dueOn: "2027-02-02" }), inv("Z", 1_000, { customerId: "c2" })];
  const notes = [note("CN1", "A", 8_400, "2026-12-20")];
  const receipts = [
    rct(1, 5_000_000, { A: 5_000_000 }),
    rct(2, 1_000_000, { B: 1_000_000 }, { on: "2026-12-20", cancelled: bounced }),
    rct(3, 2_560_000, { A: 2_560_000 }, { kind: "write-off", on: "2026-12-21", ledgerCode: "6600", note: "Closed" }),
    rct(4, 6_000_000, { B: 5_000_000 }, { on: "2026-12-21" }),
  ];
  const open = openInvoices(invoices, notes, receipts, "2026-12-21");

  it("closes at the owed amount with a cancellation, a write-off, a credit note and an advance", () => {
    // 84,000 + 50,000 - 8,400 - 50,000 - 10,000 + 10,000 - 25,600 - 60,000 = -10,000
    const s = runningStatement(customerStatementRows("c1", invoices, notes, receipts), "2026-12-20", "2026-12-21", "debit");
    expect(s.opening).toBe(3_400_000);
    expect(s.closing).toBe(-1_000_000);
    expect(owedMinor("c1", open, receipts)).toBe(-1_000_000);
  });

  it("checks 1200 over all customers, shows a difference, and copes with no 1200 row", () => {
    const row = (closing: number) => [{ code: "1100", closing: 5 }, { code: "1200", closing }] as TrialRow[];
    // -10,000 for c1 and +1,000 for c2
    expect(receivableCheck(row(-900_000), open, receipts)).toEqual({ gl: -900_000, subledger: -900_000, difference: 0 });
    expect(receivableCheck(row(-899_999), open, receipts).difference).toBe(1);
    expect(receivableCheck([], [], [])).toEqual({ gl: 0, subledger: 0, difference: 0 });
  });

  it("orders one day: invoice, credit note, receipt or write-off, cancellation, then number", () => {
    const rows = customerStatementRows(
      "c1",
      [inv("B", 10), inv("A", 10)],
      [note("AA-CN", "A", 1)],
      [
        rct(3, 100, {}),
        rct(2, 100, { A: 100 }, { kind: "write-off" }),
        rct(1, 100, {}, { cancelled: { ...bounced, on: TODAY } }),
      ],
    );
    expect(rows.map((r) => [r.kind, r.reference, r.debit, r.credit])).toEqual([
      ["invoice", "N-A", 1_000, 0],
      ["invoice", "N-B", 1_000, 0],
      ["credit-note", "AA-CN", 0, 100],
      ["receipt", "RCT-000001", 0, 100],
      ["write-off", "RCT-000002", 0, 100],
      ["receipt", "RCT-000003", 0, 100],
      ["cancellation", "RCT-000001", 100, 0],
    ]);
  });
});

describe("the suggested split", () => {
  const open = openInvoices([inv("late", 100, { dueOn: "2026-12-01" }), inv("A", 25_600), inv("B", 50_000, { dueOn: "2027-02-02" })], [], [rct(1, 10_000, { late: 10_000 })], TODAY);

  it("skips a paid invoice, stops exactly at the money, and leaves the rest as an advance", () => {
    expect(oldestFirst(2_560_000, open)).toEqual([{ invoiceId: "A", amountMinor: 2_560_000 }]);
    expect(oldestFirst(2_560_001, open)).toEqual([{ invoiceId: "A", amountMinor: 2_560_000 }, { invoiceId: "B", amountMinor: 1 }]);
    expect(oldestFirst(9_000_000, open).reduce((s, a) => s + a.amountMinor, 0)).toBe(7_560_000);
    expect(oldestFirst(0, open)).toEqual([]);
    expect(oldestFirst(100, [])).toEqual([]);
  });
});

describe("what stops a receipt or a write-off", () => {
  const ctx = (role: string | null = "finance", extra: Partial<ReceiptCheck> = {}): ReceiptCheck => ({
    user: role === null ? null : ({ role } as ReceiptCheck["user"]),
    today: TODAY,
    open: openInvoices([inv("A", 256), inv("B", 500), inv("other", 100, { customerId: "c2" })], [], [], TODAY),
    bankAccounts: [{ companyId: "co-in", ledgerCode: "1100" }, { companyId: "co-sg", ledgerCode: "1150" }],
    ...extra,
  });
  const draft = (extra: Partial<ReceiptDraft> = {}): ReceiptDraft => ({ customerId: "c1", kind: "receipt", on: TODAY, amountMinor: 50_000, ledgerCode: "1100", allocations: [{ invoiceId: "A", amountMinor: 25_600 }], ...extra });
  const off = (extra: Partial<ReceiptDraft> = {}) => draft({ kind: "write-off", amountMinor: 25_600, ledgerCode: "6600", note: "Closed down", ...extra });
  const uses = (...rows: [string, number][]) => rows.map(([invoiceId, amountMinor]) => ({ invoiceId, amountMinor }));

  it("rights: finance and the founder take receipts, only the founder writes off", () => {
    expect(receiptProblem(draft(), ctx("finance"))).toBeUndefined();
    expect(receiptProblem(draft(), ctx("founder"))).toBeUndefined();
    for (const role of ["auditor", "support", "warehouse", null]) expect(receiptProblem(draft(), ctx(role)), String(role)).toMatch(/finance or the founder/);
    expect(receiptProblem(off(), ctx("founder"))).toBeUndefined();
    expect(receiptProblem(off(), ctx("finance"))).toMatch(/Only the founder/);
  });

  it("amount and date: zero, below zero, part of a paisa, tomorrow and a date that does not exist", () => {
    for (const amountMinor of [0, -1, 0.5, Number.NaN]) expect(receiptProblem(draft({ amountMinor, allocations: [] }), ctx()), String(amountMinor)).toBeDefined();
    expect(receiptProblem(draft({ amountMinor: 1, allocations: [] }), ctx())).toBeUndefined();
    expect(receiptProblem(draft({ on: "2026-12-20" }), ctx())).toBeDefined();
    expect(receiptProblem(draft({ on: "2026-11-31" }), ctx())).toBeDefined();
    expect(receiptProblem(draft({ on: "" }), ctx())).toBeDefined();
  });

  it("takes only a bank account of the India company", () => {
    expect(receiptProblem(draft({ ledgerCode: "1150" }), ctx())).toMatch(/India/);
    expect(receiptProblem(draft({ ledgerCode: "" }), ctx())).toMatch(/India/);
  });

  it("never more on an invoice than is open, nor more used than received (R12), one paisa either side", () => {
    expect(receiptProblem(draft({ allocations: uses(["A", 25_601]) }), ctx())).toBeDefined();
    expect(receiptProblem(draft({ allocations: uses(["A", 25_600], ["B", 24_400]) }), ctx())).toBeUndefined();
    expect(receiptProblem(draft({ allocations: uses(["A", 25_600], ["B", 24_401]) }), ctx())).toBeDefined();
    expect(receiptProblem(draft({ allocations: uses(["A", 20_000], ["A", 20_000]) }), ctx())).toBeDefined();
    expect(receiptProblem(draft({ allocations: uses(["A", 100], ["B", -100]) }), ctx())).toBeDefined();
    expect(receiptProblem(draft({ allocations: uses(["other", 100]) }), ctx())).toMatch(/another customer/);
    expect(receiptProblem(draft({ allocations: uses(["gone", 100]) }), ctx())).toBeDefined();
  });

  it("a write-off needs a reason and one invoice, and takes exactly what is open (R14)", () => {
    const founder = ctx("founder");
    expect(receiptProblem(off({ note: "  " }), founder)).toBeDefined();
    expect(receiptProblem(off({ note: undefined }), founder)).toBeDefined();
    expect(receiptProblem(off({ allocations: [] }), founder)).toBeDefined();
    expect(receiptProblem(off({ amountMinor: 75_600, allocations: uses(["A", 25_600], ["B", 50_000]) }), founder)).toBeDefined();
    expect(receiptProblem(off({ amountMinor: 25_599, allocations: uses(["A", 25_599]) }), founder)).toBeDefined();
    expect(receiptProblem(off({ amountMinor: 25_601 }), founder)).toBeDefined();
  });
});

describe("making room for a credit note", () => {
  it("takes the newest receipt first, by date then number, keeps its other invoices, and stops at the excess", () => {
    const receipts = [
      rct(1, 3_000_000, { A: 3_000_000 }, { on: "2026-12-10" }),
      rct(2, 5_000_000, { A: 5_000_000 }, { on: "2026-12-10" }),
      rct(3, 200_000, { A: 100_000, B: 100_000 }, { on: "2026-12-12" }),
      rct(4, 900_000, { A: 900_000 }, { on: "2026-12-13", cancelled: bounced }),
    ];
    const invoices = [inv("A", 84_000), inv("B", 5_000)];
    // Open 84,000 - 81,000 = 3,000; a note of 8,400 needs 5,400: 1,000 from the newest, 4,400 from RCT-000002.
    const [a] = openInvoices(invoices, [], receipts, TODAY);
    const freed = freeForCredit(a, 840_000, receipts);
    expect(freed).toEqual([
      { receiptId: "r3", allocations: [{ invoiceId: "B", amountMinor: 100_000 }] },
      { receiptId: "r2", allocations: [{ invoiceId: "A", amountMinor: 4_560_000 }] },
    ]);
    const after = receipts.map((r) => ({ ...r, allocations: freed.find((f) => f.receiptId === r.id)?.allocations ?? r.allocations }));
    expect(openInvoices(invoices, [note("CN1", "A", 8_400)], after, TODAY)[0].openMinor).toBe(0);
    expect(receipts[2].allocations).toHaveLength(2);
  });

  it("frees nothing when the note fits in what is open, and one paisa when it is one over", () => {
    const receipts = [rct(1, 5_000_000, { A: 5_000_000 })];
    const [a] = openInvoices([inv("A", 84_000)], [], receipts, TODAY);
    expect(freeForCredit(a, 3_400_000, receipts)).toEqual([]);
    expect(freeForCredit(a, 3_400_001, receipts)).toEqual([{ receiptId: "r1", allocations: [{ invoiceId: "A", amountMinor: 4_999_999 }] }]);
  });
});

it("a stored receipt holds whole paise above zero and a cancellation with a reason", () => {
  expect(CustomerReceiptSchema.safeParse(rct(1, 100, {})).success).toBe(true);
  expect(CustomerReceiptSchema.safeParse(rct(1, 0.5, {})).success).toBe(false);
  expect(CustomerReceiptSchema.safeParse(rct(1, 100, { A: 0 })).success).toBe(false);
  expect(CustomerReceiptSchema.safeParse(rct(1, 100, {}, { cancelled: { ...bounced, reason: "" } })).success).toBe(false);
});
