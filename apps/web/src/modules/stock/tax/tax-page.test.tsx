import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

import { StylesList } from "../styles/styles-list";
import { TaxPage } from "./tax-page";

vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
});
beforeEach(() => {
  localStorage.clear();
  vi.mocked(toast).mockClear();
});
const as = (id: string, node = <TaxPage />) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(node, { wrapper: AppProviders });
};
const rows = () => screen.getByRole("table", { name: "HSN codes", hidden: true }).querySelectorAll("tbody tr");
const openAdd = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Add HSN code" }));
  return screen.findByRole("dialog");
};
const fill = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const pick = (label: string) => fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("Tax master page", () => {
  it("lists 25 codes and the 6109 row", async () => {
    as("usr-farah");
    const cell = await screen.findByText("6109");
    expect(rows()).toHaveLength(25);
    const row = cell.closest("tr")!;
    expect(within(row).getByText("5% up to ₹2,500 a piece, else 18%")).toBeInTheDocument();
    expect(within(row).getByText("None planned")).toBeInTheDocument();
    expect(within(row).getByText("7 styles · 4 departments · 1 material")).toBeInTheDocument();
  });

  it("adds 6114 as a band and refuses duplicate, bad shape and blank description", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6109");
    fill("Description", "x");
    save();
    expect(await screen.findByText("HSN 6109 is already in the tax master.")).toBeInTheDocument();
    fill("HSN code", "61X9");
    save();
    expect(await screen.findByText("Enter an HSN code of 4, 6 or 8 digits, like 6109.")).toBeInTheDocument();
    fill("HSN code", "6114");
    fill("Description", " ");
    save();
    expect(await screen.findByText("Enter a description.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(25);

    fill("Description", "Other garments, knitted");
    pick("Rate");
    fireEvent.click(await screen.findByRole("option", { name: "Lower rate up to a price" }));
    fill("Price limit per piece, before tax, in rupees", "2500");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6114 is added."));
    fireEvent.change(await screen.findByLabelText("Search the table"), { target: { value: "6114" } });
    const row = (await screen.findByText("6114")).closest("tr")!;
    expect(within(row).getByText("5% up to ₹2,500 a piece, else 18%")).toBeInTheDocument();
    expect(within(row).getByText("Not used")).toBeInTheDocument();
  });

  it("refuses a band whose low rate is not lower", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    pick("Rate");
    fireEvent.click(await screen.findByRole("option", { name: "Lower rate up to a price" }));
    pick("Rate up to the limit");
    fireEvent.click(await screen.findByRole("option", { name: "18%" }));
    pick("Rate above the limit");
    fireEvent.click(await screen.findByRole("option", { name: "5%" }));
    fill("Price limit per piece, before tax, in rupees", "2500");
    save();
    expect(await screen.findByText("The rate up to the limit must be lower than the rate above it.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  it("edits 6109: code read-only, description saves, one rate-history line", async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6109" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("textbox", { name: "HSN code" })).toBeNull();
    expect(within(dialog).getByText("From 1 Jul 2017: 5% up to ₹2,500 a piece, else 18%")).toBeInTheDocument();
    fill("Description", "T-shirts, knitted");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6109 is saved."));
    expect(await screen.findByText("T-shirts, knitted")).toBeInTheDocument();
  });

  it("is read-only for a store user", async () => {
    as("usr-priya");
    expect(await screen.findByText("Only finance and the founder can change the tax master.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Add HSN|Edit / })).toBeNull();
  });

  it("shows the Tax master link on the Styles list for a store user", async () => {
    as("usr-priya", <StylesList />);
    expect(await screen.findByRole("link", { name: "Tax master" })).toHaveAttribute("href", "/stock/styles/tax");
  });
});
