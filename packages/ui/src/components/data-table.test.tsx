import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { useState } from "react";
import { vi } from "vitest";

import { DataTable } from "./data-table";

type Row = { id: number; name: string; qty: number };

const columns: ColumnDef<Row>[] = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "qty", header: "Qty", meta: { numeric: true, highlight: (r) => r.qty < 0 } },
];

const rows1000: Row[] = Array.from({ length: 1000 }, (_, i) => ({
  id: i,
  name: `Item ${String(i).padStart(4, "0")}`,
  qty: i,
}));

function bodyRows() {
  return screen.getAllByRole("row").slice(1);
}

describe("DataTable", () => {
  it("renders 1,000 rows paginated (25 per page)", () => {
    render(<DataTable data={rows1000} columns={columns} caption="All items" />);
    expect(bodyRows()).toHaveLength(25);
    expect(screen.getByText("1–25 of 1,000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("26–50 of 1,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
  });

  it("shows the caption and right-aligns numeric columns", () => {
    render(<DataTable data={rows1000.slice(0, 2)} columns={columns} caption="Open orders" />);
    expect(screen.getByRole("table", { name: "Open orders" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Qty" })).toHaveClass("text-right");
    expect(screen.getByText("1").closest("td")).toHaveClass("text-right", "font-mono");
  });

  it("sort toggles ascending then descending", () => {
    const data: Row[] = [
      { id: 1, name: "B", qty: 2 },
      { id: 2, name: "A", qty: 1 },
    ];
    render(<DataTable data={data} columns={columns} caption="c" />);
    const header = screen.getByRole("columnheader", { name: "Name" });
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "ascending");
    expect(within(bodyRows()[0]).getByText("A")).toBeInTheDocument();
    fireEvent.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "descending");
    expect(within(bodyRows()[0]).getByText("B")).toBeInTheDocument();
  });

  it("search filters rows", () => {
    render(<DataTable data={rows1000} columns={columns} caption="c" searchable />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), {
      target: { value: "Item 0042" },
    });
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText("1–1 of 1")).toBeInTheDocument();
  });

  it("row click calls back with the row", () => {
    const onRowClick = vi.fn();
    render(<DataTable data={rows1000.slice(0, 3)} columns={columns} caption="c" onRowClick={onRowClick} />);
    fireEvent.click(screen.getByText("Item 0001"));
    expect(onRowClick).toHaveBeenCalledWith(rows1000[1]);
  });

  it("shows the empty text when there are no rows", () => {
    render(<DataTable data={[]} columns={columns} caption="c" emptyText="Nothing needs you right now." />);
    expect(screen.getByText("Nothing needs you right now.")).toBeInTheDocument();
  });

  it("shows skeleton rows while loading", () => {
    render(<DataTable data={[]} columns={columns} caption="c" loading />);
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Nothing to show here.")).toBeNull();
  });

  it("highlights a cell and a row", () => {
    render(
      <DataTable
        data={[{ id: 1, name: "Short", qty: -120 }]}
        columns={columns}
        caption="c"
        highlightRow={(r) => r.qty < 0}
      />,
    );
    expect(screen.getByText("-120").closest("td")).toHaveClass("bg-highlight");
    expect(bodyRows()[0]).toHaveClass("bg-highlight-row");
  });

  it("keeps a cell's button and input while inline columns are remade, and shows new values", () => {
    const Inline = ({ n }: { n: number }) => {
      const [text, setText] = useState("");
      return (
        <DataTable
          data={[{ id: 1, name: "A", qty: n }]}
          columns={[
            { id: "act", header: () => <span>Do {n}</span>, cell: () => <button>Act {n}</button> },
            { id: "in", header: "In", cell: () => <input aria-label="Note" value={text} onChange={(e) => setText(e.target.value)} /> },
            {
              id: "hook",
              header: "Hook",
              cell: function Cell() {
                const [first] = useState(n);
                return <span>first {first}</span>;
              },
            },
          ]}
          caption="c"
        />
      );
    };
    const { rerender } = render(<Inline n={1} />);
    const button = screen.getByRole("button", { name: "Act 1" });
    const input = screen.getByRole("textbox", { name: "Note" });
    input.focus();
    fireEvent.change(input, { target: { value: "typed" } });
    expect(screen.getByRole("textbox", { name: "Note" })).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("typed");

    rerender(<Inline n={2} />);
    expect(screen.getByRole("button", { name: "Act 2" })).toBe(button);
    expect(screen.getByText("Do 2")).toBeInTheDocument();
    expect(screen.getByText("first 1")).toBeInTheDocument();
  });

  it("keeps a cell's state with its record when rows are removed, inserted or re-sorted", () => {
    function Open({ name }: { name: string }) {
      const [open, setOpen] = useState(false);
      return <button onClick={() => setOpen(true)}>{open ? `${name} open` : name}</button>;
    }
    const table = (names: string[]) => (
      <DataTable
        data={names.map((name) => ({ id: name, name }))}
        columns={[{ accessorKey: "name", header: "Name", cell: ({ row }) => <Open name={row.original.name} /> }]}
        caption="c"
      />
    );
    const buttons = () => bodyRows().map((r) => within(r).getByRole("button").textContent);
    const { rerender } = render(table(["b", "c"]));
    fireEvent.click(screen.getByRole("button", { name: "b" }));
    rerender(table(["a", "b", "c"]));
    expect(buttons()).toEqual(["a", "b open", "c"]);
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(buttons()).toEqual(["c", "b open", "a"]);
    rerender(table(["a", "c"]));
    expect(buttons()).toEqual(["c", "a"]);
  });

  it.each([
    ["no id", [{ name: "x" }, { name: "y" }]],
    ["a repeated id", [{ id: "1", name: "x" }, { id: "1", name: "y" }]],
  ])("shows every row with %s, without a key warning", (_, data) => {
    const error = vi.spyOn(console, "error");
    render(<DataTable<{ name: string }> data={data} columns={[{ accessorKey: "name", header: "Name" }]} caption="c" />);
    expect(bodyRows()).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
