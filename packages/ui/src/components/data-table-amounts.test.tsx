import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { formatINR, formatMoney, formatQty } from "../lib/format";
import { DataTable } from "./data-table";

/** The column after one click (ascending for text) on its header. */
function sorted(values: (string | number)[]) {
  const { unmount } = render(<DataTable data={values.map((v) => ({ v }))} columns={[{ id: "v", header: "V", accessorFn: (r) => r.v }]} caption="Values" />);
  fireEvent.click(screen.getByRole("button", { name: "V" }));
  const out = screen.getAllByRole("cell").map((c) => c.textContent);
  unmount();
  return out;
}

describe("DataTable sorting of formatted amounts", () => {
  it.each([
    ["rupees", [formatINR(100000), formatINR(5000), formatINR(84000), formatINR(0), formatINR(-700)], [formatINR(-700), formatINR(0), formatINR(5000), formatINR(84000), formatINR(100000)]],
    ["rupees with paise and a minus after the sign", ["₹1,00,000.00", "₹0.00", "₹-5.50", "₹5,000.00"], ["₹-5.50", "₹0.00", "₹5,000.00", "₹1,00,000.00"]],
    ["other currencies", ["S$10,000.00", "S$9.50", "S$900.00"], ["S$9.50", "S$900.00", "S$10,000.00"]],
    ["a currency code before or after", [formatMoney(1200, "SGD"), formatMoney(90, "SGD")], [formatMoney(90, "SGD"), formatMoney(1200, "SGD")]],
    ["books figures", ["1000.00 INR", "-20.00 INR", "900.00 INR"], ["-20.00 INR", "900.00 INR", "1000.00 INR"]],
    ["brackets", ["5.00", "(7.00)", "-6.00"], ["(7.00)", "-6.00", "5.00"]],
    ["quantities and percentages", [formatQty(1080, "m"), formatQty(9, "m"), formatQty(200, "m")], ["9 m", "200 m", "1,080 m"]],
  ])("sorts %s by the number", (_name, values, expected) => {
    expect(sorted(values)).toEqual(expected);
  });

  it("keeps empty cells and dashes before the amounts, as before", () => {
    expect(sorted(["₹1,00,000", "—", "₹5,000", ""])).toEqual(["", "—", "₹5,000", "₹1,00,000"]);
  });

  // Ten rows or fewer are compared character by character, more than ten by their number groups: both as before.
  it("leaves codes, plain whole numbers and numbers as they were", () => {
    expect(sorted(["ENZ-1002", "ENZ-999", "PO-IN-000213"])).toEqual(["ENZ-1002", "ENZ-999", "PO-IN-000213"]);
    expect(sorted(["9", "10", "100"])).toEqual(["10", "100", "9"]);
    expect(sorted([9, 100, 10])).toEqual(["100", "10", "9"]);
    const many = Array.from({ length: 12 }, (_, i) => `ENZ-${12 - i}`);
    expect(sorted(many)).toEqual([...many].reverse());
  });
});
