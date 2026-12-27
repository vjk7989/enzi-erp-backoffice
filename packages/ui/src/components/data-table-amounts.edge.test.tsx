import type { ColumnDef } from "@tanstack/react-table";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { formatDate, formatINR, formatMoney, formatQty } from "../lib/format";
import { DataTable } from "./data-table";

type Value = string | number | null | undefined;
type Row = { v: Value };

const header = () => screen.getByRole("columnheader", { name: "V" });
const cells = () => screen.getAllByRole("cell").map((c) => c.textContent);

function show(values: Value[], extra: Partial<ColumnDef<Row>> = {}, searchable = false) {
  const columns = [{ id: "v", header: "V", accessorFn: (r: Row) => r.v, ...extra }] as ColumnDef<Row>[];
  render(<DataTable data={values.map((v) => ({ v }))} columns={columns} caption="Values" searchable={searchable} />);
}

/** Clicks the header until it is sorted that way (numbers start descending, text ascending). */
function sortTo(direction: "ascending" | "descending") {
  for (let i = 0; i < 3 && header().getAttribute("aria-sort") !== direction; i++) fireEvent.click(screen.getByRole("button", { name: "V" }));
  expect(header()).toHaveAttribute("aria-sort", direction);
}

function sorted(values: Value[], direction: "ascending" | "descending" = "ascending", extra?: Partial<ColumnDef<Row>>) {
  show(values, extra);
  sortTo(direction);
  const out = cells();
  cleanup();
  return out;
}

/** Ten starting orders of five values: each value first once, forwards and backwards. */
const orders = <T,>(values: T[]) =>
  [values, [...values].reverse()].flatMap((list) => list.map((_, i) => [...list.slice(i), ...list.slice(0, i)]));

/** The different results the starting orders give: one when the sorting is sound. */
const results = (values: string[], direction: "ascending" | "descending") => [...new Set(orders(values).map((o) => sorted(o, direction).join(" | ")))];

describe("amounts sort by their number", () => {
  // Each list is in ascending order.
  it.each<[string, string[][]]>([
    ["rupees with lakh and crore commas", [["₹0", "₹999", "₹5,000", "₹84,000", "₹1,00,000", "₹1,00,00,000"]]],
    ["either minus, before or after the sign, and brackets", [["(₹1,00,000)", "−₹84,000", "-₹5,000", "₹-700", "₹−20", "₹0", "₹3"]]],
    [
      "other currency signs, with cents",
      [
        ["$9.50", "$10.05", "$10.50", "$1,000.00"],
        ["-S$1,200.00", "S$9.99", "S$10.00", "S$1,000,000.00"],
        ["€80", "€900", "€1,000"],
        ["£80", "£900", "£1,000"],
      ],
    ],
    [
      "a currency code before or after",
      [
        ["−SGD 1,200", "SGD 90", "SGD 1,200", "SGD 186,400"],
        ["(1,200.00 USD)", "-20.00 USD", "90.00 USD", "1,200.00 USD"],
      ],
    ],
    [
      "units and percentages",
      [
        ["−12 pcs", "0.5 pcs", "9 pcs", "1,080 pcs"],
        ["-10%", "2.5%", "9%", "18%", "100%"],
      ],
    ],
  ])("%s, both directions", (_name, lists) => {
    for (const ascending of lists) {
      const mixed = [...ascending.slice(2), ...ascending.slice(0, 2)].reverse();
      expect(sorted(mixed)).toEqual(ascending);
      expect(sorted(mixed, "descending")).toEqual([...ascending].reverse());
    }
  });

  it("does so past ten rows, where the table's own sorting compares number groups", () => {
    const amounts = [-250000, -90, 0, 7, 80, 900, 5000, 60000, 84000, 100000, 1112460, 2000000, 10000000];
    const mixed = amounts.map((_, i) => formatINR(amounts[(i * 5) % amounts.length]));
    expect(sorted(mixed)).toEqual(amounts.map(formatINR));
    expect(sorted(mixed, "descending")).toEqual(amounts.map(formatINR).reverse());
  });
});

describe("everything else sorts as before", () => {
  it("numbers, dates, document numbers, codes, names, GSTINs, phone numbers and plain digits", () => {
    const kinds: [string, Value[], string[]][] = [
      ["numbers", [100, 9, -5, 10.5], ["-5", "9", "10.5", "100"]],
      ["ISO dates", ["2026-12-09", "2025-12-31", "2026-02-10"], ["2025-12-31", "2026-02-10", "2026-12-09"]],
      ["document numbers", ["PO-IN-000213", "PO-IN-000022", "GRN-SG-000300"], ["GRN-SG-000300", "PO-IN-000022", "PO-IN-000213"]],
      ["codes", ["ENZ-999", "ENZ-1002", "ENZ-0100"], ["ENZ-0100", "ENZ-1002", "ENZ-999"]],
      ["names", ["Meera", "Aditi", "Zara 10", "Ravi & Co"], ["Aditi", "Meera", "Ravi & Co", "Zara 10"]],
      ["GSTINs", ["33AAACE1234F1Z5", "29AAACE1234F1Z5", "07AAACE1234F1Z5"], ["07AAACE1234F1Z5", "29AAACE1234F1Z5", "33AAACE1234F1Z5"]],
      ["phone numbers", ["+91 98400 12345", "9840012345", "044 2345 6789"], ["+91 98400 12345", "044 2345 6789", "9840012345"]],
      ["plain digits as text", ["9", "10", "6109", "100"], ["10", "100", "6109", "9"]],
    ];
    for (const [kind, values, ascending] of kinds) {
      expect(sorted(values), kind).toEqual(ascending);
      expect(sorted(values, "descending"), kind).toEqual([...ascending].reverse());
    }
  });

  // The revaluation page's "Rate date" gives the sorting this text. Before the fix: 13 Apr, 2 May.
  it("short dates: a day and a month are not a quantity with a unit", () => {
    expect(sorted([formatDate("2026-05-02"), formatDate("2026-04-13")])).toEqual(["13 Apr", "2 May"]);
  });

  it("a column with its own sorting keeps it, a function or a named one", () => {
    const byLength = vi.fn((a, b, id: string) => a.getValue(id).length - b.getValue(id).length);
    expect(sorted(["₹1,00,000", "₹9,00,00,000", "₹84,000"], "ascending", { sortingFn: byLength })).toEqual(["₹84,000", "₹1,00,000", "₹9,00,00,000"]);
    expect(byLength).toHaveBeenCalled();
    expect(sorted(["₹84,000", "₹5,000", "₹1,00,000"], "ascending", { sortingFn: "text" })).toEqual(["₹1,00,000", "₹5,000", "₹84,000"]);
  });
});

describe("empty and dash cells beside amounts", () => {
  it.each<[string, string[]]>([
    ["rupees", [formatINR(-700), "—", formatINR(5000), formatINR(100000), ""]],
    ["figures without a sign of currency", ["-20.00", "—", "900.00", "1,000.00", ""]],
    ["quantities with a minus", [formatQty(-5, "m"), "—", formatQty(9, "m"), formatQty(1080, "m"), ""]],
    ["a currency code with a minus", [formatMoney(-90, "SGD"), "—", formatMoney(900, "SGD"), formatMoney(1200, "SGD"), ""]],
  ])("%s: one result whatever the starting order, amounts in order", (_name, values) => {
    const amounts = values.filter((v) => v !== "" && v !== "—");
    const up = results(values, "ascending");
    expect(up).toHaveLength(1);
    expect(up[0].split(" | ").filter((v) => amounts.includes(v))).toEqual(amounts);
    const down = results(values, "descending");
    expect(down).toEqual([up[0].split(" | ").reverse().join(" | ")]);
  });

  it("null and undefined cells do not break it, and equal amounts keep the order given", () => {
    const out = sorted(["₹84,000", null, "₹5,000", undefined, "₹1,00,000"]);
    expect(out.filter(Boolean)).toEqual(["₹5,000", "₹84,000", "₹1,00,000"]);
    expect(out).toHaveLength(5);
    const twice = [{ id: "b", v: "₹500" }, { id: "a", v: "₹500" }, { id: "c", v: "₹90" }];
    render(<DataTable data={twice} columns={[{ accessorKey: "v", header: "V" }, { accessorKey: "id", header: "Id" }]} caption="Twice" />);
    sortTo("ascending");
    expect(cells()).toEqual(["₹90", "c", "₹500", "b", "₹500", "a"]);
  });
});

describe("a sorted table still searches, pages and prints", () => {
  // ₹60,000 down to ₹1,000, so the given order is the reverse of the sorted one.
  const values = Array.from({ length: 60 }, (_, i) => formatINR((60 - i) * 1000));
  const ascending = [...values].reverse();

  it("pages through, and prints every row in the sorted order, then goes back to the page", () => {
    show(values);
    sortTo("ascending");
    expect(cells()).toEqual(ascending.slice(0, 25));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(cells()).toEqual(ascending.slice(25, 50));
    act(() => void window.dispatchEvent(new Event("beforeprint")));
    expect(cells()).toEqual(ascending);
    act(() => void window.dispatchEvent(new Event("afterprint")));
    expect(cells()).toEqual(ascending.slice(25, 50));
  });

  it("searches while sorted, and keeps the order when the search is cleared", () => {
    show(values, {}, true);
    sortTo("ascending");
    const box = screen.getByRole("searchbox", { name: "Search the table" });
    fireEvent.change(box, { target: { value: "5,000" } });
    expect(cells()).toEqual(["₹5,000", "₹15,000", "₹25,000", "₹35,000", "₹45,000", "₹55,000"]);
    fireEvent.change(box, { target: { value: "none" } });
    expect(screen.queryAllByRole("cell")).toHaveLength(0);
    fireEvent.change(box, { target: { value: "" } });
    expect(cells()).toEqual(ascending.slice(0, 25));
  });
});
