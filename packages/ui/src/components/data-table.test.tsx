import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";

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
});
