import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { quoteRepo } from "../quotes/data";
import { ReceiptDetail } from "../receipts/receipt-detail";
import { requisitionRepo } from "../requisitions/data";
import { RequisitionDetail } from "../requisitions/detail";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { PO_212, renderAs } from "./test-utils";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const poCount = async () => (await poRepo.list({ pageSize: 1000 })).total;

describe("PO prefill from ?fromQuote=", () => {
  it("takes currency, rate to rupees and payment terms from the awarded quote and supplier", async () => {
    const rfq = (await quoteRepo.get("rfq-004"))!;
    await quoteRepo.update("rfq-004", {
      quotes: rfq.quotes.map((q) => (q.supplierId === "sup-kavya" ? { ...q, currency: "USD", fxToInr: 83.6, rates: { l1: 3.55 } } : q)),
    });
    search = "fromQuote=rfq-004";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("3.55");
    expect(screen.getByRole("combobox", { name: "Currency" })).toHaveTextContent("USD");
    expect(screen.getByLabelText("Rate to rupees")).toHaveValue("83.6");
    expect(screen.getByLabelText("Payment terms")).toHaveValue("Net 30 days after delivery");
    expect(screen.getByLabelText("What it is for")).not.toHaveValue("");
  });

  it("refuses a quote that is still collecting quotes (not awarded)", async () => {
    search = "fromQuote=rfq-001";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByText(/not (been |yet )?awarded/i)).toBeInTheDocument();
  });

  it("refuses a cancelled quote request", async () => {
    search = "fromQuote=rfq-005";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByText(/not (been |yet )?awarded|cancelled/i)).toBeInTheDocument();
  });

  it("never prefills supplier or note from a quote that is not awarded", async () => {
    search = "fromQuote=rfq-001";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeInTheDocument();
    expect(screen.getByLabelText("Notes for the supplier")).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Supplier" })).not.toHaveTextContent(/Shree|Bursa|Kavya/);
  });

  it("an unknown quote id prefills nothing", async () => {
    search = "fromQuote=rfq-nope";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeInTheDocument();
    expect(screen.getByLabelText("Notes for the supplier")).toHaveValue("");
  });
});

describe("PO prefill from ?fromRequisition=", () => {
  it("copies material lines and says the free-text line was skipped", async () => {
    search = "fromRequisition=req-001"; // one material line, one free-text line
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Quantity, line 1")).toHaveValue("300");
    expect(screen.getByLabelText("Due date, line 1")).toHaveValue("2027-01-10");
    expect(screen.queryByLabelText("Quantity, line 2")).not.toBeInTheDocument();
    expect(screen.getByText(/1 free-text line was not copied/)).toBeInTheDocument();
    expect(screen.getByLabelText("Notes for the supplier")).toHaveValue("Raised from requisition REQ-000001.");
  });

  it("a requisition of only free-text lines leaves one blank line and says the line was skipped", async () => {
    search = "fromRequisition=req-007"; // one free-text line only
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Quantity, line 1")).toHaveValue("");
    expect(screen.getByText(/1 free-text line was not copied/)).toBeInTheDocument();
  });

  it("a second order from an already-converted requisition does not convert it again", async () => {
    search = "fromRequisition=req-006";
    const before = (await requisitionRepo.get("req-006"))!.history.length;
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Quantity, line 1");
    await pick("Supplier", /^Shree Textiles Surat/);
    await pick("Deliver to", /^Kavya Apparels Tiruppur/);
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "500" } });
    fireEvent.change(screen.getByLabelText("Rate, line 2"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const req = (await requisitionRepo.get("req-006"))!;
    expect(req.status).toBe("converted");
    expect(req.history).toHaveLength(before);
  });

  it("leaving the form without saving creates no order and leaves the requisition approved", async () => {
    search = "fromRequisition=req-003";
    const before = await poCount();
    const { unmount } = renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Quantity, line 1");
    unmount();
    expect(await poCount()).toBe(before);
    expect((await requisitionRepo.get("req-003"))!.status).toBe("approved");
  });
});

describe("Requisition after conversion (restores the deleted 'cannot be done twice' check)", () => {
  it("a converted requisition offers neither 'Raise a purchase order' nor 'Ask suppliers for quotes'", async () => {
    renderAs(<RequisitionDetail id="req-006" />, "usr-sujith");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Raise a purchase order" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" })).not.toBeInTheDocument();
  });

  it("after the order is saved, the requisition detail no longer offers to raise it", async () => {
    search = "fromRequisition=req-003";
    const { unmount } = renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Quantity, line 1");
    await pick("Supplier", /^Shree Textiles Surat/);
    await pick("Deliver to", /^Kavya Apparels Tiruppur/);
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "210" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    unmount();
    renderAs(<RequisitionDetail id="req-003" />, "usr-sujith");
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Raise a purchase order" })).not.toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "Ask suppliers for quotes" })).not.toBeInTheDocument();
  });
});

describe("Credit-note and return links", () => {
  it("PO-IN-000212's credit note goes to the returns form with po and kind=short, and records nothing on the order", async () => {
    const before = (await poRepo.get(PO_212))!.history.length;
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    const link = await screen.findByRole("link", { name: "Ask for a credit note" });
    expect(link).toHaveAttribute("href", "/buying/returns/new?po=po-in-000212&kind=short");
    fireEvent.click(link);
    expect(toast).not.toHaveBeenCalled();
    expect((await poRepo.get(PO_212))!.history).toHaveLength(before);
  });

  it("a posted receipt links to the returns form for that receipt", async () => {
    renderAs(<ReceiptDetail id="rcp-000001" />);
    expect(await screen.findByRole("link", { name: "Send goods back" })).toHaveAttribute("href", "/buying/returns/new?receipt=rcp-000001");
  });

  it("a draft receipt has nothing to send back", async () => {
    renderAs(<ReceiptDetail id="rcp-000016" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Send goods back" })).not.toBeInTheDocument();
  });
});
