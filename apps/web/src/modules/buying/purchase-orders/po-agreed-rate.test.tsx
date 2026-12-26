import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { priceListRepo } from "../price-lists/data";
import { requisitionRepo } from "../requisitions/data";
import { templateRepo } from "../templates/data";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T09:00:00Z") });
  localStorage.clear();
  search = "";
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(screen.getByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};

describe("PO form from ?fromTemplate=", () => {
  it("fills supplier, company, currency and lines; empty rates come from the price list", async () => {
    search = "fromTemplate=tpl-jersey-shree";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("298"); // 1200 kg reaches the 1000 tier
    expect(screen.getByLabelText("Rate, line 2")).toHaveValue("312");
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("1200");
    expect(screen.getByLabelText("What it is for")).toHaveValue("Jersey restock — Shree");
    expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Shree");
    expect(screen.getByRole("combobox", { name: "Buying company" })).toHaveTextContent("ENZI India");
    expect(screen.getAllByText("Agreed rate ₹298")).toHaveLength(1); // 1200 kg reaches the 1000 tier
    expect(screen.getByText("Agreed rate ₹312")).toBeInTheDocument();
  });

  it("keeps a rate the template carries", async () => {
    search = "fromTemplate=tpl-pace-trims";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByLabelText("Rate, line 1")).toHaveValue("2.8");
    expect(screen.getByLabelText("Rate, line 3")).toHaveValue("3.5"); // from the price list
  });

  it("refuses a template that is not approved", async () => {
    search = "fromTemplate=tpl-linen-draft";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByText(/Only an approved template can start an order/)).toBeInTheDocument();
    expect(screen.getByLabelText("What it is for")).toHaveValue("");
  });

  it("says so when the template does not exist", async () => {
    search = "fromTemplate=nope";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByText(/could not be found/)).toBeInTheDocument();
  });

  it("ignores ?fromRequisition=, so saving does not convert the requisition", async () => {
    search = "fromTemplate=tpl-jersey-shree&fromRequisition=req-003";
    renderAs(<PurchaseOrderForm />);
    fireEvent.change(await screen.findByLabelText("Due date, line 1"), { target: { value: "2027-01-10" } });
    fireEvent.change(screen.getByLabelText("Due date, line 2"), { target: { value: "2027-01-10" } });
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Deliver to" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click((await screen.findAllByRole("option"))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await requisitionRepo.get("req-003"))?.status).toBe("approved");
  });

  it("an approved template turned archived stops prefilling", async () => {
    await templateRepo.update("tpl-jersey-shree", { status: "archived" });
    search = "fromTemplate=tpl-jersey-shree";
    renderAs(<PurchaseOrderForm />);
    expect(await screen.findByText(/Only an approved template/)).toBeInTheDocument();
  });
});

describe("agreed rate in the PO form", () => {
  it("fills an empty rate when the material is chosen after the supplier, and shows the chip", async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("340");
    expect(screen.getByText("Agreed rate ₹340")).toBeInTheDocument();
    expect(screen.queryByText(/above the agreed rate/)).not.toBeInTheDocument();
  });

  it("fills empty rates when the supplier is chosen after the material", async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("");
    await pick("Supplier", /Shree/);
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("340");
  });

  it("never overwrites a rate already typed", async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Supplier", /Shree/);
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "350" } });
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("350");
  });

  it("shows an amber note when the rate is above the agreed rate, and clears it at or below", async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "355.5" } });
    expect(screen.getByText("₹15.50 above the agreed rate")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "340" } });
    expect(screen.queryByText(/above the agreed rate/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "300" } });
    expect(screen.queryByText(/above the agreed rate/)).not.toBeInTheDocument();
  });

  it("shows no chip for a material with no agreed rate, or an expired one", async () => {
    await priceListRepo.update("pl-shree-rib-ember", { validTo: "2026-12-09" });
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-RIB-EMB/);
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("");
    expect(screen.queryByText(/Agreed rate/)).not.toBeInTheDocument();
  });

  it("the quantity picks the tier shown in the chip", async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Supplier", /Shree/);
    await pick("Material, line 1", /FAB-JER-EMB/);
    expect(screen.getByText("Agreed rate ₹312")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "1000" } });
    await waitFor(() => expect(screen.getByText("Agreed rate ₹298")).toBeInTheDocument());
  });
});

describe("smallest order in the PO form", () => {
  const start = async () => {
    renderAs(<PurchaseOrderForm />);
    await screen.findByLabelText("Rate, line 1");
    await pick("Supplier", /PackCraft/i);
    await pick("Material, line 1", /PKG-CTN-5PLY/);
    fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "100" } });
  };
  const HINT = "Below the supplier's smallest order of 500 pcs";

  it("warns, and the button fills the quantity and an empty rate", async () => {
    await start();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Order 500" }));
    expect(screen.getByLabelText("Quantity, line 1")).toHaveValue("500");
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("38");
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("keeps a typed rate", async () => {
    await start();
    fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Order 500" }));
    expect(screen.getByLabelText("Rate, line 1")).toHaveValue("40");
  });

  it("follows the supplier and says nothing in another unit", async () => {
    await start();
    await pick("Unit, line 1", /^m$/);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    await pick("Unit, line 1", /^pcs$/);
    expect(screen.getByText(HINT)).toBeInTheDocument();
    await pick("Supplier", /Shree/);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
