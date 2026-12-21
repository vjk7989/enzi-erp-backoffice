import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DataTable } from "@enzi/ui";
import type { ComponentProps, ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SuppliersList } from "@/src/modules/buying/suppliers/suppliers-list";

import { ListScreen } from "./list-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

type Row = { id: string; name: string };
const columns: ComponentProps<typeof DataTable<Row>>["columns"] = [{ accessorKey: "name", header: "Name" }];
const rows: Row[] = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta" },
];
const base = { eyebrow: "B", title: "T", noun: "things", columns };
const caption = () => document.querySelector("caption")?.textContent;

describe("ListScreen edges (E30.3)", () => {
  it("AC4 0 of 0: caption reads '0 of 0 noun'", () => {
    render(<ListScreen {...base} rows={[]} total={0} />);
    expect(caption()).toBe("0 of 0 things");
  });

  it("AC4 total smaller than rows is printed as given (pinned: no clamping)", () => {
    render(<ListScreen {...base} rows={rows} total={1} />);
    expect(caption()).toBe("2 of 1 things");
  });

  it("AC4 caption='' overrides the default (?? keeps the empty string); undefined falls back", () => {
    const { rerender } = render(<ListScreen {...base} rows={rows} total={2} caption="" />);
    expect(caption()).toBe("");
    rerender(<ListScreen {...base} rows={rows} total={2} caption={undefined} />);
    expect(caption()).toBe("2 of 2 things");
  });

  it("AC4 filters={null}, false or '' render no filter row", () => {
    const { container, rerender } = render(<ListScreen {...base} rows={rows} total={2} />);
    const n = container.firstElementChild!.children.length;
    for (const f of [null, false, ""] as ReactNode[]) {
      rerender(<ListScreen {...base} rows={rows} total={2} filters={f} />);
      expect(container.firstElementChild!.children).toHaveLength(n);
      // The filter row is the only direct child with flex-wrap.
      expect([...container.firstElementChild!.children].some((c) => c.classList.contains("flex-wrap"))).toBe(false);
    }
  });

  it("AC2 searchable passes through and filters the generic rows", async () => {
    render(<ListScreen {...base} rows={rows} total={2} searchable />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the table" }), { target: { value: "bet" } });
    await waitFor(() => expect(screen.queryByText("Alpha")).not.toBeInTheDocument());
    expect(screen.getByText("Beta")).toBeInTheDocument();
  });

  it("AC2 no searchable means no search box", () => {
    render(<ListScreen {...base} rows={rows} total={2} />);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("AC2 selection passes through with row-typed callbacks", () => {
    const onChange = vi.fn();
    render(
      <ListScreen
        {...base}
        rows={rows}
        total={2}
        selection={{ selected: ["a"], onChange, rowId: (r: Row) => r.id, label: (r: Row) => `Pick ${r.name}` }}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Pick Alpha" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Pick Beta" }));
    expect(onChange).toHaveBeenCalledWith(["a", "b"]);
  });

  it("AC2 loading passes through: table is busy and rows are not shown", () => {
    render(<ListScreen {...base} rows={rows} total={2} loading />);
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
  });

  it("actions undefined renders the header with no action buttons", () => {
    render(<ListScreen {...base} rows={rows} total={2} subtitle="Sub" />);
    expect(screen.getByRole("heading", { level: 1, name: "T" })).toBeInTheDocument();
    expect(screen.getByText("Sub")).toBeInTheDocument();
    const header = screen.getByRole("banner");
    expect(within(header).queryByRole("button")).not.toBeInTheDocument();
    expect(within(header).queryByRole("link")).not.toBeInTheDocument();
    // Title block is the only child of the header row: no empty actions wrapper.
    expect(header.firstElementChild!.children).toHaveLength(1);
  });
});

describe("Suppliers on ListScreen (E30.3 AC1/AC4)", () => {
  beforeEach(() => resetAll());
  const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

  it("country select lists the seed countries sorted after 'All countries'", async () => {
    ui(<SuppliersList />);
    await screen.findByText("15 of 15 suppliers");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Country" }), { key: "ArrowDown" });
    const names = screen.getAllByRole("option").map((o) => o.textContent);
    expect(names[0]).toBe("All countries");
    const rest = names.slice(1) as string[];
    expect(rest).toEqual([...rest].sort());
    expect(rest).toEqual(["Bangladesh", "China", "India", "Italy", "Portugal", "Singapore", "Sri Lanka", "Turkey", "Vietnam"]);
  });

  it("kind + status + country combine into the right count caption", async () => {
    ui(<SuppliersList />);
    await screen.findByText("15 of 15 suppliers");
    fireEvent.click(screen.getByRole("radio", { name: "Factories" }));
    await screen.findByText("5 of 15 suppliers");
    fireEvent.click(screen.getByRole("radio", { name: "Active" }));
    await screen.findByText("4 of 15 suppliers");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Country" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "India" }));
    expect(await screen.findByText("2 of 15 suppliers")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Kavya Apparels Tiruppur" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Threadline Embroidery Tiruppur" })).toBeInTheDocument();
  });
});

describe("ListScreen back / error / empty edges (E30.6)", () => {
  const empty = <p>Nothing yet.</p>;

  it("AC1 error wins over empty: total 0 with empty set still shows the error", () => {
    render(<ListScreen {...base} rows={[]} total={0} empty={empty} error="Could not load." onRetry={vi.fn()} />);
    expect(screen.getByText("Could not load.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing yet.")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("AC1 error wins over loading: no busy table while the error shows", () => {
    render(<ListScreen {...base} rows={rows} total={2} loading error="Could not load." />);
    expect(screen.getByText("Could not load.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("AC1 error without onRetry renders the message and no retry button", () => {
    render(<ListScreen {...base} rows={rows} total={2} error="Could not load." />);
    expect(screen.getByText("Could not load.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("AC1 error='' is falsy: the table renders as before (pinned)", () => {
    render(<ListScreen {...base} rows={rows} total={2} error="" />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(caption()).toBe("2 of 2 things");
  });

  it("AC1 retry button calls onRetry once per click", () => {
    const retry = vi.fn();
    render(<ListScreen {...base} rows={[]} total={0} error="Could not load." onRetry={retry} />);
    fireEvent.click(screen.getByRole("button"));
    fireEvent.click(screen.getByRole("button"));
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it("AC1 empty is not shown while loading: the busy table shows instead", () => {
    render(<ListScreen {...base} rows={[]} total={0} empty={empty} loading />);
    expect(screen.queryByText("Nothing yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
  });

  it("AC1 empty is not shown when total is 1 even with no rows (filtered to nothing)", () => {
    render(<ListScreen {...base} rows={[]} total={1} empty={empty} />);
    expect(screen.queryByText("Nothing yet.")).not.toBeInTheDocument();
    expect(caption()).toBe("0 of 1 things");
  });

  it("AC1 empty with total 0 wins even when rows are present (keyed on total, pinned)", () => {
    render(<ListScreen {...base} rows={rows} total={0} empty={empty} />);
    expect(screen.getByText("Nothing yet.")).toBeInTheDocument();
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("AC1 empty with total 0 keeps the header and filter row", () => {
    render(<ListScreen {...base} rows={[]} total={0} empty={empty} filters={<span>Filter chip</span>} />);
    expect(screen.getByRole("heading", { level: 1, name: "T" })).toBeInTheDocument();
    expect(screen.getByText("Filter chip")).toBeInTheDocument();
    expect(screen.getByText("Nothing yet.")).toBeInTheDocument();
  });

  it("AC1 no empty prop: total 0 renders the table with emptyText as before", () => {
    render(<ListScreen {...base} rows={[]} total={0} emptyText="Nothing matches." />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Nothing matches.")).toBeInTheDocument();
  });

  it("AC1 back absent: header has no link; back present: link with href", () => {
    const { rerender } = render(<ListScreen {...base} rows={rows} total={2} />);
    expect(within(screen.getByRole("banner")).queryByRole("link")).not.toBeInTheDocument();
    rerender(<ListScreen {...base} rows={rows} total={2} back={{ label: "Back to money", href: "/money" }} />);
    expect(screen.getByRole("link", { name: /Back to money/ })).toHaveAttribute("href", "/money");
  });
});
