// SB1.2 edges: the agreed rate in the PO form and "Start a PO from this template".
// Never overwrite a typed rate, tiers at the exact quantity, order-date boundaries, currency mismatches, 0 and decimal rates.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { priceListRepo } from "../price-lists/data";
import { templateRepo } from "../templates/data";
import { PurchaseOrderForm } from "./po-form";
import { prefillFromQuote, prefillFromTemplate } from "./prefill";
import { renderAs } from "./test-utils";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

beforeEach(() => {
  // A local-time instant, so the order date is 2026-12-10 whatever the machine's time zone.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 9, 0, 0) });
  localStorage.clear();
  search = "";
  push.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const rate1 = () => screen.getByLabelText("Rate, line 1");
const typeRate = (v: string) => fireEvent.change(rate1(), { target: { value: v } });
const setQty = (v: string) => fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: v } });
const setDate = (v: string) => fireEvent.change(screen.getByLabelText("Order date"), { target: { value: v } });
const fresh = async () => {
  renderAs(<PurchaseOrderForm />);
  await screen.findByLabelText("Rate, line 1");
};

describe("a typed rate is never overwritten", () => {
  it("typed before the material, then the supplier is picked", async () => {
    await fresh();
    typeRate("350");
    await pick("Material, line 1", /FAB-RIB-EMB/);
    await pick("Supplier", /Shree/);
    expect(rate1()).toHaveValue("350");
    expect(screen.getByText("Agreed rate ₹340")).toBeInTheDocument();
    expect(screen.getByText("₹10 above the agreed rate")).toBeInTheDocument();
  });

  it("a typed rate of 0 is kept (0 is not empty)", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    typeRate("0");
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(rate1()).toHaveValue("0");
    expect(screen.queryByText(/above the agreed rate/)).not.toBeInTheDocument();
  });

  it("a whitespace-only rate counts as empty and is filled", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    typeRate("   ");
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(rate1()).toHaveValue("340");
  });

  it("a rate filled for one supplier stays when the supplier changes", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(rate1()).toHaveValue("340");
    await pick("Supplier", /Metro/);
    expect(rate1()).toHaveValue("340");
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument(); // Metro has no rib rate
  });

  it("a typed rate survives changing the supplier twice", async () => {
    await fresh();
    await pick("Material, line 1", /FAB-JER-EMB/);
    typeRate("305.25");
    await pick("Supplier", /Shree/);
    await pick("Supplier", /Bursa/);
    await pick("Supplier", /Shree/);
    expect(rate1()).toHaveValue("305.25");
  });

  it("re-picking the material on a filled line keeps the rate", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(rate1()).toHaveValue("312");
    await pick("Material, line 1", /FAB-JER-BON/);
    expect(rate1()).toHaveValue("312");
  });

  it("changing the quantity into a tier moves the chip but not the rate", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(rate1()).toHaveValue("312");
    setQty("1000");
    await waitFor(() => expect(screen.getByText("Agreed rate ₹298")).toBeInTheDocument());
    expect(rate1()).toHaveValue("312");
    expect(screen.getByText("₹14 above the agreed rate")).toBeInTheDocument();
  });
});

describe("tiers at the exact quantity", () => {
  it("999 gets the base rate, 1000 the tier, 999.5 the base", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    setQty("999");
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(rate1()).toHaveValue("312");
    setQty("1000");
    expect(screen.getByText("Agreed rate ₹298")).toBeInTheDocument();
    setQty("999.5");
    expect(screen.getByText("Agreed rate ₹312")).toBeInTheDocument();
  });

  it("a quantity typed before the material picks the tier on fill", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    setQty("1000");
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(rate1()).toHaveValue("298");
  });

  it("a quantity of letters is treated as no quantity (base rate only)", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    setQty("lots");
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(rate1()).toHaveValue("312");
  });
});

describe("order date boundaries", () => {
  it("the chip follows the order date across the year end", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-JER-EMB/);
    setDate("2025-12-31");
    expect(screen.getByText("Agreed rate ₹295")).toBeInTheDocument();
    setDate("2026-01-01");
    expect(screen.getByText("Agreed rate ₹312")).toBeInTheDocument();
    setDate("2025-01-01");
    expect(screen.getByText("Agreed rate ₹295")).toBeInTheDocument();
    setDate("2024-12-31");
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument();
  });

  it("an order date before a rate starts gets no fill", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    setDate("2025-06-01");
    await pick("Material, line 1", /FAB-RIB-EMB/); // rib from 2026-01-01
    expect(rate1()).toHaveValue("");
  });

  it("the fill uses the order date, not today", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    setDate("2025-06-01");
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(rate1()).toHaveValue("295");
  });

  it("an empty order date shows no chip and does not crash", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-JER-EMB/);
    setDate("");
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument();
  });

  it("late on 31 Dec local time the default order date picks the old year's rate", async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 30, 0));
    await priceListRepo.update("pl-shree-rib-ember", { validTo: "2026-12-31" });
    await priceListRepo.create({ supplierId: "sup-shree", materialId: "mat-rib-ember", rate: 360, currency: "INR", validFrom: "2027-01-01" } as never);
    await fresh();
    expect(screen.getByLabelText("Order date")).toHaveValue("2026-12-31");
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(rate1()).toHaveValue("340");
  });

  it("just after midnight on 1 Jan local time the new year's rate applies", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 0, 30, 0));
    await priceListRepo.update("pl-shree-rib-ember", { validTo: "2026-12-31" });
    await priceListRepo.create({ supplierId: "sup-shree", materialId: "mat-rib-ember", rate: 360, currency: "INR", validFrom: "2027-01-01" } as never);
    await fresh();
    expect(screen.getByLabelText("Order date")).toHaveValue("2027-01-01");
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(rate1()).toHaveValue("360");
  });
});

describe("currency", () => {
  it("a foreign-currency agreed rate fills when the order is in that currency", async () => {
    await fresh();
    await pick("Supplier", /Bursa/); // USD supplier, twill at USD 4.90
    await pick("Material, line 1", /FAB-TWL-EMB/);
    expect(rate1()).toHaveValue("4.9");
    expect(screen.getByText("Agreed rate USD 4.90")).toBeInTheDocument();
  });

  it("switching the order currency hides the chip and the note", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    typeRate("400");
    expect(screen.getByText(/above the agreed rate/)).toBeInTheDocument();
    await pick("Currency", /USD/);
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument();
    expect(screen.queryByText(/above the agreed rate/)).not.toBeInTheDocument();
  });

  it("an agreed rate in another currency is not filled", async () => {
    await fresh();
    await pick("Supplier", /Shree/);
    await pick("Currency", /EUR/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(rate1()).toHaveValue("");
  });

  it("a price list entry in a currency other than the supplier's is ignored on supplier pick", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { currency: "USD" });
    await fresh();
    await pick("Material, line 1", /FAB-RIB-EMB/);
    await pick("Supplier", /Shree/);
    expect(rate1()).toHaveValue("");
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument();
  });
});

describe("decimal amounts above the agreed rate", () => {
  it("one paisa above shows the note; equal does not", async () => {
    await fresh();
    await pick("Supplier", /Metro/);
    await pick("Material, line 1", /LBL-WOV|woven/i); // 2.8
    expect(rate1()).toHaveValue("2.8");
    typeRate("2.81");
    expect(screen.getByText("₹0.01 above the agreed rate")).toBeInTheDocument();
    typeRate("2.80");
    expect(screen.queryByText(/above the agreed rate/)).not.toBeInTheDocument();
  });
});

describe("Start a PO from a template", () => {
  it("leaves every due date empty and fills payment terms from the supplier", async () => {
    search = "fromTemplate=tpl-jersey-shree";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Due date, line 1")).toHaveValue("");
    expect(screen.getByLabelText("Due date, line 2")).toHaveValue("");
    expect(screen.getByLabelText("Payment terms")).toHaveValue("Net 45 days");
    expect(screen.getByLabelText("Notes for the supplier")).toHaveValue("Rates come from the agreed price list.");
  });

  it("a template rate of 0 is kept, not replaced by the agreed rate", async () => {
    const t = (await templateRepo.get("tpl-pace-trims"))!;
    await templateRepo.update(t.id, { lines: t.lines.map((l, i) => (i === 0 ? { ...l, rate: 0 } : l)) });
    search = "fromTemplate=tpl-pace-trims";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("0");
  });

  it("a template in EUR fills the EUR agreed rate", async () => {
    await templateRepo.update("tpl-linen-draft", { status: "approved" });
    search = "fromTemplate=tpl-linen-draft";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("7.8");
    expect(screen.getByRole("combobox", { name: "Currency" })).toHaveTextContent("EUR");
  });

  it("a template whose currency differs from the agreed rate's leaves the rate empty", async () => {
    await templateRepo.update("tpl-linen-draft", { status: "approved", currency: "INR" });
    search = "fromTemplate=tpl-linen-draft";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("");
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument();
  });

  it("a template with no supplier fills no rates until a supplier is picked", async () => {
    await templateRepo.update("tpl-jersey-shree", { supplierId: undefined });
    search = "fromTemplate=tpl-jersey-shree";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("");
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("1200");
    await pick("Supplier", /Shree/);
    expect(rate1()).toHaveValue("298");
    expect(screen.getByLabelText("Rate, line 2")).toHaveValue("312");
  });

  it("a template line whose material is no longer listed still opens the form", async () => {
    const t = (await templateRepo.get("tpl-jersey-shree"))!;
    await templateRepo.update(t.id, { lines: [{ id: "x", materialId: "mat-gone", qty: 5, uom: "kg" }, t.lines[1]] });
    search = "fromTemplate=tpl-jersey-shree";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Quantity, line 1")).toHaveValue("5");
    expect(rate1()).toHaveValue("");
    expect(screen.getByLabelText("Rate, line 2")).toHaveValue("312");
  });

  it("a pending template shows the notice and fills nothing", async () => {
    search = "fromTemplate=tpl-rib-shree";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByText(/Only an approved template can start an order\. Nothing was filled in from it\./)).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Supplier" })).not.toHaveTextContent("Shree");
  });

  it("an empty fromTemplate shows no notice", async () => {
    search = "fromTemplate=";
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    expect(screen.queryByText(/Nothing was filled in from it/)).not.toBeInTheDocument();
  });

  it("an approved template takes precedence over a requisition in the same URL", async () => {
    search = "fromTemplate=tpl-jersey-shree&fromRequisition=req-001";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Quantity, line 1")).toHaveValue("1200");
    expect(screen.queryByText(/free-text line was not copied/)).not.toBeInTheDocument();
  });

  it("the buying company comes from the template", async () => {
    await templateRepo.update("tpl-jersey-shree", { companyId: "co-sg" });
    search = "fromTemplate=tpl-jersey-shree";
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    expect(screen.getByRole("combobox", { name: "Buying company" })).toHaveTextContent("ENZI Singapore");
  });
});

describe("prefill helpers", () => {
  it("prefillFromQuote still carries payment terms (its last argument)", () => {
    const rfq = {
      id: "r", number: "RFQ-1", title: "T", awardedSupplierId: "s1", requisitionId: undefined,
      lines: [{ id: "l1", materialId: "m1", qty: 1, uom: "kg" }],
      quotes: [{ supplierId: "s1", currency: "INR", fxToInr: 1, rates: { l1: 5 }, leadTimeDays: 3 }],
    };
    const p = prefillFromQuote(rfq as never, "2026-12-30", "Net 15")!;
    expect(p.paymentTerms).toBe("Net 15");
    expect(p.lines[0].dueDate).toBe("2027-01-02"); // across the year end
    expect(prefillFromQuote(rfq as never, "2026-12-30")!.paymentTerms).toBeUndefined();
  });

  it("prefillFromTemplate keeps rate 0 and leaves due dates empty", () => {
    const p = prefillFromTemplate({
      id: "t", createdAt: "x", updatedAt: "x", name: "N", companyId: "co-in", currency: "INR", notes: "", status: "approved", history: [],
      lines: [{ id: "a", materialId: "m", qty: 1, uom: "pcs", rate: 0 }],
    });
    expect(p.lines[0]).toEqual({ materialId: "m", qty: 1, uom: "pcs", rate: 0, dueDate: "" });
    expect(p.supplierId).toBeUndefined();
  });
});
