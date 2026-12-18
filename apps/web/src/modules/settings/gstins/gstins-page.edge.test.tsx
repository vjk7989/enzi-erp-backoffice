import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import companies from "@/src/data/seed/companies.json";
import { accountRepo } from "@/src/modules/money/chart/data";
import { toast } from "@enzi/ui";

import SettingsPage from "../../../../app/(console)/settings/page";
import { GstinsPage } from "./gstins-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const GST_KEY = "enzi:v1:gst-registrations";
const AT = "2026-01-01T00:00:00.000Z";
type Row = { id: string; gstin: string; state: string; stateCode: string; legalName: string; address: string; demo?: boolean };
const stored = (): Row[] | undefined => {
  const raw = localStorage.getItem(GST_KEY);
  return raw === null ? undefined : (JSON.parse(raw) as Row[]);
};
/** No tax invoice or credit note carries any GSTIN, so number changes reach the later rules. */
const noInvoices = () => {
  localStorage.setItem("enzi:v1:tax-invoices", "[]");
  localStorage.setItem("enzi:v1:credit-notes", "[]");
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<GstinsPage />, { wrapper: AppProviders });
};
const openAdd = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Add GSTIN" }));
  return screen.findByRole("dialog");
};
const openEdit = async (gstin: string) => {
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${gstin}` }));
  return screen.findByRole("dialog");
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const rowOf = async (gstin: string) => (await screen.findByText(gstin)).closest("tr")!;

describe("GSTINs page edges", () => {
  it("saves a lower-case, space-padded GSTIN upper-cased and trimmed, with its state computed", async () => {
    as("usr-farah");
    await openAdd();
    type("GSTIN", "  24aaezd1234a1z8  ");
    type("Registered address", "  Ahmedabad, Gujarat  ");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("24AAEZD1234A1Z8 is added for Gujarat."));
    await closed();
    const row = stored()!.find((r) => r.gstin === "24AAEZD1234A1Z8");
    expect(row).toMatchObject({ state: "GJ", stateCode: "24", address: "Ahmedabad, Gujarat" });
    expect(row!.demo).toBeUndefined();
    expect(within(await rowOf("24AAEZD1234A1Z8")).getByText("Gujarat (24)")).toBeInTheDocument();
    expect(within(await rowOf("24AAEZD1234A1Z8")).queryByText("Demo")).not.toBeInTheDocument();
  });

  it("shows no state hint for 0, 1 or an unknown 2-digit code, then the state once a known code is typed", async () => {
    as("usr-farah");
    await openAdd();
    expect(screen.queryByText(/^State: /)).not.toBeInTheDocument();
    type("GSTIN", "2");
    expect(screen.queryByText(/^State: /)).not.toBeInTheDocument();
    type("GSTIN", "28");
    expect(screen.queryByText(/^State: /)).not.toBeInTheDocument();
    type("GSTIN", "29");
    expect(screen.getByText("State: Karnataka")).toBeInTheDocument();
    type("GSTIN", " 24AAE");
    expect(screen.getByText("State: Gujarat")).toBeInTheDocument();
    expect(screen.queryByText("State: Karnataka")).not.toBeInTheDocument();
    type("GSTIN", "");
    expect(screen.queryByText(/^State: /)).not.toBeInTheDocument();
  });

  it("drops the Demo badge when a demo GSTIN's number changes to a valid one no invoice carries", async () => {
    noInvoices();
    as("usr-farah");
    await openEdit("07AAEZD1234A1Z6");
    // 07AAEZD1234B1Z: 27AAEZD1234B1Z gives 0 (§2.1 R3); the state digits 2->0 at index 0 drop the sum by 2, so the check is 2.
    type("GSTIN", "07aaezd1234b1z2");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("07AAEZD1234B1Z2 is saved."));
    await closed();
    expect(within(await rowOf("07AAEZD1234B1Z2")).queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.queryByText("07AAEZD1234A1Z6")).not.toBeInTheDocument();
    expect(screen.getAllByText("Demo")).toHaveLength(3);
    expect(stored()!.find((r) => r.id === "gst-07")).toMatchObject({ gstin: "07AAEZD1234B1Z2", state: "DL", stateCode: "07" });
    expect(stored()!.find((r) => r.id === "gst-07")!.demo).toBeUndefined();
  });

  it("keeps the Demo badge when only a demo GSTIN's address changes", async () => {
    as("usr-farah");
    await openEdit("29AAEZD1234A1Z3");
    type("Registered address", "100 Feet Road, Indiranagar, Bengaluru");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("29AAEZD1234A1Z3 is saved."));
    await closed();
    expect(within(await rowOf("29AAEZD1234A1Z3")).getByText("Demo")).toBeInTheDocument();
    expect(stored()!.find((r) => r.id === "gst-29")).toMatchObject({ address: "100 Feet Road, Indiranagar, Bengaluru", demo: true });
  });

  it("refuses a state move with the 'add a new GSTIN' sentence and saves nothing", async () => {
    noInvoices();
    as("usr-farah");
    await openEdit("07AAEZD1234A1Z6");
    type("GSTIN", "24AAEZD1234A1Z8");
    save();
    expect(await screen.findByText("A GSTIN cannot move to another state. Add a new GSTIN for Gujarat instead.")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(stored()).toBeUndefined();
  });

  it("refuses a blank legal name under Legal name, and a blank address under Registered address", async () => {
    as("usr-farah");
    await openAdd();
    type("GSTIN", "24AAEZD1234A1Z8");
    type("Legal name", "   ");
    type("Registered address", "Ahmedabad");
    save();
    expect(await screen.findByText("Enter the legal name.")).toBeInTheDocument();
    expect(screen.getByLabelText("Legal name")).toHaveAccessibleDescription(/Enter the legal name\./);
    type("Legal name", "ENZI Apparel Pvt Ltd");
    type("Registered address", "  \n ");
    save();
    expect(await screen.findByText("Enter the registered address.")).toBeInTheDocument();
    expect(screen.queryByText("Enter the legal name.")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Registered address")).toHaveAccessibleDescription(/Enter the registered address\./);
    expect(toast).not.toHaveBeenCalled();
    expect(stored()).toBeUndefined();
  });

  it("prefills Legal name in Add from the India company's current legal name, and the edit dialog from the record", async () => {
    const edited = companies.map((c) => ({ ...c, createdAt: AT, updatedAt: AT, ...(c.id === "co-in" ? { legalName: "ENZI Fashion India Pvt Ltd" } : {}) }));
    localStorage.setItem("enzi:v1:companies", JSON.stringify(edited));
    as("usr-farah");
    await screen.findByText("27AAEZD1234A1Z5");
    await openAdd();
    await waitFor(() => expect(screen.getByLabelText("Legal name")).toHaveValue("ENZI Fashion India Pvt Ltd"));
    expect(screen.getByLabelText("GSTIN")).toHaveValue("");
    expect(screen.getByLabelText("Registered address")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    await openEdit("36AAEZD1234A1Z8");
    expect(screen.getByLabelText("Legal name")).toHaveValue("ENZI Apparel Pvt Ltd (demo)");
  });

  it("Cancel and Escape close without a discard prompt and save nothing, even after typing", async () => {
    const confirm = vi.spyOn(window, "confirm");
    as("usr-farah");
    await openEdit("27AAEZD1234A1Z5");
    type("Registered address", "Typed but cancelled");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    await openAdd();
    type("GSTIN", "24AAEZD1234A1Z8");
    type("Registered address", "Ahmedabad");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await closed();
    expect(confirm).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(stored()).toBeUndefined();
    expect(screen.queryByText("24AAEZD1234A1Z8")).not.toBeInTheDocument();
    await openEdit("27AAEZD1234A1Z5");
    expect(screen.getByLabelText("Registered address")).toHaveValue("Bhiwandi warehouse, Bhiwandi, Maharashtra");
    confirm.mockRestore();
  });

  it("the GST accounts card shows a renamed chart account's new name", async () => {
    await accountRepo.update("acc-2200", { name: "Output CGST payable" } as never);
    as("usr-farah");
    expect(await screen.findByText("CGST on sales: 2200 Output CGST payable")).toBeInTheDocument();
    expect(screen.getByText("Every GSTIN of ENZI India posts to these accounts of the chart. They are set by the system and cannot be picked.")).toBeInTheDocument();
  });

  it("a finance user gets Add and one Edit per row; a store user gets neither and the R11 sentence", async () => {
    const view = as("usr-farah");
    await screen.findByText("27AAEZD1234A1Z5");
    expect(screen.getByRole("button", { name: "Add GSTIN" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(4);
    expect(screen.queryByText("Only finance and the founder can change company details and GSTINs.")).not.toBeInTheDocument();
    view.unmount();
    localStorage.setItem(SESSION_KEY, "usr-priya");
    render(<GstinsPage />, { wrapper: AppProviders });
    await screen.findByText("27AAEZD1234A1Z5");
    expect(screen.getByText("Only finance and the founder can change company details and GSTINs.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add GSTIN" })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Edit / })).toHaveLength(0);
    expect(screen.getByText("CGST on sales: 2200", { exact: false })).toBeInTheDocument();
  });

  it("shows the empty state when every GSTIN is cleared, and Add still works", async () => {
    localStorage.setItem(GST_KEY, "[]");
    as("usr-farah");
    expect(await screen.findByText("No GSTINs yet. Add one for each state where ENZI India has a store, warehouse or office.")).toBeInTheDocument();
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    await openAdd();
    type("GSTIN", "27AAEZD1234B1Z0");
    type("Registered address", "Pune");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("27AAEZD1234B1Z0 is added for Maharashtra."));
    const row = await rowOf("27AAEZD1234B1Z0");
    expect(within(row).getByText("ENZI head office Mumbai, Bhiwandi warehouse, Mumbai Bandra store")).toBeInTheDocument();
  });
});

describe("Settings landing edges", () => {
  it("shows both new cards with their descriptions and links to every user, store included", async () => {
    localStorage.setItem(SESSION_KEY, "usr-priya");
    render(<SettingsPage />, { wrapper: AppProviders });
    const company = await screen.findByRole("link", { name: "Company" });
    expect(company).toHaveAttribute("href", "/settings/company");
    expect(company.closest("h2")).not.toBeNull();
    expect(screen.getByRole("link", { name: "GSTINs" })).toHaveAttribute("href", "/settings/gstins");
    expect(screen.getByText("Names, addresses and tax IDs of your companies.")).toBeInTheDocument();
    expect(screen.getByText("GST registrations per state, and the GST accounts they post to.")).toBeInTheDocument();
  });
});
