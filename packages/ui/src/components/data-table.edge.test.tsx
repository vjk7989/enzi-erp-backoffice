import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "./data-table";

// Radix Select (rows per page) uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

type Row = { id: number; name: string; qty?: number | null };

const columns: ColumnDef<Row>[] = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "qty", header: "Qty", meta: { numeric: true, highlight: (r) => (r.qty ?? 0) < 0 } },
];

function make(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({ id: i, name: `Item ${String(i).padStart(4, "0")}`, qty: i }));
}

function bodyRows() {
  return screen.getAllByRole("row").slice(1);
}

function firstCells() {
  return bodyRows().map((r) => r.querySelectorAll("td")[0]?.textContent);
}

describe("DataTable empty and loading", () => {
  it("empty data: default empty text, no body rows, no pagination", () => {
    render(<DataTable data={[]} columns={columns} caption="c" />);
    expect(screen.getByText("Nothing to show here.")).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByText(/of 0/)).toBeNull();
  });

  it("loading with data: skeleton rows replace data, no pagination, no empty text", () => {
    render(<DataTable data={make(30)} columns={columns} caption="c" loading emptyText="Empty!" />);
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
    expect(bodyRows()).toHaveLength(5);
    expect(screen.queryByText("Item 0000")).toBeNull();
    expect(screen.queryByText("Empty!")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("skeleton cell spans every column", () => {
    render(<DataTable data={[]} columns={columns} caption="c" loading />);
    expect(bodyRows()[0].querySelector("td")).toHaveAttribute("colspan", "2");
  });

  it("not loading: no aria-busy", () => {
    render(<DataTable data={make(1)} columns={columns} caption="c" />);
    expect(screen.getByRole("table")).not.toHaveAttribute("aria-busy");
  });
});

describe("DataTable sort on a numeric column", () => {
  const data: Row[] = [
    { id: 1, name: "B", qty: 20 },
    { id: 2, name: "A", qty: 3 },
    { id: 3, name: "C", qty: 100 },
  ];

  it("cycles through both directions and back to none, restoring the original order", () => {
    render(<DataTable data={data} columns={columns} caption="c" />);
    const header = screen.getByRole("columnheader", { name: "Qty" });
    const button = within(header).getByRole("button");
    expect(header).not.toHaveAttribute("aria-sort");

    const seen: string[] = [];
    fireEvent.click(button);
    seen.push(header.getAttribute("aria-sort") ?? "none");
    const firstOrder = firstCells();
    fireEvent.click(button);
    seen.push(header.getAttribute("aria-sort") ?? "none");
    const secondOrder = firstCells();
    expect(new Set(seen)).toEqual(new Set(["ascending", "descending"]));

    // Numeric, not string, ordering: 3 < 20 < 100.
    const asc = seen[0] === "ascending" ? firstOrder : secondOrder;
    const desc = seen[0] === "ascending" ? secondOrder : firstOrder;
    expect(asc).toEqual(["A", "B", "C"]);
    expect(desc).toEqual(["C", "B", "A"]);

    fireEvent.click(button);
    expect(header).not.toHaveAttribute("aria-sort");
    expect(firstCells()).toEqual(["B", "A", "C"]);
  });

  it("sorting sorts all pages, not only the visible one", () => {
    render(<DataTable data={make(60)} columns={columns} caption="c" />);
    const header = screen.getByRole("columnheader", { name: "Qty" });
    const button = within(header).getByRole("button");
    fireEvent.click(button);
    if (header.getAttribute("aria-sort") !== "descending") fireEvent.click(button);
    expect(firstCells()[0]).toBe("Item 0059");
  });
});

describe("DataTable search", () => {
  it("no match shows emptyText and hides pagination", () => {
    render(<DataTable data={make(30)} columns={columns} caption="c" searchable emptyText="No order matches." />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: "zzz" } });
    expect(screen.getByText("No order matches.")).toBeInTheDocument();
    expect(bodyRows()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  });

  it("is case-insensitive", () => {
    render(<DataTable data={make(30)} columns={columns} caption="c" searchable />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "item 0012" } });
    expect(firstCells()).toEqual(["Item 0012"]);
  });

  it("clearing the search restores all rows", () => {
    render(<DataTable data={make(30)} columns={columns} caption="c" searchable />);
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "Item 0012" } });
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByText("1–25 of 30")).toBeInTheDocument();
  });

  it("searching from page 2 shows the match (page resets)", () => {
    render(<DataTable data={make(60)} columns={columns} caption="c" searchable />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("26–50 of 60")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Item 0001" } });
    expect(firstCells()).toEqual(["Item 0001"]);
    expect(screen.getByText("1–1 of 1")).toBeInTheDocument();
  });

  it("no search box unless searchable", () => {
    render(<DataTable data={make(3)} columns={columns} caption="c" />);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("DataTable pagination boundaries", () => {
  it("exactly 25 rows: one page, both buttons disabled", () => {
    render(<DataTable data={make(25)} columns={columns} caption="c" />);
    expect(bodyRows()).toHaveLength(25);
    expect(screen.getByText("1–25 of 25")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("26 rows: second page holds one row and Next is then disabled", () => {
    render(<DataTable data={make(26)} columns={columns} caption="c" />);
    const next = screen.getByRole("button", { name: "Next" });
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(bodyRows()).toHaveLength(1);
    expect(screen.getByText("26–26 of 26")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
  });

  it("last page of 1,000 rows", () => {
    render(<DataTable data={make(1000)} columns={columns} caption="c" />);
    const next = screen.getByRole("button", { name: "Next" });
    for (let i = 0; i < 39; i++) fireEvent.click(next);
    expect(bodyRows()).toHaveLength(25);
    expect(firstCells()[24]).toBe("Item 0999");
    expect(next).toBeDisabled();
  });

  it("range figures over 999 use Western grouping on both ends (spec 2.3)", () => {
    render(<DataTable data={make(1000)} columns={columns} caption="c" />);
    const next = screen.getByRole("button", { name: "Next" });
    for (let i = 0; i < 39; i++) fireEvent.click(next);
    expect(screen.getByText("976–1,000 of 1,000")).toBeInTheDocument();
  });

  it("1 row: 1–1 of 1", () => {
    render(<DataTable data={make(1)} columns={columns} caption="c" />);
    expect(screen.getByText("1–1 of 1")).toBeInTheDocument();
  });

  it("rows per page can be set to 50", () => {
    render(<DataTable data={make(120)} columns={columns} caption="c" />);
    const trigger = screen.getByRole("combobox", { name: "Rows per page" });
    expect(trigger).toHaveTextContent("25");
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("option", { name: "50" }), { key: "Enter" });
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByText("1–50 of 120")).toBeInTheDocument();
  });

  it("data shrinking below the current page does not leave an empty page", () => {
    const { rerender } = render(<DataTable data={make(60)} columns={columns} caption="c" />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("51–60 of 60")).toBeInTheDocument();
    rerender(<DataTable data={make(10)} columns={columns} caption="c" />);
    expect(bodyRows().length).toBeGreaterThan(0);
  });
});

describe("DataTable columnFilters", () => {
  it("filters by a column value", () => {
    render(
      <DataTable data={make(1000)} columns={columns} caption="c" columnFilters={[{ id: "name", value: "Item 000" }]} />,
    );
    expect(screen.getByText("1–10 of 10")).toBeInTheDocument();
  });

  it("changing the columnFilters prop updates the rows", () => {
    const { rerender } = render(
      <DataTable data={make(100)} columns={columns} caption="c" columnFilters={[{ id: "name", value: "Item 0001" }]} />,
    );
    expect(firstCells()).toEqual(["Item 0001"]);
    rerender(<DataTable data={make(100)} columns={columns} caption="c" columnFilters={[]} />);
    expect(screen.getByText("1–25 of 100")).toBeInTheDocument();
  });

  it("a filter that matches nothing shows the empty text", () => {
    render(
      <DataTable data={make(10)} columns={columns} caption="c" emptyText="None." columnFilters={[{ id: "name", value: "zzz" }]} />,
    );
    expect(screen.getByText("None.")).toBeInTheDocument();
  });
});

describe("DataTable highlight, row click, alignment", () => {
  const data: Row[] = [
    { id: 1, name: "Short", qty: -120 },
    { id: 2, name: "Fine", qty: 40 },
  ];

  it("highlight cell and row apply only to matching rows", () => {
    render(<DataTable data={data} columns={columns} caption="c" highlightRow={(r) => (r.qty ?? 0) < 0} />);
    const [short, fine] = bodyRows();
    expect(short).toHaveClass("bg-highlight-row");
    expect(fine).not.toHaveClass("bg-highlight-row");
    expect(short.querySelectorAll("td")[1]).toHaveClass("bg-highlight", "text-status-amber-foreground");
    expect(fine.querySelectorAll("td")[1]).not.toHaveClass("bg-highlight");
    expect(short.querySelectorAll("td")[0]).not.toHaveClass("bg-highlight");
  });

  it("row click passes the original row; Enter and Space also open it", () => {
    const onRowClick = vi.fn();
    render(<DataTable data={data} columns={columns} caption="c" onRowClick={onRowClick} />);
    const [short, fine] = bodyRows();
    expect(short).toHaveAttribute("tabindex", "0");
    fireEvent.click(fine);
    expect(onRowClick).toHaveBeenLastCalledWith(data[1]);
    fireEvent.keyDown(short, { key: "Enter" });
    expect(onRowClick).toHaveBeenLastCalledWith(data[0]);
    fireEvent.keyDown(short, { key: " " });
    expect(onRowClick).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(short, { key: "a" });
    expect(onRowClick).toHaveBeenCalledTimes(3);
  });

  it("row click after sorting passes the row that was clicked", () => {
    const onRowClick = vi.fn();
    render(<DataTable data={data} columns={columns} caption="c" onRowClick={onRowClick} />);
    fireEvent.click(within(screen.getByRole("columnheader", { name: "Name" })).getByRole("button"));
    fireEvent.click(screen.getByText("Fine"));
    expect(onRowClick).toHaveBeenCalledWith(data[1]);
  });

  it("without onRowClick rows are not focusable", () => {
    render(<DataTable data={data} columns={columns} caption="c" />);
    expect(bodyRows()[0]).not.toHaveAttribute("tabindex");
  });

  it("numeric columns are right-aligned mono with data-numeric; text columns are left", () => {
    render(<DataTable data={data} columns={columns} caption="c" />);
    expect(screen.getByRole("columnheader", { name: "Qty" })).toHaveClass("text-right");
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveClass("text-left");
    const [nameCell, qtyCell] = Array.from(bodyRows()[0].querySelectorAll("td"));
    expect(qtyCell).toHaveClass("text-right", "font-mono");
    expect(qtyCell).toHaveAttribute("data-numeric");
    expect(nameCell).not.toHaveClass("text-right");
    expect(nameCell).not.toHaveAttribute("data-numeric");
  });

  it("headers use th scope=col and the table is named by its caption", () => {
    render(<DataTable data={data} columns={columns} caption="Open orders, newest first" />);
    expect(screen.getByRole("table", { name: "Open orders, newest first" })).toBeInTheDocument();
    for (const th of screen.getAllByRole("columnheader")) expect(th).toHaveAttribute("scope", "col");
  });
});

describe("DataTable missing values", () => {
  const data: Row[] = [
    { id: 1, name: "Has qty", qty: 5 },
    { id: 2, name: "Undefined qty" },
    { id: 3, name: "Null qty", qty: null },
  ];

  it("renders rows with undefined and null cells", () => {
    render(<DataTable data={data} columns={columns} caption="c" />);
    expect(bodyRows()).toHaveLength(3);
    expect(screen.getByText("Undefined qty")).toBeInTheDocument();
  });

  it("sorting a column with missing values does not crash", () => {
    render(<DataTable data={data} columns={columns} caption="c" />);
    const button = within(screen.getByRole("columnheader", { name: "Qty" })).getByRole("button");
    expect(() => {
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(button);
    }).not.toThrow();
    expect(bodyRows()).toHaveLength(3);
  });

  it("searching with missing values does not crash", () => {
    render(<DataTable data={data} columns={columns} caption="c" searchable />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "null" } });
    expect(firstCells()).toEqual(["Null qty"]);
  });

  it("an accessorFn returning undefined renders an empty cell", () => {
    const cols: ColumnDef<Row>[] = [
      { id: "missing", header: "Missing", accessorFn: () => undefined },
      { accessorKey: "name", header: "Name" },
    ];
    render(<DataTable data={data} columns={cols} caption="c" />);
    expect(bodyRows()[0].querySelectorAll("td")[0].textContent).toBe("");
  });
});
