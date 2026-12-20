import { render, screen } from "@testing-library/react";
import type { DataTable } from "@enzi/ui";
import type { ComponentProps } from "react";

import { ListScreen } from "./list-screen";

type Row = { id: string; name: string };
const columns: ComponentProps<typeof DataTable<Row>>["columns"] = [{ accessorKey: "name", header: "Name" }];
const rows: Row[] = [{ id: "a", name: "Alpha" }];

describe("ListScreen", () => {
  it("shows the header and an 'N of M noun' caption", () => {
    render(<ListScreen eyebrow="Buying" title="Suppliers" rows={rows} total={5} noun="suppliers" columns={columns} />);
    expect(screen.getByRole("heading", { level: 1, name: "Suppliers" })).toBeInTheDocument();
    expect(screen.getByText("1 of 5 suppliers")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("caption prop overrides the default", () => {
    render(<ListScreen eyebrow="B" title="T" rows={rows} total={5} noun="suppliers" caption="Custom caption" columns={columns} />);
    expect(screen.getByText("Custom caption")).toBeInTheDocument();
    expect(screen.queryByText("1 of 5 suppliers")).not.toBeInTheDocument();
  });

  it("renders the filter row only when filters are given", () => {
    const { container, rerender } = render(<ListScreen eyebrow="B" title="T" rows={rows} total={1} noun="x" columns={columns} />);
    const sections = container.firstElementChild!.children.length;
    rerender(<ListScreen eyebrow="B" title="T" rows={rows} total={1} noun="x" columns={columns} filters={<button>Chip</button>} />);
    expect(container.firstElementChild!.children).toHaveLength(sections + 1);
    expect(screen.getByRole("button", { name: "Chip" }).parentElement).toHaveClass("flex-wrap");
  });

  it("passes emptyText through to the table", () => {
    render(<ListScreen eyebrow="B" title="T" rows={[]} total={3} noun="x" columns={columns} emptyText="Nothing matches." />);
    expect(screen.getByText("Nothing matches.")).toBeInTheDocument();
    expect(screen.getByText("0 of 3 x")).toBeInTheDocument();
  });

  it("passes loading through (no empty text while loading)", () => {
    render(<ListScreen eyebrow="B" title="T" rows={[]} total={0} noun="x" columns={columns} loading emptyText="Nothing matches." />);
    expect(screen.queryByText("Nothing matches.")).not.toBeInTheDocument();
  });
});
