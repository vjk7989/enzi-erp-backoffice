// E26.9 edges: a printed table holds every row the person chose to see, then the page they had comes back.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTable } from "./data-table";

type Row = { id: string; name: string; group: string };
/** Row 1, 3, 5 ... are in group "odd": 60 of 120. */
const make = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, name: `Row ${i + 1}`, group: i % 2 === 0 ? "odd" : "even" }));
const columns = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "group", header: "Group" },
];
const fire = (name: "beforeprint" | "afterprint") => act(() => void window.dispatchEvent(new Event(name)));
const names = (table = screen.getByRole("table")) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((r) => r.querySelector("td")!.textContent);
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));

describe("DataTable printing edges (E26.9)", () => {
  it("prints every row that matches the search, in the chosen order, and no other row", () => {
    render(<DataTable data={make(120)} columns={columns} caption="Rows" searchable />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "odd" } });
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    next();
    fire("beforeprint");
    expect(names()).toEqual(Array.from({ length: 60 }, (_, i) => `Row ${119 - 2 * i}`));
    fire("afterprint");
    expect(names()).toEqual(Array.from({ length: 25 }, (_, i) => `Row ${69 - 2 * i}`));
    expect(screen.getByText("26–50 of 60")).toBeInTheDocument();
  });

  it("two print events in a row still return to the page the person had, and the next print works again", () => {
    render(<DataTable data={make(60)} columns={columns} caption="Rows" />);
    next();
    next();
    for (let i = 0; i < 2; i++) {
      fire("beforeprint");
      fire("beforeprint");
      expect(names()).toHaveLength(60);
      fire("afterprint");
      expect(names()).toEqual(Array.from({ length: 10 }, (_, k) => `Row ${51 + k}`));
    }
  });

  it("an end of printing without a start changes nothing", () => {
    render(<DataTable data={make(60)} columns={columns} caption="Rows" />);
    next();
    fire("afterprint");
    expect(screen.getByText("26–50 of 60")).toBeInTheDocument();
  });

  it("rows that arrive after the first render are printed too", () => {
    const { rerender } = render(<DataTable data={make(3)} columns={columns} caption="Rows" />);
    rerender(<DataTable data={make(110)} columns={columns} caption="Rows" />);
    fire("beforeprint");
    expect(names()).toHaveLength(110);
    fire("afterprint");
    expect(screen.getByText("1–25 of 110")).toBeInTheDocument();
  });

  it("two tables on one page each print whole and each keep their own page; an empty one stays empty", () => {
    render(
      <>
        <DataTable data={make(60)} columns={columns} caption="First" />
        <DataTable data={make(30)} columns={columns} caption="Second" />
        <DataTable data={[]} columns={columns} caption="None" />
      </>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    const table = (name: string) => screen.getByRole("table", { name });
    fire("beforeprint");
    expect([names(table("First")).length, names(table("Second")).length, names(table("None")).length]).toEqual([60, 30, 0]);
    fire("afterprint");
    expect(names(table("First"))[0]).toBe("Row 26");
    expect(names(table("Second"))).toHaveLength(25);
    expect(screen.getByText("Nothing to show here.")).toBeInTheDocument();
  });
});

describe("headings and search on paper", () => {
  const heading = (name: string) => screen.getByRole("columnheader", { name });

  it("has no button in any heading while printing, then sorts on from where the person was", () => {
    render(<DataTable data={make(60)} columns={[...columns, { accessorKey: "id", header: "Id", enableSorting: false }]} caption="Rows" />);
    const press = () => fireEvent.click(screen.getByRole("button", { name: "Name" }));
    press();
    press();
    expect(heading("Name")).toHaveAttribute("aria-sort", "descending");
    fire("beforeprint");
    fire("beforeprint");
    expect(screen.getAllByRole("columnheader").map((h) => [h.textContent, h.querySelector("button, svg")])).toEqual([["Name", null], ["Group", null], ["Id", null]]);
    expect(heading("Name")).toHaveAttribute("aria-sort", "descending");
    expect(names()).toEqual(Array.from({ length: 60 }, (_, i) => `Row ${60 - i}`));
    fire("afterprint");
    expect(screen.queryByRole("button", { name: "Id" })).toBeNull();
    expect(screen.getByRole("button", { name: "Group" })).toBeInTheDocument();
    expect(heading("Name")).toHaveAttribute("aria-sort", "descending");
    expect(names()[0]).toBe("Row 60");
    fireEvent.click(screen.getByRole("button", { name: "Group" }));
    expect(heading("Group")).toHaveAttribute("aria-sort", "ascending");
  });

  it("leaves the search box out of the print and keeps what was typed", () => {
    render(<DataTable data={make(60)} columns={columns} caption="Rows" searchable />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "odd" } });
    expect(screen.getByRole("searchbox")).toHaveClass("print:hidden"); // jsdom applies no print styles
    fire("beforeprint");
    fire("afterprint");
    expect(screen.getByRole("searchbox")).toHaveValue("odd");
    expect(names()).toHaveLength(25);
    expect(screen.getByText("1–25 of 30")).toBeInTheDocument();
  });
});
