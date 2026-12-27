import { describe, expect, it } from "vitest";

import type { CreditNote, TaxInvoice } from "../sales/invoice";
import type { StockMovement } from "./post-stock";
import { postCogs } from "./post-stock";
import { postBusinessCreditNote, postBusinessInvoice, postCustomerReceipt, postReceiptCancel } from "./post-receivable";

const lines = (p: ReturnType<typeof postBusinessInvoice>) => ("draft" in p ? [p.draft.source !== "manual" && p.draft.source.key, p.draft.date, p.draft.lines.map((l) => [l.account, l.debit, l.credit])] : p.refusal);
const doc = (totals: object) => ({ id: "x1", number: "MH-B-2627-000001", date: "2026-12-19", totals }) as unknown as TaxInvoice & CreditNote;
const receipt = { id: "r1", number: "RCT-000001", kind: "receipt" as const, on: "2026-12-20", amountMinor: 5_000_000, ledgerCode: "1100" };

describe("section 4 journals", () => {
  it("invoice in and out of the state", () => {
    expect(lines(postBusinessInvoice(doc({ taxable: 80000, cgst: 2000, sgst: 2000, igst: 0, total: 84000 })))).toEqual([
      "business-invoice:x1", "2026-12-19", [["1200", 8_400_000, 0], ["4020", 0, 8_000_000], ["2200", 0, 200_000], ["2210", 0, 200_000]],
    ]);
    expect(lines(postBusinessInvoice(doc({ taxable: 80000, cgst: 0, sgst: 0, igst: 4000, total: 84000 })))).toEqual([
      "business-invoice:x1", "2026-12-19", [["1200", 8_400_000, 0], ["4020", 0, 8_000_000], ["2220", 0, 400_000]],
    ]);
  });

  it("credit note", () => {
    expect(lines(postBusinessCreditNote(doc({ taxable: 8000, cgst: 200, sgst: 200, igst: 0, total: 8400 })))).toEqual([
      "credit-note:x1", "2026-12-19", [["4050", 800_000, 0], ["2200", 20_000, 0], ["2210", 20_000, 0], ["1200", 0, 840_000]],
    ]);
  });

  it("receipt, bounce and write-off", () => {
    expect(lines(postCustomerReceipt(receipt))).toEqual(["customer-receipt:r1", "2026-12-20", [["1100", 5_000_000, 0], ["1200", 0, 5_000_000]]]);
    expect(lines(postReceiptCancel({ ...receipt, cancelled: { on: "2026-12-22" } }))).toEqual(["customer-receipt-cancel:r1", "2026-12-22", [["1200", 5_000_000, 0], ["1100", 0, 5_000_000]]]);
    expect(lines(postCustomerReceipt({ ...receipt, kind: "write-off", amountMinor: 2_560_000 }))).toEqual(["customer-write-off:r1", "2026-12-20", [["6600", 2_560_000, 0], ["1200", 0, 2_560_000]]]);
    expect(lines(postReceiptCancel(receipt))).toBe("Receipt RCT-000001 cancelled: it is not cancelled.");
  });

  it("cost of goods delivered and returned", () => {
    const row = (kind: "sale" | "sale-return", refType: string, refId: string, qty: number) => ({ at: "2026-12-19", skuId: "s", qty, ownerId: "co-in", kind, refType, refId }) as StockMovement;
    const events = [{ companyId: "co-in", skuId: "s", date: "2026-12-01", qty: 100, kind: "receipt" as const, valueMinor: 3_200_000, seq: 1 }];
    const out = postCogs([row("sale", "business-delivery", "BO-000001-1", -100), row("sale-return", "business-return", "BO-000001-1-R1", 10)], events);
    expect("drafts" in out && out.drafts.map((d) => [d.source !== "manual" && d.source.key, d.lines.map((l) => [l.account, l.debit, l.credit])])).toEqual([
      ["cogs:BO-000001-1:co-in", [["5000", 3_200_000, 0], ["1300", 0, 3_200_000]]],
      ["cogs-return:BO-000001-1-R1:co-in", [["1300", 320_000, 0], ["5000", 0, 320_000]]],
    ]);
  });
});
