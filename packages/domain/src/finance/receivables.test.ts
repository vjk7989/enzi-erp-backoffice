import { describe, expect, it } from "vitest";

import { customerStatementRows, freeForCredit, oldestFirst, openInvoices, owedMinor, receivableCheck, unusedMinor, type CustomerReceipt, type ReceivableInvoice } from "./receivables";
import type { CreditNote } from "../sales/invoice";
import { runningStatement } from "./vendor-statement";

const inv = (id: string, total: number, dueOn: string) => ({ id, number: id, date: "2026-12-19", dueOn, customerId: "c1", refType: "business-delivery", totals: { total } }) as ReceivableInvoice;
const note = (of: string, total: number) => ({ number: "CN1", date: "2026-12-19", originalInvoiceNumber: of, totals: { total } }) as CreditNote;
const receipt = (amountMinor: number, allocations: [string, number][], extra: Partial<CustomerReceipt> = {}): CustomerReceipt => ({
  id: "r1", number: "RCT-000001", createdAt: "", updatedAt: "", customerId: "c1", kind: "receipt", on: "2026-12-19", amountMinor, ledgerCode: "1100",
  allocations: allocations.map(([invoiceId, a]) => ({ invoiceId, amountMinor: a })), ...extra,
});

describe("receivables", () => {
  it("leaves 25,600 open and agrees with 1200 and the statement (section 4)", () => {
    const invoices = [inv("A", 84_000, "2027-01-18")];
    const notes = [note("A", 8_400)];
    const receipts = [receipt(5_000_000, [["A", 5_000_000]])];
    const open = openInvoices(invoices, notes, receipts, "2026-12-19");
    expect(open[0].openMinor).toBe(2_560_000);
    expect(owedMinor("c1", open, receipts)).toBe(2_560_000);
    expect(runningStatement(customerStatementRows("c1", invoices, notes, receipts), "2026-12-01", "2026-12-19", "debit").closing).toBe(2_560_000);
    expect(receivableCheck([{ code: "1200", closing: 2_560_000 } as never], open, receipts).difference).toBe(0);
  });

  it("splits 60,000 oldest due first", () => {
    const open = openInvoices([inv("B", 50_000, "2027-02-02"), inv("A", 25_600, "2027-01-18")], [], [], "2026-12-19");
    expect(oldestFirst(6_000_000, open)).toEqual([{ invoiceId: "A", amountMinor: 2_560_000 }, { invoiceId: "B", amountMinor: 3_440_000 }]);
  });

  it("frees 4,400 for a credit note of 8,400 on an invoice paid 80,000", () => {
    const invoices = [inv("A", 84_000, "2027-01-18")];
    const receipts = [receipt(8_000_000, [["A", 8_000_000]])];
    const [freed] = freeForCredit(openInvoices(invoices, [], receipts, "2026-12-19")[0], 840_000, receipts);
    const after = [{ ...receipts[0], allocations: freed.allocations }];
    expect(openInvoices(invoices, [note("A", 8_400)], after, "2026-12-19")[0].openMinor).toBe(0);
    expect(unusedMinor(after[0])).toBe(440_000);
  });

  it("opens the invoice again when the receipt is cancelled, and an invoice due today is not first as overdue", () => {
    const cancelled = receipt(100_000, [["B", 100_000]], { cancelled: { on: "2026-12-20", reason: "bounced", by: "F" } });
    const open = openInvoices([inv("A", 1_000, "2026-12-20"), inv("B", 1_000, "2026-12-19")], [], [cancelled], "2026-12-20");
    expect(open.map((i) => [i.id, i.openMinor])).toEqual([["B", 100_000], ["A", 100_000]]);
    expect(unusedMinor(cancelled)).toBe(0);
  });
});
