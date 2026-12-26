// E38.3 edges: cells and rows are not rebuilt (docs/bmad/epics/e38-leftovers.md, E38.3 AC 1-4 and the row id rule).
import type { ColumnDef } from "@tanstack/react-table";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Component, memo, useState } from "react";

import { DataTable } from "./data-table";

type Row = { id?: unknown; name: string };

/** A box with its own state, like an open editor in a cell. */
function Box({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button aria-label={`Box ${name}`} aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen(true))}>
      {open ? "open" : "shut"}
    </button>
  );
}

const box = (name: string) => screen.getByRole("button", { name: `Box ${name}` });
const bodyRows = () => screen.getAllByRole("row").slice(1);
const names = () => bodyRows().map((r) => r.querySelector("[data-name]")!.textContent);
const openBoxes = () => screen.queryAllByRole("button", { expanded: true }).map((b) => b.getAttribute("aria-label"));
const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent);

/** Columns made new on every call, as an inline `columns={[…]}` does. */
const inline = (): ColumnDef<Row>[] => [
  { accessorKey: "name", header: "Name", cell: ({ row }) => <span data-name>{row.original.name}</span> },
  { id: "box", header: "Box", enableSorting: false, cell: ({ row }) => <Box name={row.original.name} /> },
];
const table = (data: Row[], over: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) => <DataTable data={data} columns={inline()} caption="c" {...over} />;
const recs = (...ids: string[]): Row[] => ids.map((id) => ({ id, name: id }));

let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  // No key warning (or any other React complaint) in any case below.
  const calls = [...error.mock.calls];
  error.mockRestore();
  expect(calls).toEqual([]);
});

describe("cells with inline columns (AC 1-3)", () => {
  it("a counter button keeps its node and focus, never uses an old count, and follows a disabled flag", () => {
    function Counter() {
      const [n, setN] = useState(0);
      return (
        <DataTable
          data={recs("a")}
          columns={[{ id: "act", header: "Act", cell: () => <button disabled={n >= 3} onClick={() => setN(n + 1)}>{`Add ${n}`}</button> }]}
          caption="c"
        />
      );
    }
    render(<Counter />);
    const button = screen.getByRole("button", { name: "Add 0" });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Add 2" })).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(button).toHaveTextContent("Add 3");
    expect(button).toBeDisabled();
  });

  it("columns added, reordered and removed: an input keeps its node and text, and the headers follow", () => {
    const note: ColumnDef<Row> = { id: "note", header: "Note", cell: () => <input aria-label="Note" /> };
    const text = (id: string): ColumnDef<Row> => ({ id, header: id, cell: () => `${id} cell` });
    const view = (columns: ColumnDef<Row>[]) => <DataTable data={recs("a")} columns={columns.map((c) => ({ ...c }))} caption="c" />;
    const { rerender } = render(view([text("X"), note]));
    const input = screen.getByRole("textbox", { name: "Note" });
    input.focus();
    fireEvent.change(input, { target: { value: "typed" } });

    rerender(view([text("New"), text("X"), note]));
    expect(headers()).toEqual(["New", "X", "Note"]);
    expect(input).toHaveFocus();
    rerender(view([note, text("X"), text("New")]));
    expect(headers()).toEqual(["Note", "X", "New"]);
    rerender(view([note]));
    expect(headers()).toEqual(["Note"]);
    expect(screen.queryByText("X cell")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Note" })).toBe(input);
    expect(input).toHaveValue("typed");
  });

  it("an input in a header keeps focus and text while its label changes", () => {
    const view = (label: string) => (
      <DataTable
        data={recs("a")}
        columns={[{ id: "h", enableSorting: false, header: () => <label>{label}<input /></label>, cell: () => "x" }]}
        caption="c"
      />
    );
    const { rerender } = render(view("Old"));
    const input = screen.getByRole("textbox", { name: "Old" });
    input.focus();
    fireEvent.change(input, { target: { value: "typed" } });
    rerender(view("New"));
    expect(screen.getByRole("textbox", { name: "New" })).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("typed");
  });

  it("a class or memo component given as the cell still works and shows new values", () => {
    class Klass extends Component<{ row: { original: Row } }> {
      override render() {
        return <i>class {this.props.row.original.name}</i>;
      }
    }
    const Memo = memo(({ row }: { row: { original: Row } }) => <b>memo {row.original.name}</b>);
    Memo.displayName = "Memo";
    const view = (name: string) => (
      <DataTable
        data={[{ id: "a", name }]}
        columns={[
          { id: "k", header: "K", cell: Klass as never },
          { id: "m", header: "M", cell: Memo as never },
        ]}
        caption="c"
      />
    );
    const { rerender } = render(view("one"));
    rerender(view("two"));
    expect(screen.getByText("class two")).toBeInTheDocument();
    expect(screen.getByText("memo two")).toBeInTheDocument();
  });
});

describe("a row is known by its record", () => {
  it.each<[string, unknown[]]>([
    ["unique", ["a", "b", "c"]],
    ["repeated", ["a", "b", "a"]],
    ["missing", [undefined, undefined, undefined]],
    ["missing on one row", ["a", undefined, "c"]],
    ["one empty string", ["", "b", "c"]],
    ["all empty strings", ["", "", ""]],
    ["number", [3, 1, 2]],
    ["the number 1 and the string 1", [1, "1", "2"]],
  ])("%s ids: every row shows its own record, also after a removal, and a click gives that record", (_, ids) => {
    const data = ids.map((id, i) => ({ ...(id === undefined ? {} : { id }), name: `n${i}` }));
    const onRowClick = vi.fn();
    const { rerender } = render(table(data, { onRowClick }));
    expect(names()).toEqual(["n0", "n1", "n2"]);
    rerender(table(data.slice(1), { onRowClick }));
    expect(names()).toEqual(["n1", "n2"]);
    fireEvent.click(bodyRows()[0]!);
    expect(onRowClick.mock.calls).toEqual([[data[1]]]);
  });

  it("a removed row takes its open box and its focus with it; nothing passes to the next row", () => {
    const { rerender } = render(table(recs("a", "b", "c")));
    fireEvent.click(box("b"));
    box("b").focus();
    const c = box("c");
    rerender(table(recs("a", "c")));
    expect(openBoxes()).toEqual([]);
    expect(box("c")).toBe(c);
    expect(document.body).toHaveFocus();
    rerender(table(recs("a", "b", "c")));
    expect(openBoxes()).toEqual([]); // b came back as a new row
  });

  it("two rows swap places: each keeps its own box", () => {
    const { rerender } = render(table(recs("a", "b", "c")));
    const [a, c] = [box("a"), box("c")];
    fireEvent.click(a);
    rerender(table(recs("c", "b", "a")));
    expect(names()).toEqual(["c", "b", "a"]);
    expect(openBoxes()).toEqual(["Box a"]);
    expect([box("a"), box("c")]).toEqual([a, c]);
    expect(within(bodyRows()[2]!).getByRole("button")).toBe(a);
  });

  it("an id that starts to repeat, then is unique again: all rows show and no other record gets the open box", () => {
    const { rerender } = render(table(recs("a", "b", "c")));
    fireEvent.click(box("b"));
    rerender(table([{ id: "c", name: "c" }, { id: "a", name: "a" }, { id: "b", name: "b" }, { id: "a", name: "a2" }]));
    expect(names()).toEqual(["c", "a", "b", "a2"]);
    expect(openBoxes().filter((n) => n !== "Box b")).toEqual([]);
    rerender(table(recs("a", "b")));
    expect(names()).toEqual(["a", "b"]);
    expect(openBoxes().filter((n) => n !== "Box b")).toEqual([]);
  });

  it("rows to none and back: the empty text shows and goes, and no box is left open", () => {
    const { rerender } = render(table(recs("a")));
    fireEvent.click(box("a"));
    rerender(table([]));
    expect(bodyRows()).toHaveLength(0);
    expect(screen.getByText("Nothing to show here.")).toBeInTheDocument();
    rerender(table(recs("b")));
    expect(screen.queryByText("Nothing to show here.")).toBeNull();
    expect(names()).toEqual(["b"]);
    expect(openBoxes()).toEqual([]);
  });
});

describe("sort, pages, search and selection with new data (AC 4)", () => {
  const many = (n: number) => recs(...Array.from({ length: n }, (_, i) => `r${String(i).padStart(2, "0")}`));

  /** The table library may reset the page just after a render. */
  const settle = () => act(async () => {});

  it("a parent render keeps the page; sort and search hold for a changed data array", async () => {
    const data = many(30);
    const { rerender } = render(table(data, { searchable: true }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(box("r26"));
    rerender(table(data, { searchable: true }));
    await settle();
    expect(names()).toEqual(["r25", "r26", "r27", "r28", "r29"]);
    expect(openBoxes()).toEqual(["Box r26"]);

    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    rerender(table([...data.slice(0, 29), { id: "r99", name: "r99" }], { searchable: true }));
    await settle();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "r" } }); // every row, from page 1
    expect(names().slice(0, 3)).toEqual(["r99", "r28", "r27"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "r2" } });
    expect(names()).toEqual(["r28", "r27", "r26", "r25", "r24", "r23", "r22", "r21", "r20"]);
    rerender(table(data.slice(0, 22), { searchable: true }));
    await settle();
    expect(names()).toEqual(["r21", "r20"]);
  });

  it("ticks stay with their record when rows go or move, the next tick adds to the newest list, and a box keeps focus", () => {
    const seen = vi.fn();
    const rowClick = vi.fn();
    function Picker({ data }: { data: Row[] }) {
      const [selected, setSelected] = useState<string[]>([]);
      return table(data, {
        onRowClick: rowClick,
        selection: { selected, onChange: (ids) => (seen(ids), setSelected(ids)), rowId: (r) => r.name, label: (r) => `Pick ${r.name}` },
      });
    }
    const pick = (name: string) => screen.getByRole("checkbox", { name: `Pick ${name}` });
    const { rerender } = render(<Picker data={recs("a", "b", "c")} />);
    const b = pick("b");
    b.focus();
    fireEvent.click(b);
    expect(pick("b")).toBe(b);
    expect(b).toHaveFocus();
    rerender(<Picker data={recs("c", "b")} />);
    expect(pick("b")).toBeChecked();
    expect(pick("c")).not.toBeChecked();
    fireEvent.click(pick("c"));
    expect(seen).toHaveBeenLastCalledWith(["b", "c"]);
    expect(rowClick).not.toHaveBeenCalled();
  });
});
