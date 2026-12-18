// E10.3 edges (R4): no new order for a supplier still waiting for approval; hold is checked first; existing orders untouched.
import { configure, fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import seed from "@/src/data/seed/buying/purchase-orders.json";
import { supplierRepo } from "../suppliers/data";
import { poRepo } from "./data";
import { PurchaseOrderForm } from "./po-form";
import { renderAs } from "./test-utils";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

const WAIT = "Metro Trims is waiting for approval. The founder approves new suppliers before their first order.";

beforeEach(async () => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const openSupplierList = async () =>
  fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Supplier" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
const pick = async (combo: HTMLElement, option: RegExp) => {
  fireEvent.pointerDown(combo, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const created = async () => (await poRepo.list({ pageSize: 500 })).items.filter((p) => !seed.some((s) => s.id === p.id));

async function fillMetroOrder() {
  await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Metro Trims/);
  await pick(screen.getByRole("combobox", { name: "Deliver to" }), /^Kavya Apparels Tiruppur/);
  await pick(screen.getByRole("combobox", { name: "Material, line 1" }), /LBL-WOV-MAIN/);
  fireEvent.change(screen.getByLabelText("Quantity, line 1"), { target: { value: "100" } });
  fireEvent.change(screen.getByLabelText("Rate, line 1"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText("Due date, line 1"), { target: { value: "2027-01-30" } });
}

describe("PO form: supplier awaiting approval", () => {
  it("the option carries ' · awaiting approval'; an active supplier has no suffix", async () => {
    await supplierRepo.update("sup-metro", { onboarding: "pending" });
    renderAs(<PurchaseOrderForm />);
    await openSupplierList();
    expect(await screen.findByRole("option", { name: "Metro Trims · awaiting approval" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "PackCraft Bhiwandi" })).toBeInTheDocument();
  });

  it("a new order is refused with the R4 sentence under Supplier, and nothing is saved (Save draft)", async () => {
    await supplierRepo.update("sup-metro", { onboarding: "pending" });
    renderAs(<PurchaseOrderForm />);
    await fillMetroOrder();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect(screen.getAllByText(WAIT).length).toBeGreaterThan(0);
    expect(await created()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("Save and send is refused the same way", async () => {
    await supplierRepo.update("sup-metro", { onboarding: "pending" });
    renderAs(<PurchaseOrderForm />, "usr-aditi");
    await fillMetroOrder();
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect(await created()).toHaveLength(0);
  });

  it("the same supplier once approved (onboarding cleared) saves", async () => {
    await supplierRepo.update("sup-metro", { onboarding: "pending" });
    await supplierRepo.update("sup-metro", { onboarding: undefined });
    renderAs(<PurchaseOrderForm />);
    await fillMetroOrder();
    expect(screen.queryByText(WAIT)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await created()).toHaveLength(1);
  });

  it("a supplier both on hold and pending: the option and the refusal speak of the hold", async () => {
    await supplierRepo.update("sup-padma", { onboarding: "pending" });
    renderAs(<PurchaseOrderForm />);
    await openSupplierList();
    expect(await screen.findByRole("option", { name: "Padma Garments Dhaka · on hold" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /Padma Garments Dhaka/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    expect(await screen.findByText(/Padma Garments Dhaka is on hold.*Release the hold before raising a new order\./)).toBeInTheDocument();
    expect(screen.queryByText(/Padma Garments Dhaka is waiting for approval/)).not.toBeInTheDocument();
    expect(await created()).toHaveLength(0);
  });

  it("an existing draft whose supplier stays the same is not blocked", async () => {
    await supplierRepo.update("sup-shree", { onboarding: "pending" }); // po-in-000219 is Shree's draft
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    fireEvent.change(await screen.findByLabelText("Quantity, line 1"), { target: { value: "701" } });
    expect(screen.queryByText(/Shree Textiles Surat is waiting for approval/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await poRepo.get("po-in-000219"))!.lines[0].qty).toBe(701);
  });

  it("an existing draft moved to a pending supplier is refused and keeps its supplier", async () => {
    await supplierRepo.update("sup-metro", { onboarding: "pending" });
    renderAs(<PurchaseOrderForm id="po-in-000219" />);
    await pick(await screen.findByRole("combobox", { name: "Supplier" }), /^Metro Trims/);
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("A few fields need another look before this can be saved."));
    expect(screen.getAllByText(WAIT).length).toBeGreaterThan(0);
    expect((await poRepo.get("po-in-000219"))!.supplierId).toBe("sup-shree");
  });
});
