import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "../purchase-orders/data";
import { renderAs } from "../purchase-orders/test-utils";
import { invoiceRepo, rejectInvoiceNow } from "./data";
import { InvoiceDetail } from "./invoice-detail";
import { InvoiceForm } from "./invoice-form";
import { InvoiceList } from "./invoice-list";

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  replace.mockClear();
  vi.mocked(toast).mockClear();
  search = "";
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const FARAH = "usr-farah";
const status = async (id: string) => (await invoiceRepo.get(id))!.status;

describe("InvoiceList", () => {
  it("shows invoices with supplier, order, amount and status, and says how many differ", async () => {
    renderAs(<InvoiceList />);
    const row = (await screen.findByText("ST-2291")).closest("tr")!;
    expect(row).toHaveTextContent("Shree Textiles Surat");
    expect(row).toHaveTextContent("PO-IN-000212");
    expect(row).toHaveTextContent("₹3,74,400");
    expect(row).toHaveTextContent("₹37,440");
    expect(row).toHaveTextContent("Difference to resolve");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("2 invoices differ from what we ordered and received");
    fireEvent.click(row);
    expect(push).toHaveBeenCalledWith("/buying/invoices/view?id=inv-000001");
  });

  it("filters by status in the URL and offers a primary 'Record an invoice' link", async () => {
    search = "status=paid";
    renderAs(<InvoiceList />);
    expect(await screen.findByText("SH-1187")).toBeInTheDocument();
    expect(screen.queryByText("ST-2291")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^On hold/ }));
    expect(replace).toHaveBeenCalledWith("/buying/invoices?status=on-hold");
    expect(screen.getByRole("link", { name: /Record an invoice/ })).toHaveAttribute("href", "/buying/invoices/new");
  });
});

describe("Rejecting an invoice", () => {
  it("rejects with a reason, takes it off the order and matches the later invoice again", async () => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...first } = (await invoiceRepo.get("inv-000001"))!;
    const later = await invoiceRepo.create({ ...first, number: "INV-000099", supplierRef: "ST-2300", invoiceDate: "2026-12-09", lines: first.lines.map((l) => ({ ...l, qty: 1080, rate: 312 })) });
    renderAs(<InvoiceDetail id="inv-000001" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.change(await screen.findByLabelText("Why is it rejected?"), { target: { value: "Billed goods never sent" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject it" }));
    await waitFor(async () => expect(await status(later.id)).toBe("matched"));
    expect(await status("inv-000001")).toBe("rejected");
    expect((await poRepo.get("po-in-000212"))!.lines[0]!.invoicedQty).toBe(1080);
    expect(await screen.findByText("Rejected: Billed goods never sent")).toBeInTheDocument();
  });

  it("cancels the order a bill made with its last bill, and leaves a raised service order alone", async () => {
    const ctx = { user: { id: FARAH, name: "Farah Khan", role: "finance" as const }, at: "2026-12-14T10:00:00.000Z" };
    await poRepo.update("po-in-000212", { kind: "service", status: "received" });
    await rejectInvoiceNow("inv-000001", "wrong", ctx);
    expect((await poRepo.get("po-in-000212"))!.status).toBe("received");

    await poRepo.update("po-in-000205", { kind: "service", status: "received", fromBill: true });
    await rejectInvoiceNow("inv-000006", "wrong", ctx);
    const po = (await poRepo.get("po-in-000205"))!;
    expect(po.status).toBe("cancelled");
    expect(po.history[0]!.text).toBe("Cancelled with the rejected bill MT-4466.");
  });

  it("is not offered on an approved invoice", async () => {
    renderAs(<InvoiceDetail id="inv-000004" />, FARAH);
    await screen.findByRole("button", { name: "Hold the payment" });
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });
});

describe("InvoiceDetail", () => {
  it("shows the three-way match and works out the credit note for the design case", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />);
    expect(await screen.findByRole("heading", { level: 1, name: /ST-2291 from Shree Textiles Surat bills ₹37,440 more/ })).toBeInTheDocument();
    expect(screen.getByText("120 m billed that we cannot match")).toBeInTheDocument();
    expect(screen.getByText(/A credit note would be ₹37,440 plus ₹1,872 tax, ₹39,312 in all\./)).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("₹37,440", { selector: "td" }).className).toMatch(/bg-highlight/);
    const current = screen.getAllByRole("listitem").find((li) => li.getAttribute("aria-current") === "step")!;
    expect(current).toHaveTextContent("Matched");
  });

  it("offers a credit note through the returns form, for this order and the supplier's own invoice number", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toHaveAttribute("href", "/buying/returns/new?po=po-in-000212&kind=short&invoice=ST-2291");
  });

  it("URL-encodes the supplier's invoice number", async () => {
    await invoiceRepo.update("inv-000001", { supplierRef: "ST 22/91" });
    renderAs(<InvoiceDetail id="inv-000001" />);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toHaveAttribute("href", expect.stringContaining("&invoice=ST%2022%2F91"));
  });

  it("the credit-note link follows who may raise notes: finance yes, designer no", async () => {
    const { unmount } = renderAs(<InvoiceDetail id="inv-000001" />, FARAH);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toBeInTheDocument();
    unmount();
    renderAs(<InvoiceDetail id="inv-000001" />, "usr-kabir");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Ask for a credit note" })).not.toBeInTheDocument();
  });

  it("a rate-only difference gets its own sentence and still offers the credit note", async () => {
    renderAs(<InvoiceDetail id="inv-000008" />);
    expect(await screen.findByText("The billed rate is above the order")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask for a credit note" })).toBeInTheDocument();
  });

  it("approving a difference needs a note, which is kept", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Approve and accept the difference" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Approve it" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Why is the difference accepted?"), { target: { value: "Credit note comes next month" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve it" }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const inv = (await invoiceRepo.get("inv-000001"))!;
    expect(inv.status).toBe("approved");
    expect(inv.resolution).toBe("Credit note comes next month");
  });

  it("approves a matched invoice, holds with a reason and releases; paying is done in a payment run", async () => {
    renderAs(<InvoiceDetail id="inv-000006" />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Hold the payment" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Why is it held?"), { target: { value: "Bank details to confirm" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hold the payment" }));
    await waitFor(async () => expect(await status("inv-000006")).toBe("on-hold"));
    fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }));
    await waitFor(async () => expect(await status("inv-000006")).toBe("matched"));
    fireEvent.click(await screen.findByRole("button", { name: "Approve for payment" }));
    await waitFor(async () => expect(await status("inv-000006")).toBe("approved"));
    expect(screen.queryByRole("button", { name: "Mark as paid" })).not.toBeInTheDocument();
  });

  it("matches a draft as sourcing, and sourcing cannot approve", async () => {
    renderAs(<InvoiceDetail id="inv-000012" />, "usr-aditi");
    fireEvent.click(await screen.findByRole("button", { name: "Match it to the order" }));
    await waitFor(async () => expect(await status("inv-000012")).toBe("matched"));
    expect(screen.queryByRole("button", { name: "Approve for payment" })).not.toBeInTheDocument();
  });

  it("shows no actions to a designer, and an empty state for an unknown id", async () => {
    const { unmount } = renderAs(<InvoiceDetail id="inv-000006" />, "usr-kabir");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Approve for payment" })).not.toBeInTheDocument();
    unmount();
    renderAs(<InvoiceDetail id="nope" />);
    expect(await screen.findByText("We can't find that invoice.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to supplier invoices" })).toHaveAttribute("href", "/buying/invoices");
  });

  it("an on-hold invoice shows its reason", async () => {
    renderAs(<InvoiceDetail id="inv-000011" />, FARAH);
    expect(await screen.findByText(/On hold: Waiting for the supplier's bank details/)).toBeInTheDocument();
  });
});

describe("InvoiceForm", () => {
  it("starts at what arrived, checks as you type, and matching a larger bill records a difference and updates the order", async () => {
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByLabelText("Quantity billed, line 1")).toHaveValue("3000");
    expect(screen.getByText("This agrees with the order and the delivery.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Number on their invoice"), { target: { value: "PC-1001" } });
    fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: "3500" } });
    expect(screen.getByText(/more than we owe/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = (await invoiceRepo.list({ pageSize: 100 })).items.find((i) => i.supplierRef === "PC-1001")!;
    expect(made.status).toBe("difference");
    expect((await poRepo.get("po-in-000210"))!.lines[0].invoicedQty).toBe(3500);
  });

  it("refuses an empty number and a number already recorded for the supplier", async () => {
    search = "po=po-in-000210";
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("Enter the number on the supplier's invoice")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Number on their invoice"), { target: { value: "pc-0932" } }); // PackCraft already has PC-0932
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("This supplier invoice number is already recorded.")).toBeInTheDocument();
    expect((await invoiceRepo.list({ pageSize: 100 })).total).toBe(12);
  });

  it("refuses an order with nothing received, and asks which order when none is given", async () => {
    search = "po=po-in-000219";
    const { unmount } = renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByText(/has nothing received yet/)).toBeInTheDocument();
    unmount();
    search = "";
    renderAs(<InvoiceForm />, FARAH);
    expect(await screen.findByText("Which order is the invoice for?")).toBeInTheDocument();
  });

  it("is closed to a designer", async () => {
    renderAs(<InvoiceForm />, "usr-kabir");
    expect(await screen.findByText(/Only sourcing, finance or the founder can record an invoice/)).toBeInTheDocument();
  });
});
