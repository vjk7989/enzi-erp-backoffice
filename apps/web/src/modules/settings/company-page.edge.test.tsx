import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

import { CompanyPage } from "./company-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const STORE_KEY = "enzi:v1:companies";
const stored = (id: string) => {
  const raw = localStorage.getItem(STORE_KEY);
  return raw === null ? undefined : (JSON.parse(raw) as { id: string; [k: string]: unknown }[]).find((c) => c.id === id);
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<CompanyPage />, { wrapper: AppProviders });
};
const open = async (name: "ENZI India" | "ENZI Singapore") => {
  fireEvent.click(await screen.findByRole("button", { name: `Edit ${name}` }));
  return screen.findByRole("dialog");
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("Company page edges", () => {
  it("labels the dialog fields with the §4.1 ids, the title, and country and currency as text", async () => {
    as("usr-farah");
    expect(await screen.findByRole("heading", { name: "Company" })).toBeInTheDocument();
    expect(screen.getByText("Your companies. Country and currency are fixed.")).toBeInTheDocument();
    const dialog = await open("ENZI India");
    expect(within(dialog).getByRole("heading", { name: "Edit ENZI India" })).toBeInTheDocument();
    expect(screen.getByLabelText("Company name")).toHaveAttribute("id", "co-name");
    expect(screen.getByLabelText("Legal name")).toHaveAttribute("id", "co-legal");
    expect(screen.getByLabelText("Registered address")).toHaveAttribute("id", "co-address");
    expect(screen.getByLabelText("Registered address").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("PAN")).toHaveAttribute("id", "co-taxid");
    expect(screen.getByLabelText("PAN")).toHaveValue("AAEZD1234A");
    expect(within(dialog).getByText(/Country India, currency INR\./)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeEnabled();
  });

  it("has no country or currency inputs in either company's dialog", async () => {
    as("usr-sujith");
    // E6.3: India gains the GS1 prefix box; Singapore keeps 4.
    for (const [name, boxes] of [["ENZI India", 5], ["ENZI Singapore", 4]] as const) {
      const dialog = await open(name);
      expect(within(dialog).getAllByRole("textbox")).toHaveLength(boxes);
      expect(within(dialog).queryByRole("combobox")).not.toBeInTheDocument();
      expect(within(dialog).queryByLabelText(/country|currency/i)).not.toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await closed();
    }
  });

  it("Singapore asks for a UEN and refuses a PAN, saving nothing", async () => {
    as("usr-farah");
    await open("ENZI Singapore");
    expect(screen.queryByLabelText("PAN")).not.toBeInTheDocument();
    expect(screen.getByLabelText("UEN")).toHaveValue("201912345K");
    type("UEN", "AAEZD1234A");
    save();
    expect(await screen.findByText("Enter a UEN, like 201912345K.")).toBeInTheDocument();
    expect(screen.queryByText("Enter a 10-character PAN, like AAEZD1234A.")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(stored("co-sg")).toBeUndefined();
  });

  it("Singapore saves a lower-case T-style UEN as upper case", async () => {
    as("usr-farah");
    await open("ENZI Singapore");
    type("UEN", " t08ab1234c ");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ENZI Singapore is saved."));
    expect(stored("co-sg")).toMatchObject({ taxId: "T08AB1234C", country: "Singapore", currency: "SGD" });
  });

  it("a blank name and a bad PAN refuse one at a time: the name first, then the PAN", async () => {
    as("usr-farah");
    await open("ENZI India");
    type("Company name", "   ");
    type("PAN", "123");
    save();
    expect(await screen.findByText("Enter the company name.")).toBeInTheDocument();
    expect(screen.queryByText("Enter a 10-character PAN, like AAEZD1234A.")).not.toBeInTheDocument();
    type("Company name", "ENZI India");
    save();
    expect(await screen.findByText("Enter a 10-character PAN, like AAEZD1234A.")).toBeInTheDocument();
    expect(screen.queryByText("Enter the company name.")).not.toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(stored("co-in")).toBeUndefined();
  });

  it("fixing a refusal and saving again saves, toasts once and closes", async () => {
    as("usr-farah");
    await open("ENZI India");
    type("PAN", "AAEZD12345");
    save();
    expect(await screen.findByText("Enter a 10-character PAN, like AAEZD1234A.")).toBeInTheDocument();
    type("PAN", "AAEZD1234B");
    save();
    await closed();
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith("ENZI India is saved.");
    expect(stored("co-in")).toMatchObject({ taxId: "AAEZD1234B" });
    expect(screen.queryByText("Enter a 10-character PAN, like AAEZD1234A.")).not.toBeInTheDocument();
  });

  it("trims every field and upper-cases the tax ID before saving", async () => {
    as("usr-sujith");
    await open("ENZI India");
    type("Company name", "  ENZI India  ");
    type("Legal name", "  ENZI Apparel Ltd  ");
    type("Registered address", "\n  Pune  \n");
    type("PAN", "  aaezd1234b ");
    save();
    await closed();
    expect(stored("co-in")).toMatchObject({ name: "ENZI India", legalName: "ENZI Apparel Ltd", address: "Pune", taxId: "AAEZD1234B" });
    expect(screen.getByText("AAEZD1234B")).toBeInTheDocument();
  });

  it("clearing the legal name and address saves them empty and the card shows Not set", async () => {
    as("usr-farah");
    await open("ENZI India");
    type("Legal name", "   ");
    type("Registered address", "");
    save();
    await closed();
    expect(stored("co-in")).toMatchObject({ legalName: "", address: "", taxId: "AAEZD1234A" });
    expect(screen.getAllByText("Not set")).toHaveLength(2);
  });

  it("clearing the tax ID is allowed (it is optional)", async () => {
    as("usr-farah");
    await open("ENZI India");
    type("PAN", "  ");
    save();
    await closed();
    expect(stored("co-in")).toMatchObject({ taxId: "" });
  });

  it("Cancel after edits saves nothing, and reopening shows the stored values", async () => {
    as("usr-farah");
    await open("ENZI India");
    type("Company name", "Changed");
    type("Legal name", "Changed Ltd");
    type("PAN", "ZZZZZ9999Z");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    expect(toast).not.toHaveBeenCalled();
    expect(stored("co-in")).toBeUndefined();
    await open("ENZI India");
    expect(screen.getByLabelText("Company name")).toHaveValue("ENZI India");
    expect(screen.getByLabelText("Legal name")).toHaveValue("ENZI Apparel Pvt Ltd (demo)");
    expect(screen.getByLabelText("PAN")).toHaveValue("AAEZD1234A");
  });

  it("a double click on Save saves once", async () => {
    as("usr-farah");
    await open("ENZI India");
    type("Legal name", "Once Ltd");
    const button = screen.getByRole("button", { name: "Save" });
    fireEvent.click(button);
    fireEvent.click(button);
    await closed();
    await new Promise((r) => setTimeout(r, 20));
    expect(toast).toHaveBeenCalledTimes(1);
    const audit = (localStorage.getItem("enzi:v1:audit") ?? "")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as { store: string; recordId: string; action: string });
    expect(audit.filter((a) => a.store === "companies" && a.recordId === "co-in" && a.action === "update")).toHaveLength(1);
  });

  it.each(["usr-priya", "usr-rajesh", "usr-anil", "usr-aditi"])("%s has no money.post: read-only with the R11 sentence", async (id) => {
    as(id);
    await screen.findByText("ENZI India");
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
    expect(screen.getByText("Only finance and the founder can change company details and GSTINs.")).toBeInTheDocument();
    expect(screen.getByText("AAEZD1234A")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "GSTINs" })).toBeInTheDocument();
  });

  it.each(["usr-farah", "usr-sujith"])("%s (finance or founder) can edit both companies, with no R11 sentence", async (id) => {
    as(id);
    expect(await screen.findByRole("button", { name: "Edit ENZI India" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit ENZI Singapore" })).toBeInTheDocument();
    expect(screen.queryByText("Only finance and the founder can change company details and GSTINs.")).not.toBeInTheDocument();
  });

  it("only the India card links GSTINs, to /settings/gstins", async () => {
    as("usr-farah");
    await screen.findByText("ENZI India");
    const links = screen.getAllByRole("link", { name: "GSTINs" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/settings/gstins");
    expect(screen.getByText("ENZI Singapore holds a UEN, not a GSTIN.")).toBeInTheDocument();
    expect(screen.getByText("UEN")).toBeInTheDocument();
    expect(screen.getByText("PAN")).toBeInTheDocument();
  });
});
