import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { AppProviders } from "@/src/data/providers";

import { DefectReport } from "./report";

beforeEach(() => localStorage.clear());
// Radix Select scrolls the chosen option into view, which jsdom does not have.
Element.prototype.scrollIntoView = () => {};

const show = async () => {
  render(<DefectReport />, { wrapper: AppProviders });
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-31" } });
  return screen.findByRole("table", { name: "Defect report" });
};

describe("defect report page", () => {
  it("shows the seeded defects with a total row; a row opens its inspections and takes focus back", async () => {
    const table = await show();
    const rows = within(table).getAllByRole("row");
    const found = rows.slice(1, -1).map((r) => Number(within(r).getAllByRole("cell")[2]!.textContent));
    expect(found.length).toBeGreaterThan(1);
    expect(found).toEqual([...found].sort((a, b) => b - a));
    expect(within(rows.at(-1)!).getAllByRole("cell")[2]).toHaveTextContent(String(found.reduce((a, b) => a + b, 0)));

    const open = within(table).getAllByRole("button", { name: /^Inspections for Loose thread/ })[0]!;
    open.focus(); // a browser focuses a clicked button; fireEvent.click does not
    fireEvent.click(open);
    expect(within(screen.getByRole("dialog")).getAllByRole("link")[0]).toHaveAttribute("href", expect.stringContaining("/making/inspections/view?id="));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(open).toHaveFocus());
  });

  it("refuses an end date before the start date", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-11-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The end date is before the start date.");
  });

  it("keeps the chosen supplier named when the period has nothing from them", async () => {
    let table = await show();
    const pick = async (option: string) => {
      fireEvent.click(screen.getByRole("combobox", { name: "Supplier" }));
      fireEvent.click(await screen.findByRole("option", { name: option }));
    };
    const dates = (from: string, to: string) => {
      fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
      fireEvent.change(screen.getByLabelText("To"), { target: { value: to } });
    };
    const suppliersShown = () =>
      within(table)
        .getAllByRole("row")
        .slice(1, -1)
        .map((r) => within(r).getAllByRole("cell")[1]!.textContent!);

    // The seeded November inspection belongs to one supplier; pick one of the others.
    const all = suppliersShown();
    dates("2026-11-01", "2026-11-30");
    table = screen.getByRole("table", { name: "Defect report" });
    const [november] = suppliersShown();
    const other = all.find((name) => name !== november)!;
    dates("2026-12-01", "2026-12-31");
    await pick(other);

    dates("2026-11-01", "2026-11-30");
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent(other);
    expect(screen.getByText("No defects for these filters in this period.")).toBeInTheDocument();

    await pick("All suppliers");
    table = screen.getByRole("table", { name: "Defect report" });
    expect(suppliersShown()).toEqual([november]);
  });
});
