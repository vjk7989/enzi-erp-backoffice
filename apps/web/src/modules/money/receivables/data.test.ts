import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { issueTaxInvoice } from "../../selling/tax-invoices/data";
import { cancelReceipt, receiptRepo, saveReceipt, splitReceipt, writeOff } from "./data";

const AT = "2026-12-19T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-sujith", name: "Sujith", role: "founder" }, at: AT };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
});

const invoice = () =>
  issueTaxInvoice({
    series: "B", locationId: "loc-bhiwandi", date: "2026-12-19", recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
    lines: [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 100, unitPrice: 800 }], refType: "business-delivery", refId: "BO-000001-1", netPrices: true, customerId: "c1", dueOn: "2027-01-18",
  });
const input = (invoiceId: string, amountMinor: number, reference: string) => ({ customerId: "c1", on: "2026-12-19", amountMinor, ledgerCode: "1100", reference, allocations: [{ invoiceId, amountMinor }] });

describe("receipts", () => {
  it("never overfills an invoice, opens it again on cancel, then writes off the rest", async () => {
    const { id } = await invoice();
    const [a, b] = await Promise.all([saveReceipt(input(id, 6_000_000, "a"), finance), saveReceipt(input(id, 6_000_000, "b"), finance)]);
    expect(a.ok).toBe(true);
    expect(b).toEqual({ ok: false, error: "₹60,000.00 is more than the ₹24,000.00 open on MH-B-2627-000001." });
    expect((await cancelReceipt("rct-000001", "Cheque bounced", finance)).ok).toBe(true);
    expect((await saveReceipt({ ...input(id, 5_000_000, "c"), allocations: [] }, finance)).ok).toBe(true);
    expect((await splitReceipt("rct-000002", [{ invoiceId: id, amountMinor: 5_000_000 }], finance)).ok).toBe(true);
    expect((await writeOff(id, "Closed down", finance)).ok).toBe(false);
    const w = await writeOff(id, "Closed down", founder);
    expect(w.ok && w.receipt.amountMinor).toBe(3_400_000);
    expect((await receiptRepo.list({ pageSize: 10 })).items).toHaveLength(3);
  });

  it("does not write off while the customer has unused money", async () => {
    const { id } = await invoice();
    expect((await saveReceipt({ ...input(id, 100_000, "a"), allocations: [] }, finance)).ok).toBe(true);
    expect(await writeOff(id, "Closed down", founder)).toEqual({ ok: false, error: "Use this customer's advance of ₹1,000.00 on an invoice first, then write off what is left." });
    expect((await splitReceipt("rct-000001", [{ invoiceId: id, amountMinor: 100_000 }], finance)).ok).toBe(true);
    expect((await writeOff(id, "Closed down", founder)).ok).toBe(true);
  });
});
