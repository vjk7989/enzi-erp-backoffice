import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { contractRepo } from "../contracts/data";
import { poRepo } from "../purchase-orders/data";
import { supplierRepo } from "./data";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";
import { SuppliersList } from "./suppliers-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
});

const pickCountry = (name: string) => {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Country" }), { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name }), { key: "Enter" });
};
const supplierLinks = () => screen.queryAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/buying/suppliers/view?id=sup-"));

describe("Suppliers list filters", () => {
  it("combines kind, status, country and search", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    fireEvent.click(screen.getByRole("radio", { name: "Mills" }));
    fireEvent.click(screen.getByRole("radio", { name: "Active" }));
    pickCountry("India");
    await waitFor(() => expect(supplierLinks().map((a) => a.textContent)).toEqual(["Shree Textiles Surat"]));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: "Shree" } });
    await waitFor(() => expect(supplierLinks()).toHaveLength(1));
  });

  it("factories on hold in Bangladesh is only Padma", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    fireEvent.click(screen.getByRole("radio", { name: "Factories" }));
    fireEvent.click(screen.getByRole("radio", { name: "On hold" }));
    pickCountry("Bangladesh");
    await waitFor(() => expect(supplierLinks().map((a) => a.textContent)).toEqual(["Padma Garments Dhaka"]));
    expect(screen.getByText("1 of 14 suppliers")).toBeInTheDocument();
  });

  it("filters that match nothing show the empty sentence", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    fireEvent.click(screen.getByRole("radio", { name: "Forwarders" }));
    fireEvent.click(screen.getByRole("radio", { name: "On hold" }));
    await waitFor(() => expect(supplierLinks()).toHaveLength(0));
    expect(screen.getByText("No supplier matches these filters.")).toBeInTheDocument();
    expect(screen.getByText("0 of 14 suppliers")).toBeInTheDocument();
  });

  it("a search with no match shows the empty sentence", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: "zzqq-no-such" } });
    expect(await screen.findByText("No supplier matches these filters.")).toBeInTheDocument();
  });

  it("the country list has each country once, sorted", async () => {
    ui(<SuppliersList />);
    await screen.findByRole("link", { name: "Shree Textiles Surat" });
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Country" }), { key: "Enter" });
    const names = screen.getAllByRole("option").map((o) => o.textContent);
    expect(names[0]).toBe("All countries");
    const rest = names.slice(1);
    expect(rest).toEqual([...new Set(rest)].sort());
    expect(rest).toContain("India");
  });

  it("an empty supplier store shows the empty sentence", async () => {
    for (const s of (await supplierRepo.list({ pageSize: 10_000 })).items) await supplierRepo.remove(s.id);
    ui(<SuppliersList />);
    expect(await screen.findByText("No supplier matches these filters.")).toBeInTheDocument();
  });
});

describe("Supplier hold and release", () => {
  const openHold = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Put on hold" }));
    const box = await screen.findByLabelText("Why are you holding them?");
    const buttons = screen.getAllByRole("button", { name: "Put on hold" });
    return { box, submit: buttons[buttons.length - 1] };
  };

  it("refuses a reason that is only spaces", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    const { box, submit } = await openHold();
    fireEvent.change(box, { target: { value: "    " } });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(toast).not.toHaveBeenCalled();
    expect((await supplierRepo.get("sup-harbour"))?.status).toBe("active");
  });

  it("cancelling the hold dialog keeps the supplier active", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    await openHold();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByLabelText("Why are you holding them?")).not.toBeInTheDocument());
    expect((await supplierRepo.get("sup-harbour"))?.status).toBe("active");
  });

  it("holds with a trimmed reason, then releases and clears the reason", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    const { box, submit } = await openHold();
    fireEvent.change(box, { target: { value: "  Quality dispute  " } });
    fireEvent.click(submit);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is on hold/)));
    expect(await supplierRepo.get("sup-harbour")).toMatchObject({ status: "on-hold", holdReason: "Quality dispute" });

    fireEvent.click(await screen.findByRole("button", { name: "Release from hold" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringMatching(/is released/)));
    const after = await supplierRepo.get("sup-harbour");
    expect(after?.status).toBe("active");
    expect(after?.holdReason).toBeFalsy();
    expect(await screen.findByRole("button", { name: "Put on hold" })).toBeInTheDocument();
    expect(await screen.findByText(/Released from hold/)).toBeInTheDocument();
    expect(screen.queryByText("Quality dispute")).not.toBeInTheDocument();
  });
});

describe("Supplier delete", () => {
  it("is blocked while a contract refers to the supplier, with the explanation, and the supplier stays", async () => {
    ui(<SupplierDetail id="sup-metro" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/cannot be deleted because 2 contracts refer and \d+ purchase orders refer to/);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(await supplierRepo.get("sup-metro")).toBeDefined();
    expect(push).not.toHaveBeenCalled();
  });

  it("is allowed again once the only contract is gone", async () => {
    await contractRepo.remove("ct-shree-jersey");
    for (const p of (await poRepo.list({ pageSize: 500, filters: { supplierId: "sup-shree" } })).items) await poRepo.remove(p.id);
    ui(<SupplierDetail id="sup-shree" />);
    await screen.findByText("There is no contract with this supplier.");
    fireEvent.click(screen.getByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
  });

  it("cancelling the confirm keeps the supplier", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete Blue Harbour Logistics?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(await supplierRepo.get("sup-harbour")).toBeDefined();
    expect(push).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("confirming removes the supplier from the store", async () => {
    ui(<SupplierDetail id="sup-harbour" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete supplier" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/suppliers"));
    expect(await supplierRepo.get("sup-harbour")).toBeUndefined();
  });
});

describe("Unknown supplier id", () => {
  it("detail shows an empty state with a way back", async () => {
    ui(<SupplierDetail id="sup-does-not-exist" />);
    expect(await screen.findByText("We could not find this supplier.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to suppliers" })).toHaveAttribute("href", "/buying/suppliers");
  });

  it("edit form shows an empty state instead of a blank form", async () => {
    ui(<SupplierForm id="sup-does-not-exist" />);
    expect(await screen.findByText("We could not find this supplier.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save supplier" })).not.toBeInTheDocument();
  });
});

describe("Supplier form required fields", () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const fillValid = () => {
    fill("Supplier name", "New Mill");
    fill("Country", "India");
    fill("Payment terms", "Net 30 days");
  };

  it("marks name, country and payment terms when empty", async () => {
    ui(<SupplierForm />);
    fireEvent.click(await screen.findByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(screen.getByLabelText("Supplier name")).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByLabelText("Country")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Payment terms")).toHaveAttribute("aria-invalid", "true");
    expect(push).not.toHaveBeenCalled();
  });

  it("a name of only spaces is refused", async () => {
    ui(<SupplierForm />);
    await screen.findByRole("button", { name: "Save supplier" });
    fillValid();
    fill("Supplier name", "   ");
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(screen.getByLabelText("Supplier name")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses a currency that is not three letters", async () => {
    ui(<SupplierForm />);
    await screen.findByRole("button", { name: "Save supplier" });
    fillValid();
    fill("Currency they bill in", "RUPEE");
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    expect(await screen.findByText("Use a 3-letter currency code")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it.each(["0", "6", ""])("refuses a rating of %j", async (rating) => {
    ui(<SupplierForm />);
    await screen.findByRole("button", { name: "Save supplier" });
    fillValid();
    fill("Rating from 1 to 5", rating);
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(screen.getByLabelText("Rating from 1 to 5")).toHaveAttribute("aria-invalid", "true"));
    expect(push).not.toHaveBeenCalled();
  });

  it("accepts ratings 1 and 5, upper-cases the currency, and adds the supplier as active", async () => {
    ui(<SupplierForm />);
    await screen.findByRole("button", { name: "Save supplier" });
    fillValid();
    fill("Currency they bill in", "usd");
    fill("Rating from 1 to 5", "5");
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/suppliers\/view\?id=.+/)));
    expect(toast).toHaveBeenCalledWith("New Mill is added to your suppliers.");
    const id = String(push.mock.calls[0][0]).split("id=").pop()!;
    expect(await supplierRepo.get(id)).toMatchObject({ name: "New Mill", currency: "USD", rating: 5, status: "active", contacts: [] });
  });

  it("editing an on-hold supplier keeps the hold and its reason", async () => {
    ui(<SupplierForm id="sup-padma" />);
    await screen.findByDisplayValue("Padma Garments Dhaka");
    fill("Payment terms", "Net 90 days");
    fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/suppliers/view?id=sup-padma"));
    expect(await supplierRepo.get("sup-padma")).toMatchObject({ status: "on-hold", holdReason: expect.stringMatching(/late deliveries/) });
  });
});
