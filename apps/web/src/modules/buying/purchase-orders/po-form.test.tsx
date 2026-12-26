import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localToday } from "@enzi/domain/dates";
import { requisitionRepo } from "../requisitions/data";
import { supplierRepo } from "../suppliers/data";
import { poRepo } from "./data";
import { addDays } from "./prefill";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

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
});

describe("PurchaseOrderForm", () => {
  it("refuses an empty order in plain words and saves nothing", async () => {
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(1));
    const said = screen.getAllByRole("alert").map((a) => a.textContent).join(" | ");
    for (const msg of ["Choose a supplier", "Choose where it is delivered", "Choose a material", "Choose a due date"]) expect(said).toContain(msg);
    expect(toast).toHaveBeenCalled();
    expect((await poRepo.list({ pageSize: 500 })).total).toBe(36);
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

  it("shows the hold sentence as soon as a held supplier is chosen, without a doubled full stop", async () => {
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => {};
    await supplierRepo.update("sup-padma", { holdReason: "Two late deliveries in a row." });
    renderAs(<PurchaseOrderForm />);
    fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Supplier" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: /Padma Garments Dhaka/ }));
    const text = (await screen.findByText(/Padma Garments Dhaka is on hold/)).textContent!;
    expect(text).toBe("Padma Garments Dhaka is on hold: Two late deliveries in a row. Release the hold before raising a new order.");
    expect(text).not.toContain("..");
  });

  it("fills supplier, currency, lines and rates from the awarded quote", async () => {
    search = "fromQuote=rfq-004";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Notes for the supplier")).toHaveValue("Raised from quote RFQ-000004.");
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Kavya Apparels Tiruppur");
    expect(screen.getByRole("combobox", { name: "Currency" })).toHaveTextContent("INR");
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("700");
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("298");
    expect(screen.getByLabelText("Due date, line 1")).toHaveValue(addDays(localToday(), 25));
  });

  it("fills the lines from a requisition and marks it converted only when the order is saved", async () => {
    search = "fromRequisition=req-003";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Quantity, line 1")).toHaveValue("900");
    expect(screen.getByLabelText("Due date, line 1")).toHaveValue("2027-02-01");
    expect((await requisitionRepo.get("req-003"))!.status).toBe("approved");
    const pick = async (name: string, option: RegExp) => {
      fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
      fireEvent.click(await screen.findByRole("option", { name: option }));
    };
    await pick("Supplier", /^Shree Textiles Surat/);
    await pick("Deliver to", /^Kavya Apparels Tiruppur/);
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "210" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const req = (await requisitionRepo.get("req-003"))!;
    expect(req.status).toBe("converted");
    expect(req.history.at(-1)?.text).toMatch(/purchase order PO-IN-/);
  });

  it("leaves the requisition alone when the order is not saved", async () => {
    search = "fromRequisition=req-003";
    renderAs(<PurchaseOrderForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save draft" }));
    await screen.findAllByRole("alert");
    expect((await requisitionRepo.get("req-003"))!.status).toBe("approved");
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
    expect(push).toHaveBeenCalledWith("/buying/purchase-orders/view?id=po-in-000219");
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
    expect(await screen.findByText("Choose a reason")).toBeInTheDocument();
    expect((await poRepo.get("po-in-000212"))!.notes).not.toBe("x");
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Why is it changing?" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: "Supplier asked" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const saved = (await poRepo.get("po-in-000212"))!;
    expect(saved.lines[0].receivedQty).toBe(1080);
    expect(saved.history[0].text).toBe("Changed the order: Supplier asked");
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
