import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

import SettingsPage from "../../../../app/(console)/settings/page";
import { GstinsPage } from "./gstins-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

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
const typeGstin = (v: string) => fireEvent.change(screen.getByLabelText("GSTIN"), { target: { value: v } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("GSTINs page", () => {
  it("lists the 4 seed rows with Demo badges and their sites", async () => {
    as("usr-farah");
    await screen.findByText("27AAEZD1234A1Z5");
    expect(screen.getAllByText("Demo")).toHaveLength(4);
    expect(screen.getByText("ENZI head office Mumbai, Bhiwandi warehouse, Mumbai Bandra store")).toBeInTheDocument();
    expect(screen.getByText("Maharashtra (27)")).toBeInTheDocument();
  });

  it("refuses a wrong check character, then adds a valid GSTIN with no sites", async () => {
    as("usr-farah");
    await openAdd();
    typeGstin("24aaezd1234a1z0");
    expect(await screen.findByText("State: Gujarat")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Registered address"), { target: { value: "Ahmedabad" } });
    save();
    expect(await screen.findByText(/It should be 8\./)).toBeInTheDocument();
    typeGstin("24AAEZD1234A1Z8");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("24AAEZD1234A1Z8 is added for Gujarat."));
    const row = (await screen.findByText("24AAEZD1234A1Z8")).closest("tr")!;
    expect(within(row).getByText("No sites yet")).toBeInTheDocument();
  });

  it("refuses a second GSTIN for a state and an unknown state code", async () => {
    as("usr-farah");
    await openAdd();
    fireEvent.change(screen.getByLabelText("Registered address"), { target: { value: "Pune" } });
    typeGstin("27AAEZD1234B1Z0");
    save();
    expect(await screen.findByText("ENZI India already has a GSTIN for Maharashtra (27AAEZD1234A1Z5).")).toBeInTheDocument();
    typeGstin("28AAEZD1234A1Z0");
    save();
    expect(await screen.findByText("28 is not a GST state code in use.")).toBeInTheDocument();
    expect(screen.queryByText(/already has a GSTIN/)).not.toBeInTheDocument();
  });

  it("refuses a changed number once invoices carry it, but saves the address", async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 27AAEZD1234A1Z5" }));
    typeGstin("27AAEZD1234B1Z0");
    save();
    expect(await screen.findByText("Tax invoices already carry 27AAEZD1234A1Z5, so its number cannot change.")).toBeInTheDocument();
    typeGstin("27AAEZD1234A1Z5");
    fireEvent.change(screen.getByLabelText("Registered address"), { target: { value: "New address, Bhiwandi" } });
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("27AAEZD1234A1Z5 is saved."));
  });

  it("saves once when Save is clicked twice", async () => {
    as("usr-farah");
    await openAdd();
    fireEvent.change(screen.getByLabelText("Registered address"), { target: { value: "Ahmedabad" } });
    typeGstin("24AAEZD1234A1Z8");
    save();
    save();
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledTimes(1);
    expect(await screen.findAllByText("24AAEZD1234A1Z8")).toHaveLength(1);
  });

  it("shows the 5 GST accounts with live names", async () => {
    as("usr-farah");
    expect(await screen.findByText(/^CGST on sales: 2200 \S/)).toBeInTheDocument();
    for (const l of ["SGST on sales: 2210", "IGST on sales: 2220", "GST paid on buys: 1400", "IGST paid on imports: 1410"]) {
      expect(screen.getByText(new RegExp(`^${l} \\S`))).toBeInTheDocument();
    }
  });

  it("is read-only without money.post", async () => {
    as("usr-priya");
    await screen.findByText("27AAEZD1234A1Z5");
    expect(screen.queryByRole("button", { name: "Add GSTIN" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.getByText("Only finance and the founder can change company details and GSTINs.")).toBeInTheDocument();
  });
});

describe("Settings landing", () => {
  it("has the Company and GSTINs cards", async () => {
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<SettingsPage />, { wrapper: AppProviders });
    expect(await screen.findByRole("link", { name: "Company" })).toHaveAttribute("href", "/settings/company");
    expect(screen.getByRole("link", { name: "GSTINs" })).toHaveAttribute("href", "/settings/gstins");
  });
});
