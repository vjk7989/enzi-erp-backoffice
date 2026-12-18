// S-G.2 edges: supplier contacts list, address, payments and tax, detail panel, old data and roles.
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import seed from "@/src/data/seed/suppliers.json";
import { supplierRepo } from "./data";
import { SupplierDetail } from "./supplier-detail";
import { SupplierForm } from "./supplier-form";
import { SuppliersList } from "./suppliers-list";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const ui = (node: ReactNode, userId = "usr-sujith") => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(<AppProviders>{node}</AppProviders>);
};

beforeEach(() => {
  resetAll();
  localStorage.clear();
  push.mockClear();
  toast.mockClear();
});

const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
const fillValid = () => {
  fill("Supplier name", "New Mill");
  fill("Country", "India");
  fill("Payment terms", "Net 30 days");
};
const newForm = async () => {
  ui(<SupplierForm />);
  await screen.findByRole("button", { name: "Save supplier" });
  fillValid();
};
const savedId = async () => {
  await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/buying\/suppliers\/view\?id=.+/)));
  return String(push.mock.calls[0][0]).split("id=").pop()!;
};
const invalid = (label: string) => waitFor(() => expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true"));

/** Writes the suppliers store as it was before this change: sup-shree with a name-only contact and no new fields. */
const storeOldSupplier = (contact: object = { name: "Old Ravi" }) => {
  const at = "2026-01-01T00:00:00.000Z";
  const rows = seed.map((s) => {
    const { address: _a, gstin: _g, pan: _p, bank: _b, ...old } = s as typeof s & Record<string, unknown>;
    return { ...old, createdAt: at, updatedAt: at };
  });
  const i = rows.findIndex((r) => r.id === "sup-shree");
  rows[i] = { ...rows[i], name: "Shree Old Data", contacts: [contact] as never };
  localStorage.setItem("enzi:v2:suppliers", JSON.stringify(rows));
};

describe("contacts list in the form", () => {
  it("starts with one Main contact and no remove button", async () => {
    ui(<SupplierForm />);
    await screen.findByRole("button", { name: "Save supplier" });
    expect(screen.getByLabelText("Main contact")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove contact/ })).not.toBeInTheDocument();
  });

  it("adding makes Contact 2 and Contact 3; removing the main one promotes the next", async () => {
    await newForm();
    fireEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    expect(screen.getByLabelText("Contact 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Contact 3")).toBeInTheDocument();
    fill("Main contact", "Asha");
    fill("Contact email 1", "asha@example.com");
    fill("Contact 2", "Bala");
    fill("Contact phone 2", "+91 22 0000");
    fill("Role 2", "Accounts");
    fill("Contact 3", "Chitra");
    fill("Contact email 3", "c@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Remove contact 1" }));
    expect(screen.getByLabelText("Main contact")).toHaveValue("Bala");
    expect(screen.getByLabelText("Contact 2")).toHaveValue("Chitra");
    expect(screen.queryByLabelText("Contact 3")).not.toBeInTheDocument();
    save();
    const id = await savedId();
    expect((await supplierRepo.get(id))?.contacts).toEqual([
      { name: "Bala", role: "Accounts", phone: "+91 22 0000" },
      { name: "Chitra", email: "c@example.com" },
    ]);
  });

  it("removing down to one hides the remove button; the last row cannot be removed (recorded)", async () => {
    await newForm();
    fireEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove contact 2" }));
    expect(screen.queryByRole("button", { name: /Remove contact/ })).not.toBeInTheDocument();
  });

  it("zero contacts is allowed: a blank row saves as an empty list", async () => {
    await newForm();
    save();
    const id = await savedId();
    expect((await supplierRepo.get(id))?.contacts).toEqual([]);
  });

  it("blank extra rows are dropped on save", async () => {
    await newForm();
    fill("Main contact", "Asha");
    fill("Contact phone 1", "123");
    fireEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    save();
    const id = await savedId();
    expect((await supplierRepo.get(id))?.contacts).toEqual([{ name: "Asha", phone: "123" }]);
  });

  it("a contact with only a phone saves", async () => {
    await newForm();
    fill("Main contact", "Asha");
    fill("Contact phone 1", "  +91 98  ");
    save();
    const id = await savedId();
    expect((await supplierRepo.get(id))?.contacts).toEqual([{ name: "Asha", phone: "+91 98" }]);
  });

  it("a whitespace-only email with no phone is refused on that contact's email", async () => {
    await newForm();
    fill("Main contact", "Asha");
    fill("Contact email 1", "   ");
    save();
    await invalid("Contact email 1");
    expect(screen.getByText("Enter an email or a phone number")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("an error on contact 2 is keyed to contact 2, not contact 1", async () => {
    await newForm();
    fill("Main contact", "Asha");
    fill("Contact email 1", "a@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Add a contact" }));
    fill("Contact 2", "Bala");
    save();
    await invalid("Contact email 2");
    expect(screen.getByLabelText("Contact email 1")).not.toHaveAttribute("aria-invalid", "true");
  });

  it("a role or email with no name is refused on the name", async () => {
    await newForm();
    fill("Contact email 1", "x@example.com");
    save();
    await invalid("Main contact");
    expect(push).not.toHaveBeenCalled();
  });
});

describe("address in the form", () => {
  it("has Address and Payments and tax sections", async () => {
    ui(<SupplierForm />);
    expect(await screen.findByRole("region", { name: "Address" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Payments and tax" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Contacts" })).toBeInTheDocument();
  });

  it("line1 without a city is refused (recorded) and nothing saves", async () => {
    await newForm();
    fill("Address line 1", "Plot 14");
    save();
    await invalid("City");
    expect(push).not.toHaveBeenCalled();
  });

  it("a PIN alone is refused on line 1 and city", async () => {
    await newForm();
    fill("PIN or postal code", "394230");
    save();
    await invalid("Address line 1");
    await invalid("City");
  });

  it("saves a trimmed address with the supplier's country", async () => {
    await newForm();
    fill("Address line 1", "  Plot 14 ");
    fill("City", " Surat ");
    save();
    const id = await savedId();
    expect((await supplierRepo.get(id))?.address).toEqual({ line1: "Plot 14", city: "Surat", country: "India" });
  });

  it("clearing every address, tax and bank field saves them as none", async () => {
    ui(<SupplierForm id="sup-shree" />);
    await screen.findByDisplayValue("Shree Textiles Surat");
    for (const l of ["Address line 1", "City", "State", "PIN or postal code", "GSTIN", "PAN", "Bank account name", "Bank account number", "IFSC"]) fill(l, "  ");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/suppliers/view?id=sup-shree"));
    const s = await supplierRepo.get("sup-shree");
    expect(s?.address).toBeUndefined();
    expect(s?.gstin).toBeUndefined();
    expect(s?.pan).toBeUndefined();
    expect(s?.bank).toBeUndefined();
  });
});

describe("payments and tax in the form", () => {
  it("trims and upper-cases GSTIN, PAN and IFSC before checking", async () => {
    await newForm();
    fill("GSTIN", " 24aaaps1234c1zk ");
    fill("PAN", " aaaps1234c ");
    fill("Bank account name", "New Mill Pvt Ltd");
    fill("Bank account number", " 0012 ");
    fill("IFSC", " hdfc0001234 ");
    save();
    const id = await savedId();
    expect(await supplierRepo.get(id)).toMatchObject({
      gstin: "24AAAPS1234C1ZK",
      pan: "AAAPS1234C",
      bank: { accountName: "New Mill Pvt Ltd", accountNo: "0012", ifsc: "HDFC0001234" },
    });
  });

  it.each(["24AAAPS1234C1Z", "24AAAPS1234C1ZKK", "24AAAPS 1234C1ZK"])("refuses GSTIN %j", async (g) => {
    await newForm();
    fill("GSTIN", g);
    save();
    expect(await screen.findByText("Enter a valid 15-character GSTIN")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it.each(["AAAPS1234", "AAAPS1234CC"])("refuses PAN %j", async (p) => {
    await newForm();
    fill("PAN", p);
    save();
    await invalid("PAN");
    expect(push).not.toHaveBeenCalled();
  });

  it("refuses an IFSC whose 5th character is not 0", async () => {
    await newForm();
    fill("Bank account name", "A");
    fill("Bank account number", "1234");
    fill("IFSC", "HDFC1001234");
    save();
    await invalid("IFSC");
    expect(screen.getByText("Enter a valid IFSC, like HDFC0001234")).toBeInTheDocument();
  });

  it("a partial bank block (name only) asks for the number and IFSC", async () => {
    await newForm();
    fill("Bank account name", "A");
    save();
    await invalid("Bank account number");
    await invalid("IFSC");
    expect(push).not.toHaveBeenCalled();
  });

  it("a foreign supplier saves with no address, GSTIN, PAN or bank", async () => {
    ui(<SupplierForm />);
    await screen.findByRole("button", { name: "Save supplier" });
    fill("Supplier name", "Milano Tessuti");
    fill("Country", "Italy");
    fill("Payment terms", "Net 60");
    fill("Currency they bill in", "eur");
    fill("Main contact", "Giulia");
    fill("Contact email 1", "g@example.com");
    save();
    const id = await savedId();
    const s = await supplierRepo.get(id);
    expect(s).toMatchObject({ country: "Italy", currency: "EUR" });
    expect(s?.address ?? s?.gstin ?? s?.pan ?? s?.bank).toBeUndefined();
  });
});

describe("supplier detail", () => {
  const panel = async () => (await screen.findByRole("heading", { name: "Address, tax and bank" })).closest("[data-slot='detail-panel']") as HTMLElement;

  it("marks the first contact main and shows the role of others", async () => {
    await supplierRepo.update("sup-shree", {
      contacts: [
        { name: "Ravi Shah", email: "r@example.com" },
        { name: "Meena", role: "Accounts", phone: "123" },
      ],
    });
    ui(<SupplierDetail id="sup-shree" />);
    expect(await screen.findByText("Ravi Shah (main)")).toBeInTheDocument();
    expect(screen.getByText("Meena, Accounts")).toBeInTheDocument();
    expect(screen.queryByText(/Meena \(main\)/)).not.toBeInTheDocument();
  });

  it("an Indian supplier shows address, GSTIN, PAN, masked bank and IFSC", async () => {
    ui(<SupplierDetail id="sup-shree" />);
    const p = await panel();
    expect(p).toHaveTextContent("Plot 14, Sachin GIDC, Surat, Gujarat, 394230, India");
    expect(p).toHaveTextContent("24AAAPS1234C1ZK");
    expect(p).toHaveTextContent("AAAPS1234C");
    expect(p).toHaveTextContent("Shree Textiles Surat Pvt Ltd, account ending 5678");
    expect(p).toHaveTextContent("HDFC0001234");
    expect(p.textContent).not.toContain("50200012345678");
  });

  it("a foreign supplier shows the address and a SWIFT bank, no GSTIN or IFSC", async () => {
    ui(<SupplierDetail id="sup-valbiella" />);
    const p = await panel();
    expect(p).toHaveTextContent("Via Roma 12, Biella, 13900, Italy");
    expect(within(p).queryByText("GSTIN")).not.toBeInTheDocument();
    expect(within(p).queryByText("IFSC")).not.toBeInTheDocument();
    expect(p).toHaveTextContent("Tessitura Valbiella Ltd, account ending 1111");
    expect(within(p).getByText("SWIFT")).toBeInTheDocument();
    expect(p).toHaveTextContent("BCITITMM");
    expect(p.textContent).not.toContain("7001111111");
    expect(p.textContent).not.toContain("undefined");
  });

  it("no panel when nothing is set", async () => {
    await supplierRepo.update("sup-bursa", { address: undefined, bank: undefined });
    ui(<SupplierDetail id="sup-bursa" />);
    await screen.findByRole("heading", { name: "Contacts" });
    expect(screen.queryByRole("heading", { name: "Address, tax and bank" })).not.toBeInTheDocument();
  });

  it("a GSTIN alone still shows the panel", async () => {
    await supplierRepo.update("sup-shree", { address: undefined, pan: undefined, bank: undefined });
    ui(<SupplierDetail id="sup-shree" />);
    const p = await panel();
    expect(p).toHaveTextContent("24AAAPS1234C1ZK");
    expect(within(p).queryByText("Address")).not.toBeInTheDocument();
  });

  it.each([
    ["12", "account ending 12"],
    ["1234", "account ending 1234"],
    ["12345", "account ending 2345"],
  ])("masks account number %j as %j (fewer than 4 digits shows them all: recorded)", async (no, text) => {
    await supplierRepo.update("sup-shree", { bank: { accountName: "Shree", accountNo: no, ifsc: "HDFC0001234" } });
    ui(<SupplierDetail id="sup-shree" />);
    expect(await panel()).toHaveTextContent(text);
  });
});

describe("old data (stored before addresses and contact rules)", () => {
  it("control: the same stored rows with a phone on the contact load from the store", async () => {
    storeOldSupplier({ name: "Old Ravi", phone: "123" });
    ui(<SuppliersList />);
    expect(await screen.findByRole("link", { name: "Shree Old Data" })).toBeInTheDocument();
  });

  it("the list still shows a stored supplier with a name-only contact", async () => {
    storeOldSupplier();
    ui(<SuppliersList />);
    expect(await screen.findByRole("link", { name: "Shree Old Data" })).toBeInTheDocument();
  });

  it("the detail page loads it, with no address panel", async () => {
    storeOldSupplier();
    ui(<SupplierDetail id="sup-shree" />);
    expect(await screen.findByText("Old Ravi (main)")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Address, tax and bank" })).not.toBeInTheDocument();
  });

  it("saving an old name-only supplier unchanged shows the message on that contact and writes nothing", async () => {
    storeOldSupplier();
    const before = localStorage.getItem("enzi:v2:suppliers");
    ui(<SupplierForm id="sup-shree" />);
    await screen.findByDisplayValue("Shree Old Data");
    fill("Payment terms", "Net 45");
    save();
    await invalid("Contact email 1");
    expect(screen.getByText("Enter an email or a phone number")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(localStorage.getItem("enzi:v2:suppliers")).toBe(before);
    expect(await supplierRepo.get("sup-shree")).toMatchObject({ paymentTerms: seed.find((s) => s.id === "sup-shree")!.paymentTerms, contacts: [{ name: "Old Ravi" }] });
  });

  it("editing it asks for an email or phone on the next save", async () => {
    storeOldSupplier();
    ui(<SupplierForm id="sup-shree" />);
    await screen.findByDisplayValue("Shree Old Data");
    expect(screen.getByLabelText("Main contact")).toHaveValue("Old Ravi");
    save();
    await invalid("Contact email 1");
    expect(push).not.toHaveBeenCalled();
    fill("Contact phone 1", "123");
    save();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/buying/suppliers/view?id=sup-shree"));
  });
});

describe("roles", () => {
  it.each(["usr-sujith", "usr-aditi"])("%s (founder/sourcing) gets the editable form", async (u) => {
    ui(<SupplierForm id="sup-shree" />, u);
    expect(await screen.findByRole("button", { name: "Save supplier" })).toBeInTheDocument();
    expect(screen.getByLabelText("GSTIN")).toHaveValue("24AAAPS1234C1ZK");
  });

  it.each(["usr-farah", "usr-anil", "usr-rajesh"])("%s is read-only on the form but still sees the panel", async (u) => {
    ui(<SupplierForm id="sup-shree" />, u);
    expect(await screen.findByText("You can view this but not change it.")).toBeInTheDocument();
    expect(screen.queryByLabelText("GSTIN")).not.toBeInTheDocument();
  });

  it("a read-only role still sees address, tax and bank on the detail page", async () => {
    ui(<SupplierDetail id="sup-shree" />, "usr-farah");
    expect(await screen.findByRole("heading", { name: "Address, tax and bank" })).toBeInTheDocument();
  });
});
