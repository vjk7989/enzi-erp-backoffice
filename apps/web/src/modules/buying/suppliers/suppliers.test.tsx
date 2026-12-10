import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";
import { SuppliersList } from "./suppliers-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
});

describe("Suppliers list", () => {
  it("shows suppliers, the amber on-hold pill, and filters by kind", async () => {
    ui(<SuppliersList />);
    expect(await screen.findByRole("link", { name: "Shree Textiles Surat" })).toHaveAttribute("href", "/buying/suppliers/view?id=sup-shree");
    expect(screen.getByText("On hold", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New supplier" })).toHaveAttribute("href", "/buying/suppliers/new");
    fireEvent.click(screen.getByRole("radio", { name: "Forwarders" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Shree Textiles Surat" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: /Harbour/ })).toBeInTheDocument();
  });
});

describe("Supplier detail", () => {
  it("shows performance from real orders and blocks delete while a contract or an order refers to the supplier", async () => {
    ui(<SupplierDetail id="sup-shree" />);
    expect(await screen.findByText("Delivered on time")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "PO-IN-000212" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Jersey and rib rate agreement" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/cannot be deleted because 1 contract refers and \d+ purchase orders refer/);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("shows the hold reason for an on-hold supplier and releases it", async () => {
    ui(<SupplierDetail id="sup-padma" />);
    expect(await screen.findByText(/Two late deliveries in a row/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Release from hold" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is released/)));
    expect(await screen.findByRole("button", { name: "Put on hold" })).toBeInTheDocument();
  });

  it("puts a supplier on hold only with a reason", async () => {
    ui(<SupplierDetail id="sup-kavya" />);
    fireEvent.click(await screen.findByRole("button", { name: "Put on hold" }));
    await screen.findByLabelText("Why are you holding them?");
    const dialogButtons = screen.getAllByRole("button", { name: "Put on hold" });
    const submit = dialogButtons[dialogButtons.length - 1];
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Why are you holding them?"), { target: { value: "Quality dispute" } });
    fireEvent.click(submit);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is on hold/)));
    expect(await screen.findByText("Quality dispute")).toBeInTheDocument();
    expect(await screen.findByText(/Put on hold: Quality dispute/)).toBeInTheDocument();
  });

  it("shows the empty performance sentence for a supplier with no orders", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    expect(await screen.findByText("No orders yet with this supplier.")).toBeInTheDocument();
  });

  it("deletes after confirming", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete supplier" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/suppliers"));
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is deleted/));
  });

  it("says so when the supplier does not exist", async () => {
    ui(<SupplierDetail id="nope" />);
    expect(await screen.findByText("We could not find this supplier.")).toBeInTheDocument();
  });
});

describe("Supplier form", () => {
  it("saves an edit with a toast", async () => {
    ui(<SupplierForm id="sup-shree" />);
    expect(await screen.findByDisplayValue("Shree Textiles Surat")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Payment terms"), { target: { value: "Net 60 days" } });
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/suppliers/view?id=sup-shree"));
    expect(toast).toHaveBeenCalledWith("Shree Textiles Surat is saved.");
  });

  it("shows what is missing on a new supplier and does not save", async () => {
    ui(<SupplierForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save supplier" }));
    expect(await screen.findAllByText(/Too small|Invalid|required|at least/i)).not.toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});
