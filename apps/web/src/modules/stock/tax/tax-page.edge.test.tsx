import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { toast } from "@enzi/ui";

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

const LIMIT = "Enter the price limit per piece in whole rupees, like 2500.";
const ORDER = "The rate up to the limit must be lower than the rate above it.";
const READ_ONLY = "Only finance and the founder can change the tax master.";

const as = (id: string) => {
  localStorage.setItem(SESSION_KEY, id);
  return render(<TaxPage />, { wrapper: AppProviders });
};
const table = () => screen.getByRole("table", { name: "HSN codes", hidden: true });
const rows = () => table().querySelectorAll("tbody tr");
const openAdd = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Add HSN code" }));
  return screen.findByRole("dialog");
};
const fill = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const pick = (label: string) => fireEvent.keyDown(screen.getByRole("combobox", { name: label }), { key: "Enter" });
const choose = async (label: string, option: string) => {
  pick(label);
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const search = async (q: string) => fireEvent.change(await screen.findByLabelText("Search the table"), { target: { value: q } });
/** The table row whose HSN code cell is exactly `code`. */
const rowOf = async (code: string) => {
  await search(code);
  const cell = await within(table()).findByText(code, { selector: "span.font-mono" });
  return cell.closest("tr")!;
};
const band = async (upTo: string) => {
  await choose("Rate", "Lower rate up to a price");
  fill("Price limit per piece, before tax, in rupees", upTo);
};

describe("Tax master page edges (E2.2)", () => {
  // AC2 / R1: input is trimmed; 6 and 8 digit codes are valid
  it("trims spaces round the code and saves a 6-digit code", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "  611420  ");
    fill("Description", "  Knitted other  ");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 611420 is added."));
    const row = await rowOf("611420");
    expect(within(row).getByText("Knitted other")).toBeInTheDocument();
    expect(within(row).getByText("18%")).toBeInTheDocument();
  });

  it("saves an 8-digit code", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "61142000");
    fill("Description", "Knitted cotton");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 61142000 is added."));
    expect(await rowOf("61142000")).toBeTruthy();
  });

  // R1: exact match only, so 610910 is not a duplicate of 6109
  it("adds 610910 next to 6109 without a duplicate refusal", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "610910");
    fill("Description", "T-shirts of cotton");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 610910 is added."));
    expect(screen.queryByText(/is already in the tax master/)).toBeNull();
    await search("6109");
    await waitFor(() => expect(rows()).toHaveLength(2));
  });

  // R1 boundary: 120 is the limit
  it("refuses a 121-character description and saves nothing; 120 saves", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "a".repeat(121));
    save();
    expect(await screen.findByText("Use 120 characters or fewer.")).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(25);
    fill("Description", "a".repeat(120));
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6114 is added."));
  });

  // R2: limit must be a whole number > 0
  it.each(["0", "2500.5", "-1"])("refuses a band limit of %s with the limit sentence", async (upTo) => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    await band(upTo);
    save();
    expect(await screen.findByText(LIMIT)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
    expect(rows()).toHaveLength(25);
  });

  // R2: a blank limit is a bad limit and must give the plain sentence, not a raw zod message
  it("refuses a blank band limit with the limit sentence", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    await band("");
    save();
    expect(await screen.findByText(LIMIT)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  // R2: low >= high, equal side of the boundary
  it("refuses a band whose low rate equals the high rate", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    await band("2500");
    await choose("Rate up to the limit", "18%");
    save();
    expect(await screen.findByText(ORDER)).toBeInTheDocument();
    expect(toast).not.toHaveBeenCalled();
  });

  // R2: 0 is a valid slab; rateText flat
  it("saves a flat 0% code and the row reads 0%", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "4901");
    fill("Description", "Printed books");
    await choose("GST rate", "0%");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 4901 is added."));
    const row = await rowOf("4901");
    expect(within(row).getByText("0%")).toBeInTheDocument();
    expect(within(row).getByText("None planned")).toBeInTheDocument();
  });

  // §4.1 "Rate today" column shows rateText of the band
  it("shows the band's rateText in the Rate today column", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    await band("1000");
    await choose("Rate above the limit", "40%");
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6114 is added."));
    const row = await rowOf("6114");
    const header = within(table()).getByRole("columnheader", { name: "Rate today", hidden: true });
    const col = [...header.parentElement!.children].indexOf(header);
    expect(row.children[col]).toHaveTextContent("5% up to ₹1,000 a piece, else 40%");
  });

  // AC3 / R1: code read-only; the record is not compared with itself
  it("edit: code is read-only text and an unchanged description saves without a duplicate refusal", async () => {
    as("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "Edit 6109" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("textbox", { name: "HSN code" })).toBeNull();
    expect(within(dialog).getByText("6109", { selector: "#h-code" })).toBeInTheDocument();
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6109 is saved."));
    expect(screen.queryByText("HSN 6109 is already in the tax master.")).toBeNull();
    expect(rows()).toHaveLength(25);
  });

  // R10: double-click saves once
  it("saves once on a double-click of Save", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    save();
    save();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("HSN 6114 is added."));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast).toHaveBeenCalledTimes(1);
    await search("6114");
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  // R10: closing never asks and keeps nothing
  it("Cancel keeps nothing: add fields reset and an edit is not stored", async () => {
    as("usr-farah");
    await openAdd();
    fill("HSN code", "6114");
    fill("Description", "Other");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rows()).toHaveLength(25);
    await openAdd();
    expect(screen.getByLabelText("HSN code")).toHaveValue("");
    expect(screen.getByLabelText("Description")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(await screen.findByRole("button", { name: "Edit 6109" }));
    await screen.findByRole("dialog");
    fill("Description", "Changed but cancelled");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText("Changed but cancelled")).toBeNull();
    expect(toast).not.toHaveBeenCalled();
  });

  // R9 / ADR-134: money.post decides, not style.manage
  it.each(["usr-farah", "usr-sujith"])("%s (money.post) can add and edit", async (id) => {
    as(id);
    expect(await screen.findByRole("button", { name: "Add HSN code" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Edit 6109" })).toBeInTheDocument();
    expect(screen.queryByText(READ_ONLY)).toBeNull();
  });

  it("a buyer with style.manage but not money.post sees the read-only sentence and no buttons", async () => {
    as("usr-aditi");
    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    await screen.findByText("6109");
    expect(screen.queryByRole("button", { name: /Add HSN|Edit / })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  // §4.1 Used by
  it("Used by reads Not used for an unused code and the count for a materials-only code", async () => {
    as("usr-farah");
    expect(within(await rowOf("6105")).getByText("Not used")).toBeInTheDocument();
    expect(within(await rowOf("6006")).getByText("14 materials")).toBeInTheDocument();
    expect(within(await rowOf("9606")).getByText("2 materials")).toBeInTheDocument();
  });
});
