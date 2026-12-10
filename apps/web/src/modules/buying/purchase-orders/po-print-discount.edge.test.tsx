// SB2.3 edges on the printed PO: the Discount column (only when a line is discounted) and net amounts before tax.
import { configure, screen, within } from "@testing-library/react";
import type { PoLine, PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { poRepo } from "./data";
import { PurchaseOrderPrint } from "./po-print";
import { PO_212, renderAs } from "./test-utils";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => localStorage.clear());

const NO_CHARGES = { freight: 0, insurance: 0, duty: 0, other: 0 };
const BASE = ["#", "Material", "Quantity", "Rate", "Amount", "Tax"];
const WITH_DISCOUNT = ["#", "Material", "Quantity", "Rate", "Discount", "Amount", "Tax"];

const line = (i: number, patch: Partial<PoLine> = {}): PoLine => ({
  id: `l-${i}`,
  materialId: "mat-jer-ember",
  qty: 10,
  uom: "m",
  rate: 100,
  taxPct: 5,
  tolerancePct: 5,
  dueDate: "2026-12-20",
  receivedQty: 0,
  invoicedQty: 0,
  ...patch,
});

const show = async (id: string, patch: Partial<PurchaseOrder>) => {
  await poRepo.update(id, patch);
  renderAs(<PurchaseOrderPrint id={id} />);
  await screen.findByRole("heading", { level: 1, name: "Purchase order" });
};
const headers = () => within(screen.getByRole("table")).getAllByRole("columnheader").map((h) => h.textContent);
const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const cells = (r: HTMLElement) => within(r).getAllByRole("cell").map((c) => c.textContent);
/** Discount and Amount cells of each row, when the Discount column is present. */
const discAmount = () => rows().map((r) => cells(r).slice(4, 6));
const totalRow = (label: string) =>
  within(screen.getByText("Subtotal").closest("dl")!).getByText(label, { selector: "dt" }).nextElementSibling!.textContent;
const paise = (s: string | null) => Math.round(Number(s!.replace(/[^\d.]/g, "")) * 100);

describe("Discount column on the printed PO", () => {
  it("mixed lines: 10% shows 10%, an undiscounted line shows —, amounts are net, tax is on the net", async () => {
    await show(PO_212, { lines: [line(1, { discountPct: 10 }), line(2)], charges: NO_CHARGES });
    expect(headers()).toEqual(WITH_DISCOUNT);
    expect(discAmount()).toEqual([
      ["10%", "₹900.00"],
      ["—", "₹1,000.00"],
    ]);
    expect(cells(rows()[0])[3]).toBe("₹100"); // the rate stays the list rate
    expect(totalRow("Subtotal")).toBe("₹1,900.00");
    expect(totalRow("Tax")).toBe("₹95.00"); // 5% of 900 + 5% of 1,000
    expect(totalRow("Total")).toBe("₹1,995.00");
  });

  it("an explicit 0% next to a discounted line also prints —", async () => {
    await show(PO_212, { lines: [line(1, { discountPct: 0 }), line(2, { discountPct: 5 })], charges: NO_CHARGES });
    expect(discAmount().map(([d]) => d)).toEqual(["—", "5%"]);
  });

  it("100%: column reads 100%, amount ₹0.00, and the line adds no tax", async () => {
    await show(PO_212, { lines: [line(1, { discountPct: 100, taxPct: 18 }), line(2)], charges: NO_CHARGES });
    expect(discAmount()).toEqual([
      ["100%", "₹0.00"],
      ["—", "₹1,000.00"],
    ]);
    expect(totalRow("Subtotal")).toBe("₹1,000.00");
    expect(totalRow("Tax")).toBe("₹50.00");
    expect(totalRow("Total")).toBe("₹1,050.00");
  });

  it("every line 100% off: all amounts and totals are ₹0.00", async () => {
    await show(PO_212, { lines: [line(1, { discountPct: 100 }), line(2, { discountPct: 100 })], charges: NO_CHARGES });
    expect(discAmount()).toEqual([
      ["100%", "₹0.00"],
      ["100%", "₹0.00"],
    ]);
    expect(totalRow("Total")).toBe("₹0.00");
  });

  it("33.33%: each net amount is rounded to the paisa and the printed lines add up exactly to the printed subtotal", async () => {
    await show(PO_212, {
      lines: [
        line(1, { qty: 7, rate: 13.13, discountPct: 33.33 }), // 91.91 × 0.6667 = 61.2764 → 61.28
        line(2, { qty: 3, rate: 0.99, discountPct: 33.33, taxPct: 0 }), // 2.97 × 0.6667 = 1.9801 → 1.98
        line(3, { qty: 1, rate: 100, discountPct: 33.33, taxPct: 0 }), // 66.67
      ],
      charges: NO_CHARGES,
    });
    expect(discAmount()).toEqual([
      ["33.33%", "₹61.28"],
      ["33.33%", "₹1.98"],
      ["33.33%", "₹66.67"],
    ]);
    expect(totalRow("Subtotal")).toBe("₹129.93");
    const sum = discAmount().reduce((s, [, a]) => s + paise(a), 0);
    expect(sum).toBe(paise(totalRow("Subtotal")));
    expect(totalRow("Tax")).toBe("₹3.06"); // 5% of 61.28
  });

  it.each([
    [0.01, "0.01%", "₹999.90"],
    [99.99, "99.99%", "₹0.10"],
  ])("boundary %s%% shows the column and prints %s, %s", async (pct, shown, amount) => {
    await show(PO_212, { lines: [line(1, { discountPct: pct })], charges: NO_CHARGES });
    expect(headers()).toEqual(WITH_DISCOUNT);
    expect(discAmount()).toEqual([[shown, amount]]);
  });

  it("0% on every line: no Discount column, six columns, amounts gross", async () => {
    await show(PO_212, { lines: [line(1, { discountPct: 0 }), line(2, { discountPct: 0 })], charges: NO_CHARGES });
    expect(headers()).toEqual(BASE);
    expect(screen.queryByText("Discount")).not.toBeInTheDocument();
    for (const r of rows()) {
      expect(cells(r)).toHaveLength(6);
      expect(cells(r)[4]).toBe("₹1,000.00");
    }
  });

  it("no discountPct at all (older orders): no Discount column", async () => {
    await show(PO_212, { lines: [line(1)], charges: NO_CHARGES });
    expect(headers()).toEqual(BASE);
    expect(cells(rows()[0])).toHaveLength(6);
  });

  it("with the column, every body row has seven cells, matching the seven headers", async () => {
    await show(PO_212, { lines: [line(1, { discountPct: 10 }), line(2), line(3, { discountPct: 0 })], charges: NO_CHARGES });
    expect(headers()).toHaveLength(7);
    for (const r of rows()) expect(cells(r)).toHaveLength(7);
    expect(cells(rows()[0])[6]).toBe("5%"); // Tax stays the last column
  });

  it("foreign currency: net amount in USD, totals in USD, rupee total from the discounted total", async () => {
    // 600 m × USD 4.40 = 2,640 − 12.5% = 2,310; tax 5% = 115.50; charges 540; total 2,965.50; × 83.6 = 2,47,915.8 → ₹2,47,916
    await show("po-sg-000009", { lines: [line(1, { qty: 600, rate: 4.4, discountPct: 12.5 })] });
    expect(headers()).toEqual(WITH_DISCOUNT);
    expect(cells(rows()[0]).slice(3, 6)).toEqual(["USD 4.40", "12.5%", "USD 2,310.00"]);
    expect(totalRow("Subtotal")).toBe("USD 2,310.00");
    expect(totalRow("Tax")).toBe("USD 115.50");
    expect(totalRow("Total")).toBe("USD 2,965.50");
    expect(totalRow("Total in rupees")).toBe("₹2,47,916.00");
    expect(totalRow("Exchange rate")).toBe("1 USD = ₹83.6");
  });
});
