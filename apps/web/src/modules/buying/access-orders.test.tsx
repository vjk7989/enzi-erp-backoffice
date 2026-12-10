import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceDetail } from "./invoices/invoice-detail";
import { InvoiceForm } from "./invoices/invoice-form";
import { InvoiceList } from "./invoices/invoice-list";
import { PurchaseOrderDetail } from "./purchase-orders/po-detail";
import { PurchaseOrderForm } from "./purchase-orders/po-form";
import { PurchaseOrderList } from "./purchase-orders/po-list";
import { PO_212, renderAs } from "./purchase-orders/test-utils";
import { ReceiptDetail } from "./receipts/receipt-detail";
import { ReceiptForm } from "./receipts/receipt-form";
import { ReceiptList } from "./receipts/receipt-list";
import { ReturnDetail } from "./returns/return-detail";
import { ReturnForm } from "./returns/return-form";
import { ReturnList } from "./returns/return-list";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  search = "";
});

const AUDITOR = "usr-anil";
const SENTENCE = "You can view this but not change it.";
const noActions = (names: Array<string | RegExp>) => {
  for (const name of names) {
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
  }
};

describe("auditor reads everything and changes nothing", () => {
  it("purchase order list and detail", async () => {
    const { unmount } = renderAs(<PurchaseOrderList />, AUDITOR);
    await screen.findByText("PO-IN-000212");
    noActions([/New purchase order/]);
    unmount();
    renderAs(<PurchaseOrderDetail id={PO_212} />, AUDITOR);
    await screen.findByText("120 m did not arrive");
    noActions(["Ask for a credit note", "Change this order", "Cancel the remainder", "Accept the short delivery", "Record a delivery", "More"]);
  });

  it("purchase order form says so and shows no form, new and edit", async () => {
    const { unmount } = renderAs(<PurchaseOrderForm />, AUDITOR);
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    unmount();
    renderAs(<PurchaseOrderForm id="po-in-000218" />, AUDITOR);
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(screen.queryByLabelText("Rate, line 1")).not.toBeInTheDocument();
  });

  it("receipts: no record button, no post on a draft, form refused", async () => {
    const { unmount } = renderAs(<ReceiptList />, AUDITOR);
    await screen.findByText("GRN-000001");
    noActions([/Record a delivery/]);
    unmount();
    const { unmount: u2 } = renderAs(<ReceiptDetail id="rcp-000001" />, AUDITOR);
    await screen.findByRole("heading", { level: 1 });
    noActions(["Send goods back", "Post this receipt", "Delete draft"]);
    u2();
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />, AUDITOR);
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity received, line 1")).not.toBeInTheDocument();
  });

  it("invoices: no record link, no decisions on a difference, form refused", async () => {
    const { unmount } = renderAs(<InvoiceList />, AUDITOR);
    await screen.findByText("ST-2291");
    noActions([/Record an invoice/]);
    unmount();
    const { unmount: u2 } = renderAs(<InvoiceDetail id="inv-000001" />, AUDITOR);
    await screen.findByText(/billed that we cannot match/);
    noActions(["Ask for a credit note", "Approve and accept the difference", "Hold the payment", "Match it to the order"]);
    u2();
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, AUDITOR);
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(screen.queryByLabelText("Number on their invoice")).not.toBeInTheDocument();
  });

  it("returns: no raise link, no acknowledge or settle, form refused", async () => {
    const { unmount } = renderAs(<ReturnList />, AUDITOR);
    await screen.findByText("DN-000001");
    noActions([/New return or note/]);
    unmount();
    const { unmount: u2 } = renderAs(<ReturnDetail id="ret-dn-1" />, AUDITOR);
    await screen.findByRole("heading", { level: 1 });
    noActions(["Supplier acknowledged it", "Mark as settled"]);
    u2();
    renderAs(<ReturnForm />, AUDITOR);
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
  });
});

describe("one denied role per action", () => {
  it("po.raise: a designer gets the sentence instead of the form", async () => {
    renderAs(<PurchaseOrderForm />, "usr-kabir");
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
  });

  it("po.transition: finance sees a draft order but cannot send it", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000219" />, "usr-farah");
    await screen.findByRole("heading", { level: 1 });
    noActions([/^Send to/, "Cancel the order", "Change this order"]);
  });

  it("po.changePrice: sourcing cannot unlock price on a sent order (the field stays locked)", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi");
    expect(await screen.findByLabelText("Rate, line 1")).toBeDisabled();
  });

  it("receipt.post: finance cannot record a delivery", async () => {
    search = "po=po-in-000213";
    renderAs(<ReceiptForm />, "usr-farah");
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
  });

  it("invoice.match: warehouse cannot record an invoice", async () => {
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, "usr-rajesh");
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
  });

  it("invoice.decide: sourcing cannot approve or hold a matched invoice", async () => {
    renderAs(<InvoiceDetail id="inv-000006" />, "usr-aditi");
    await screen.findByRole("heading", { level: 1 });
    noActions(["Approve for payment", "Hold the payment", "Mark as paid"]);
  });

  it("return.raise: a designer cannot raise a note", async () => {
    renderAs(<ReturnForm />, "usr-kabir");
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
  });

  it("return.settle: warehouse can raise but cannot acknowledge or settle", async () => {
    renderAs(<ReturnDetail id="ret-dn-1" />, "usr-rajesh");
    await screen.findByRole("heading", { level: 1 });
    noActions(["Supplier acknowledged it", "Mark as settled"]);
  });
});
