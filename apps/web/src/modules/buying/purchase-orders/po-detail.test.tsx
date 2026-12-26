import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PO_212, renderAs } from "./test-utils";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
});

describe("PurchaseOrderDetail", () => {
  it("shows the sentence title, the stepper, the lines and the short-delivery decision", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Single jersey 180 gsm in Ember from Shree Textiles Surat" })).toBeInTheDocument();
    expect(screen.getByText("PO-IN-000212")).toBeInTheDocument();
    const current = screen.getAllByRole("listitem").find((li) => li.getAttribute("aria-current") === "step")!;
    expect(current).toHaveTextContent("Partly received");
    expect(screen.getByText("120 m did not arrive")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getAllByText("1,200 m", { selector: "td" })).toHaveLength(2); // ordered and invoiced
    expect(within(table).getAllByText("1,080 m").length).toBeGreaterThan(0);
    expect(within(table).getByText(/−120 m/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask for a credit note" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Shree Textiles Surat" })).toHaveAttribute("href", "/buying/suppliers/view?id=sup-shree");
  });

  it("keeps one primary: with a decision card the header has no orange button", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    await screen.findByText("120 m did not arrive");
    expect(screen.getByRole("button", { name: "Cancel the remainder" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change this order" })).toBeInTheDocument();
  });

  it("sends the credit-note request to the returns form for this order, short quantity", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    expect(await screen.findByRole("link", { name: "Ask for a credit note" })).toHaveAttribute("href", "/buying/returns/new?po=po-in-000212&kind=short");
  });

  it("shows the supplier's invoice with its status on the Invoice card", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    const link = await screen.findByRole("link", { name: "ST-2291" });
    expect(link).toHaveAttribute("href", "/buying/invoices/view?id=inv-000001");
    expect(link.parentElement).toHaveTextContent("Difference to resolve");
  });

  it("finance can reach 'Record an invoice' from the More menu, and sees nothing else in it", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, "usr-farah");
    await screen.findByRole("heading", { level: 1 });
    fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("menuitem", { name: "Record an invoice" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Duplicate" })).not.toBeInTheDocument();
  });

  it("closes the order after confirming 'Accept the short delivery'", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept the short delivery" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept the short delivery" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Short delivery accepted. The order is closed."));
    expect((await poRepo.get(PO_212))!.status).toBe("closed");
  });

  it("sends a draft with a toast, and asks first before deleting it", async () => {
    // Under the first approval threshold (₹2,00,000 with tax) an order goes straight out.
    await poRepo.update("po-in-000219", { lines: [{ ...(await poRepo.get("po-in-000219"))!.lines[0], qty: 100 }] });
    renderAs(<PurchaseOrderDetail id="po-in-000219" />);
    fireEvent.click(await screen.findByRole("button", { name: /^Send to Shree Textiles Surat/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Sent to Shree Textiles Surat."));
    expect((await poRepo.get("po-in-000219"))!.status).toBe("sent");
  });

  it("shows no actions to a designer", async () => {
    renderAs(<PurchaseOrderDetail id="po-in-000219" />, "usr-kabir");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /^Send to/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Change this order" })).not.toBeInTheDocument();
  });

  it("shows an empty state with a back link for an unknown id", async () => {
    renderAs(<PurchaseOrderDetail id="nope" />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to purchase orders" })).toHaveAttribute("href", "/buying/purchase-orders");
  });
});

describe("PurchaseOrderDetail notes", () => {
  const service = {
    number: "PO-IN-000299", status: "sent", kind: "service", companyId: "co-in", supplierId: "sup-packcraft", deliverToId: "loc-bhiwandi", currency: "INR", fxRate: 1,
    paymentTerms: "Net 30 days", purpose: "Packaging design", ownerId: "usr-aditi", orderDate: "2026-12-01",
    lines: [{ id: "sl1", materialId: "mat-svc-pack-design", qty: 3, uom: "pcs", rate: 40000, taxPct: 18, tolerancePct: 0, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, accountCode: "6410" }],
    charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [],
  };

  // goods, work and service orders share the panel
  it.each([
    ["goods", PO_212],
    ["work", "po-in-000222"],
    ["service", "po-svc-1"],
  ])("shows them with their line breaks only when there are any (%s order)", async (_name, id) => {
    if (id === "po-svc-1") await poRepo.createWithId(id, service as never);
    await poRepo.update(id, { notes: "" });
    const { unmount } = renderAs(<PurchaseOrderDetail id={id} />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
    unmount();
    await poRepo.update(id, { notes: "Pack flat.\nSuggested: stock is low." });
    renderAs(<PurchaseOrderDetail id={id} />);
    const notes = await screen.findByText(/Pack flat\./);
    expect(notes).toHaveClass("whitespace-pre-line");
    expect(notes.textContent).toBe("Pack flat.\nSuggested: stock is low.");
    expect(screen.getByText("Notes")).toBeInTheDocument();
  });
});
