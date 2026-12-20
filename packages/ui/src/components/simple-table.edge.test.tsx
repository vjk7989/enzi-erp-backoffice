import { render, screen, within } from "@testing-library/react";

import { SimpleTable } from "./simple-table";

const columns = [
  { key: "name", header: "Item" },
  { key: "qty", header: "Qty", align: "right" as const },
];

const cellTexts = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

describe("SimpleTable edges (E30.5)", () => {
  it("a row missing a column key renders an empty cell, keeping the column count", () => {
    render(<SimpleTable columns={columns} rows={[{ name: "Shirt" }]} />);
    const row = screen.getAllByRole("row")[1];
    expect(within(row).getAllByRole("cell")).toHaveLength(2);
    expect(cellTexts(row)).toEqual(["Shirt", ""]);
  });

  it("row keys that are not columns are ignored", () => {
    render(<SimpleTable columns={columns} rows={[{ name: "Shirt", qty: 1, secret: "hidden-value" }]} />);
    expect(cellTexts(screen.getAllByRole("row")[1])).toEqual(["Shirt", "1"]);
    expect(screen.queryByText("hidden-value")).not.toBeInTheDocument();
  });

  it("a cell can be a ReactNode", () => {
    render(<SimpleTable columns={columns} rows={[{ name: <a href="/sku/1">Shirt</a>, qty: 2 }]} />);
    expect(within(screen.getAllByRole("row")[1]).getByRole("link", { name: "Shirt" })).toHaveAttribute("href", "/sku/1");
  });

  it("a numeric 0 cell shows 0, not an empty cell", () => {
    render(<SimpleTable columns={columns} rows={[{ name: "Scarf", qty: 0 }]} footer={[{ name: "Total", qty: 0 }]} />);
    expect(cellTexts(screen.getAllByRole("row")[1])).toEqual(["Scarf", "0"]);
    expect(cellTexts(screen.getAllByRole("row")[2])).toEqual(["Total", "0"]);
  });

  it("no caption (or an empty one) renders no caption element and no accessible name", () => {
    const { container, rerender } = render(<SimpleTable columns={columns} rows={[]} />);
    expect(container.querySelector("caption")).toBeNull();
    expect(screen.getByRole("table")).not.toHaveAccessibleName();
    rerender(<SimpleTable columns={columns} rows={[]} caption="" />);
    expect(container.querySelector("caption")).toBeNull();
  });

  it("the caption is visually hidden (sr-only)", () => {
    const { container } = render(<SimpleTable columns={columns} rows={[]} caption="Lines" />);
    expect(container.querySelector("caption")).toHaveClass("sr-only");
  });

  it("footer rows sit in a tfoot after tbody, right-aligned where the column says so", () => {
    const { container } = render(
      <SimpleTable columns={columns} rows={[{ name: "Shirt", qty: 3 }]} footer={[{ name: "Total", qty: 3 }]} />,
    );
    const table = container.querySelector("table")!;
    expect(Array.from(table.children).map((c) => c.tagName)).toEqual(["THEAD", "TBODY", "TFOOT"]);
    const foot = table.querySelector("tfoot")!;
    expect(within(foot).getByRole("cell", { name: "3" })).toHaveClass("text-right");
    expect(within(foot).getByRole("cell", { name: "Total" })).toHaveClass("text-left");
  });

  it("an empty footer array renders no tfoot", () => {
    const { container } = render(<SimpleTable columns={columns} rows={[{ name: "a", qty: 1 }]} footer={[]} />);
    expect(container.querySelector("tfoot")).toBeNull();
  });

  it("every header cell is a th with scope=col, and a column className reaches header and cells", () => {
    render(<SimpleTable columns={[...columns, { key: "note", header: "Note", className: "w-40" }]} rows={[{ note: "x" }]} />);
    const headers = screen.getAllByRole("columnheader");
    expect(headers).toHaveLength(3);
    for (const h of headers) {
      expect(h.tagName).toBe("TH");
      expect(h).toHaveAttribute("scope", "col");
    }
    expect(screen.getByRole("columnheader", { name: "Note" })).toHaveClass("w-40");
    expect(screen.getByRole("cell", { name: "x" })).toHaveClass("w-40");
  });

  it("not dense uses the regular padding, dense the tighter one", () => {
    const { rerender } = render(<SimpleTable columns={columns} rows={[{ name: "a", qty: 1 }]} />);
    expect(screen.getByRole("cell", { name: "a" })).toHaveClass("px-4", "py-2");
    rerender(<SimpleTable columns={columns} rows={[{ name: "a", qty: 1 }]} dense />);
    expect(screen.getByRole("cell", { name: "a" })).toHaveClass("px-3", "py-1");
    expect(screen.getByRole("cell", { name: "a" })).not.toHaveClass("py-2");
  });

  it("uses tokens only: no hex, rgb()/hsl() or Tailwind palette colour classes anywhere", () => {
    const { container } = render(
      <SimpleTable caption="c" columns={columns} rows={[{ name: "a", qty: 1 }]} footer={[{ name: "t", qty: 1 }]} dense />,
    );
    const palette =
      /\b(?:bg|text|border|ring|shadow|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)\b/;
    const classes = Array.from(container.querySelectorAll("[class]")).map((el) => el.getAttribute("class")!);
    expect(classes.length).toBeGreaterThan(0);
    for (const cls of classes) {
      expect(cls).not.toMatch(/#[0-9a-fA-F]{3,8}|rgb\(|rgba\(|hsl\(/);
      expect(cls).not.toMatch(palette);
    }
  });
});
