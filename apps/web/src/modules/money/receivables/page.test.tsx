import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { issueTaxInvoice } from "../../selling/tax-invoices/data";
import { Receivables } from "./page";
import { ReceiptForm } from "./receipt-form";
import { saveReceipt } from "./data";

vi.mock("next/navigation", () => ({ usePathname: () => "/money/receivables", useRouter: () => ({ push: vi.fn() }) }));

const AT = "2026-12-19T04:30:00.000Z";
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
  localStorage.clear();
});

const invoice = () =>
  issueTaxInvoice({
    series: "B", locationId: "loc-bhiwandi", date: "2026-12-19", recipient: { name: "Sample Traders", address: "1 Test Road" }, placeOfSupplyState: "MH",
    lines: [{ skuId: "sku-1", hsn: "6109", description: "Tee", qty: 100, unitPrice: 800 }], refType: "business-delivery", refId: "BO-000001-1", netPrices: true, customerId: "bc-001", dueOn: "2027-01-18",
  });

describe("receivables screens", () => {
  it("shows open, unused and owed, with the advance under Not due, and no buttons for the auditor", async () => {
    await invoice();
    const r = await saveReceipt({ customerId: "bc-001", on: "2026-12-19", amountMinor: 1_000_000, ledgerCode: "1100", allocations: [] }, { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT });
    expect(r.ok).toBe(true);
    localStorage.setItem(SESSION_KEY, "usr-anil");
    render(<Receivables />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Open invoices" });
    expect(await within(table).findByText("MH-B-2627-000001")).toBeInTheDocument();
    expect(screen.getByText("₹74,000.00")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /write off/i })).toBeNull();
    expect(screen.queryByRole("link", { name: "Record a receipt" })).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Ageing" }), { button: 0 });
    expect(await screen.findByRole("table", { name: "Receivables ageing in INR" })).toHaveTextContent("74000.00");
  });

  it("will not save a receipt without a customer", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<ReceiptForm />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Save receipt" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a customer.");
  });

  it("preselects the customer from the address", async () => {
    await invoice();
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<ReceiptForm customer="bc-001" />, { wrapper: AppProviders });
    expect(await screen.findByLabelText("Amount for MH-B-2627-000001")).toBeInTheDocument();
  });

  it("sorts the amount columns as numbers", async () => {
    await invoice();
    for (const amountMinor of [10_000_000, 500_000]) await saveReceipt({ customerId: "bc-001", on: "2026-12-19", amountMinor, ledgerCode: "1100", allocations: [] }, { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT });
    render(<Receivables />, { wrapper: AppProviders });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Receipts" }), { button: 0 });
    const table = await screen.findByRole("table", { name: "Receipts" });
    await within(table).findByText("RCT-000001");
    const rows = () => within(table).getAllByRole("row").slice(1).map((row) => row.textContent);
    // A number column sorts largest first on the first click.
    fireEvent.click(within(table).getByRole("button", { name: "Amount" }));
    expect(rows()[0]).toContain("₹1,00,000.00");
    fireEvent.click(within(table).getByRole("button", { name: "Amount" }));
    expect(rows()[0]).toContain("₹5,000.00");
  });
});
