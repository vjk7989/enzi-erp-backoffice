import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "./data";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("fromQuote=RFQ-0019"),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
});

describe("PurchaseOrderForm", () => {
  it("refuses an empty order in plain words and saves nothing", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(1));
    const said = screen.getAllByRole("alert").map((a) => a.textContent).join(" | ");
    for (const msg of ["Choose a supplier", "Choose where it is delivered", "Choose a material", "Choose a due date"]) expect(said).toContain(msg);
    expect(toast).toHaveBeenCalled();
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(31);
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses a supplier that is on hold", async () => {
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => {};
    renderAs(<PurchaseOrderForm />);
    fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Supplier" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: /Padma Garments Dhaka/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByText(/Padma Garments Dhaka is on hold/)).toBeInTheDocument();
  });

  it("notes where a quote-based order started", async () => {
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Notes for the supplier")).toHaveValue("Raised from quote RFQ-0019.");
  });

  it("adds, duplicates and removes lines, and keeps one", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: /Add a line/ }));
    expect(screen.getAllByLabelText(/^Quantity, line/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /Duplicate line 1/ }));
    expect(screen.getAllByLabelText(/^Quantity, line/)).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: /Remove line 3/ }));
    fireEvent.click(screen.getByRole("button", { name: /Remove line 2/ }));
    expect(screen.getAllByLabelText(/^Quantity, line/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Remove line 1/ })).toBeDisabled();
  });

  it("totals update as the line changes", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "10" } });
    expect(screen.getByText("Total").nextElementSibling).toHaveTextContent("₹1,050");
  });

  it("saves changes to an existing draft", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Notes for the supplier"), { target: { value: "Ship in two lots." } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("PO-IN-000219 saved."));
    const saved = (await poRepo.get("po-in-000219"))!;
    expect(saved.notes).toBe("Ship in two lots.");
    expect(saved.history[0].text).toBe("Changed the order");
    expect(push).toHaveBeenCalledWith("/buying/purchase-orders/po-in-000219");
  });

  it("locks price fields on a sent order for sourcing, and opens them for the founder", async () => {
    const { unmount } = renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-aditi");
    expect(await screen.findByLabelText("Rate, line 1")).toBeDisabled();
    expect(screen.getByLabelText("Freight")).toBeDisabled();
    expect(screen.getByLabelText("Quantity, line 1")).toBeEnabled();
    unmount();
    renderAs(<PurchaseOrderForm id="po-in-000218" />, "usr-sujith");
    expect(await screen.findByLabelText("Rate, line 1")).toBeEnabled();
  });

  it("keeps received quantities when an order in progress is changed", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000212" />);
    fireEvent.change(await screen.findByLabelText("Notes for the supplier"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000212"))!.lines[0].receivedQty).toBe(1080);
  });

  it("explains when the order can no longer be changed", async () => {
    renderAs(<PurchaseOrderForm id="po-in-000201" />);
    expect(await screen.findByText(/is closed, so it can't be changed/)).toBeInTheDocument();
  });

  it("shows an empty state for an unknown id and for someone who cannot raise orders", async () => {
    const { unmount } = renderAs(<PurchaseOrderForm id="nope" />);
    expect(await screen.findByText("We can't find that purchase order.")).toBeInTheDocument();
    unmount();
    renderAs(<PurchaseOrderForm />, "usr-kabir");
    expect(await screen.findByText(/Only sourcing or the founder/)).toBeInTheDocument();
  });
});
