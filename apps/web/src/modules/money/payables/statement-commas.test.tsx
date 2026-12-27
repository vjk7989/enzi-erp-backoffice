import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StatementTables } from "./statement";

const usd = { currency: "USD", opening: 10_000_000, rows: [], closing: 10_000_000 };
const inr = { currency: "INR", opening: 0, rows: [{ date: "2026-12-19", document: "Tax invoice", reference: "T-1", debit: 10_000_000, credit: 0, balance: -840_000 }], closing: -840_000 };

describe("statement amounts", () => {
  it("are grouped by currency, Indian for rupees", () => {
    render(<StatementTables partyId="p" from="2026-12-01" to="2026-12-31" statements={[inr, usd]} />);
    const table = (name: string) => within(screen.getByRole("table", { name }));
    expect(table("Statement in INR").getByText("1,00,000.00")).toBeInTheDocument();
    expect(table("Statement in INR").getAllByText("-8,400.00")).toHaveLength(2);
    expect(table("Statement in USD").getAllByText("100,000.00")).toHaveLength(2);
  });
});
