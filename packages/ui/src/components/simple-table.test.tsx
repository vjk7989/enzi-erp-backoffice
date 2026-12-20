import { render, screen, within } from "@testing-library/react";

import { SimpleTable } from "./simple-table";

const columns = [
  { key: "name", header: "Item" },
  { key: "qty", header: "Qty", align: "right" as const },
];
const rows = [
  { name: "Shirt", qty: 3 },
  { name: "Scarf", qty: 5 },
];

describe("SimpleTable", () => {
  it("renders headers as column headers", () => {
    render(<SimpleTable columns={columns} rows={rows} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Item", "Qty"]);
  });

  it("puts each cell under its column key", () => {
    render(<SimpleTable columns={columns} rows={rows} />);
    const r = screen.getAllByRole("row")[2];
    expect(within(r).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Scarf", "5"]);
  });

  it("right-aligns columns with align right, header and cells", () => {
    render(<SimpleTable columns={columns} rows={rows} />);
    expect(screen.getByRole("columnheader", { name: "Qty" })).toHaveClass("text-right");
    expect(screen.getByRole("cell", { name: "3" })).toHaveClass("text-right");
    expect(screen.getByRole("cell", { name: "Shirt" })).toHaveClass("text-left");
  });

  it("uses the caption as the accessible name", () => {
    render(<SimpleTable columns={columns} rows={rows} caption="Lines on this order" />);
    expect(screen.getByRole("table", { name: "Lines on this order" })).toBeInTheDocument();
  });

  it("renders footer rows in a tfoot", () => {
    render(<SimpleTable columns={columns} rows={rows} footer={[{ name: "Total", qty: 8 }]} />);
    const foot = screen.getAllByRole("rowgroup")[2];
    expect(within(foot).getByRole("cell", { name: "Total" })).toBeInTheDocument();
    expect(within(foot).getByRole("cell", { name: "8" })).toHaveClass("text-right");
  });

  it("renders headers only for empty rows and no footer", () => {
    render(<SimpleTable columns={columns} rows={[]} />);
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(screen.getAllByRole("row")).toHaveLength(1);
    expect(screen.getAllByRole("rowgroup")).toHaveLength(2);
  });

  it("dense uses tighter padding", () => {
    render(<SimpleTable columns={columns} rows={rows} dense />);
    expect(screen.getByRole("cell", { name: "Shirt" })).toHaveClass("py-1");
  });
});
