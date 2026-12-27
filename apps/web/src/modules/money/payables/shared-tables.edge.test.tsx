// E25.2 edges: the shared ageing and statement tables. The supplier wording is unchanged; the customer side passes its own.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ageingOf } from "@enzi/domain/finance/payables";

import { Ageing, AgeingTables } from "./ageing";
import { StatementTables } from "./statement";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../buying/reports/csv")>()),
  downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }),
}));

const cells = (r: HTMLElement) => [...r.children].map((c) => c.textContent);

it("the supplier ageing keeps its heading, table name, supplier names and empty text", () => {
  const amounts = { notDue: -8000, d1to30: 0, d31to60: 0, d61to90: 0, d90plus: 5000, total: -3000 };
  const { rerender } = render(<Ageing ageing={[{ currency: "INR", suppliers: [{ supplierId: "s1", ...amounts }], totals: amounts }]} supplierName={(id) => `Name of ${id}`} />);
  const rows = within(screen.getByRole("table", { name: "AP ageing in INR" })).getAllByRole("row");
  expect(cells(rows[0]!)[0]).toBe("Supplier");
  expect(cells(rows[1]!)).toEqual(["Name of s1", "-80.00", "0.00", "0.00", "0.00", "50.00", "-30.00"]);
  rerender(<Ageing ageing={[]} supplierName={String} />);
  expect(screen.getByText("Nothing is owed")).toBeInTheDocument();
  expect(screen.getByText("No approved or held invoices and no open credits.")).toBeInTheDocument();
});

it("the customer ageing shows its own wording and an advance as a negative under Not due", () => {
  const wording = { partyName: () => "Kala Stores", heading: "Customer", caption: "AR ageing", empty: { title: "Nobody owes us", description: "No open invoices." } };
  const { rerender } = render(<AgeingTables {...wording} ageing={ageingOf([{ partyId: "c1", currency: "INR", due: "2026-12-27", minor: -500000 }], "2026-12-27")} />);
  const rows = within(screen.getByRole("table", { name: "AR ageing in INR" })).getAllByRole("row");
  expect(cells(rows[0]!).slice(0, 2)).toEqual(["Customer", "Not due"]);
  expect(cells(rows[1]!)).toEqual(["Kala Stores", "-5000.00", "0.00", "0.00", "0.00", "0.00", "-5000.00"]);
  rerender(<AgeingTables {...wording} ageing={[]} />);
  expect(screen.getByText("Nobody owes us")).toBeInTheDocument();
  expect(screen.queryByText("Nothing is owed")).not.toBeInTheDocument();
});

it("each currency's statement downloads its own rows, and the export has the screen's amounts without commas", () => {
  render(
    <StatementTables
      partyId="c1"
      from="2026-12-01"
      to="2026-12-31"
      statements={[
        { currency: "INR", opening: -50000, rows: [{ date: "2026-12-19", document: "Tax invoice", reference: "T-1", debit: 8400000, credit: 0, balance: 8350000 }], closing: 8350000 },
        { currency: "USD", opening: 1250, rows: [], closing: 1250 },
      ]}
    />,
  );
  const inr = within(screen.getByRole("table", { name: "Statement in INR" })).getAllByRole("row");
  expect(inr.slice(1).map((r) => cells(r).slice(1))).toEqual([
    ["Opening balance", "", "", "", "-500.00"],
    ["Tax invoice", "T-1", "84,000.00", "", "83,500.00"],
    ["Closing balance", "", "", "", "83,500.00"],
  ]);
  for (const ccy of ["USD", "INR"]) fireEvent.click(within(screen.getByRole("region", { name: `Statement in ${ccy}` })).getByRole("button", { name: "Download CSV" }));
  const head = "Date,Document,Reference,Debit,Credit,Balance";
  expect(csv.downloads).toEqual([
    { name: "statement-c1-USD-2026-12-01-2026-12-31.csv", text: [head, "2026-12-01,Opening balance,,,,12.5", "2026-12-31,Closing balance,,,,12.5"].join("\r\n") },
    { name: "statement-c1-INR-2026-12-01-2026-12-31.csv", text: [head, "2026-12-01,Opening balance,,,,-500", "2026-12-19,Tax invoice,T-1,84000,,83500", "2026-12-31,Closing balance,,,,83500"].join("\r\n") },
  ]);
});

it("dollar statements group the western way, with a balance below zero and at zero, and the export stays plain", () => {
  csv.downloads.length = 0;
  const rows = [
    { date: "2026-12-10", document: "Invoice", reference: "A", debit: 123456789, credit: 0, balance: 0 },
    { date: "2026-12-11", document: "Payment", reference: "B", debit: 0, credit: 100000, balance: -100000 },
  ];
  const statement = { opening: -123456789, rows, closing: -100000 };
  render(<StatementTables partyId="s1" from="2026-12-01" to="2026-12-31" statements={["SGD", "USD"].map((currency) => ({ ...statement, currency }))} />);
  for (const ccy of ["SGD", "USD"]) {
    const shown = within(screen.getByRole("table", { name: `Statement in ${ccy}` })).getAllByRole("row").slice(1).map((r) => cells(r).slice(3));
    expect(shown).toEqual([
      ["", "", "-1,234,567.89"],
      ["1,234,567.89", "", "0.00"],
      ["", "1,000.00", "-1,000.00"],
      ["", "", "-1,000.00"],
    ]);
    fireEvent.click(within(screen.getByRole("region", { name: `Statement in ${ccy}` })).getByRole("button", { name: "Download CSV" }));
  }
  for (const { text } of csv.downloads) {
    expect(text.split("\r\n").slice(1).map((l) => l.split(",").slice(3))).toEqual([["", "", "-1234567.89"], ["1234567.89", "", "0"], ["", "1000", "-1000"], ["", "", "-1000"]]);
  }
  expect(csv.downloads).toHaveLength(2);
});
