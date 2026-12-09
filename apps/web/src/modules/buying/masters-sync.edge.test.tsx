// S1.17.1: one set of master hooks. An edit on a master screen shows on the buying screens in the same session, without a reload.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MaterialForm } from "./materials/material-form";
import { PurchaseOrderDetail } from "./purchase-orders/po-detail";
import { PurchaseOrderForm } from "./purchase-orders/po-form";
import { renderAs } from "./purchase-orders/test-utils";
import { QuoteCompare } from "./quotes/compare";
import { SampleList } from "./samples/list";
import { SupplierForm } from "./suppliers/supplier-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/buying",
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  search = "";
  vi.mocked(toast).mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const renameSupplier = async (to: string) => {
  const box = await screen.findByLabelText("Supplier name");
  fireEvent.change(box, { target: { value: to } });
  fireEvent.click(screen.getByRole("button", { name: "Save supplier" }));
  await waitFor(() => expect(toast).toHaveBeenCalledWith(`${to} is saved.`));
};

describe("S1.17.1: supplier edits reach the buying screens without a reload", () => {
  it("the PO detail shows the new supplier name", async () => {
    renderAs(
      <>
        <SupplierForm id="sup-kavya" />
        <PurchaseOrderDetail id="po-in-000218" />
      </>,
    );
    await screen.findAllByRole("link", { name: "Kavya Apparels Tiruppur" });
    await renameSupplier("Kavya Knits Tiruppur");
    expect((await screen.findAllByRole("link", { name: "Kavya Knits Tiruppur" })).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("link", { name: "Kavya Apparels Tiruppur" })).toHaveLength(0);
  });

  it("the sample list shows the new supplier name", async () => {
    renderAs(
      <>
        <SupplierForm id="sup-kavya" />
        <SampleList />
      </>,
    );
    await screen.findAllByText("Kavya Apparels Tiruppur");
    await renameSupplier("Kavya Knits Tiruppur");
    expect((await screen.findAllByText("Kavya Knits Tiruppur")).length).toBeGreaterThan(0);
  });

  it("the quote comparison shows the new supplier name", async () => {
    renderAs(
      <>
        <SupplierForm id="sup-kavya" />
        <QuoteCompare id="rfq-004" />
      </>,
    );
    await screen.findAllByText("Kavya Apparels Tiruppur");
    await renameSupplier("Kavya Knits Tiruppur");
    await waitFor(() => expect(screen.queryAllByText("Kavya Apparels Tiruppur")).toHaveLength(0));
  });

  it("the PO form's supplier list offers the renamed supplier", async () => {
    renderAs(
      <>
        <SupplierForm id="sup-kavya" />
        <PurchaseOrderForm />
      </>,
    );
    await renameSupplier("Kavya Knits Tiruppur");
    fireEvent.pointerDown(await screen.findByRole("combobox", { name: "Supplier" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("option", { name: /^Kavya Knits Tiruppur/ })).toBeInTheDocument();
  });
});

describe("S1.17.1: material edits reach the PO detail without a reload", () => {
  it("renaming the material shows on the order line", async () => {
    renderAs(
      <>
        <MaterialForm id="mat-jer-ember" />
        <PurchaseOrderDetail id="po-in-000218" />
      </>,
    );
    const box = await screen.findByLabelText("Material name");
    await screen.findAllByText(/Single jersey/);
    fireEvent.change(box, { target: { value: "Slub jersey 180 gsm" } });
    fireEvent.submit(box.closest("form")!);
    expect((await screen.findAllByText(/Slub jersey/, {}, { timeout: 5000 })).length).toBeGreaterThan(0);
  });
});
