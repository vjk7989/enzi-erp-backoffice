import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTable } from "./data-table";

const data = Array.from({ length: 60 }, (_, i) => ({ id: `r${i + 1}`, name: `Row ${i + 1}` }));
const columns = [{ accessorKey: "name", header: "Name" }];
const print = (name: "beforeprint" | "afterprint") => act(() => void window.dispatchEvent(new Event(name)));

describe("DataTable printing", () => {
  it("has plain headings while printing, sortable buttons again after", () => {
    render(<DataTable data={data} columns={columns} caption="Rows" />);
    print("beforeprint");
    expect(screen.queryByRole("button", { name: "Name" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
    print("afterprint");
    expect(screen.getByRole("button", { name: "Name" })).toBeInTheDocument();
  });

  it("shows every row while printing, then the page the person had, with the selection kept", () => {
    const selection = { selected: ["r30"], onChange: () => {}, rowId: (r: { id: string }) => r.id, label: (r: { name: string }) => r.name };
    render(<DataTable data={data} columns={columns} caption="Rows" selection={selection} />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    print("beforeprint");
    expect(screen.getAllByRole("row")).toHaveLength(61);
    expect(screen.getByRole("checkbox", { name: "Row 30" })).toBeChecked();
    print("afterprint");
    expect(screen.getAllByRole("row")).toHaveLength(26);
    expect(screen.getByText("26–50 of 60")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Row 30" })).toBeChecked();
  });
});
