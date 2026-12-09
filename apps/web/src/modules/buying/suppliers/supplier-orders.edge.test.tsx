import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { poRepo } from "../purchase-orders/data";
import { receiptRepo } from "../receipts/data";
import { supplierRepo } from "./data";
import { SupplierDetail } from "./supplier-detail";

const push = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: (m: string) => toast(m) }));

const ui = (node: ReactNode) => render(<AppProviders>{node}</AppProviders>);

beforeEach(() => {
  resetAll();
  push.mockClear();
  toast.mockClear();
  // "This year" is 2026 for every test, whatever the machine clock says.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 12) });
});
afterEach(() => vi.useRealTimers());

const tile = async (label: string) => (await screen.findByText(label)).closest('[data-slot="kpi-tile"]')!;
const poLinks = () =>
  screen
    .queryAllByRole("link")
    .filter((a) => a.getAttribute("href")?.startsWith("/buying/purchase-orders/"))
    .map((a) => a.textContent)
    .sort();

describe("S1.17.1 supplier detail: figures from real orders and receipts", () => {
  it("Shree: both finished orders arrived after their due date, nothing short, ₹25.2 L ordered this year", async () => {
    ui(<SupplierDetail id="sup-shree" />);
    expect(await tile("Delivered on time")).toHaveTextContent("0%");
    expect(await tile("Short on quantity")).toHaveTextContent("0%");
    expect(await tile("Spend this year")).toHaveTextContent("₹25.2 L");
  });

  it("Shree's open orders are the live, unfinished ones: no draft, no received or closed order", async () => {
    ui(<SupplierDetail id="sup-shree" />);
    await screen.findByRole("link", { name: "PO-IN-000212" });
    expect(poLinks()).toEqual(["PO-IN-000208", "PO-IN-000211", "PO-IN-000212", "PO-IN-000214", "PO-IN-000216"]);
  });

  it("PackCraft: one of two finished orders on time, 200 of 5,800 short, the cancelled order neither open nor spent", async () => {
    ui(<SupplierDetail id="sup-packcraft" />);
    expect(await tile("Delivered on time")).toHaveTextContent("50%");
    expect(await tile("Short on quantity")).toHaveTextContent("3.4%");
    expect(await tile("Spend this year")).toHaveTextContent("₹92,200");
    await screen.findByRole("link", { name: "PO-IN-000210" });
    expect(poLinks()).toEqual(["PO-IN-000210", "PO-IN-000217"]);
  });

  it("closing PO-IN-000212 short brings its 120 m into the short figure", async () => {
    await poRepo.update("po-in-000212", { status: "closed" });
    ui(<SupplierDetail id="sup-shree" />);
    expect(await tile("Short on quantity")).toHaveTextContent("3.3%"); // 120 of 3,600 m
    await waitFor(() => expect(poLinks()).not.toContain("PO-IN-000212"));
  });

  it("an order dated last year is not spend this year; one dated 1 January is", async () => {
    await poRepo.update("po-in-000201", { orderDate: "2025-12-31" });
    const { unmount } = ui(<SupplierDetail id="sup-shree" />);
    expect(await tile("Spend this year")).toHaveTextContent("₹22.4 L");
    unmount();
    await poRepo.update("po-in-000201", { orderDate: "2026-01-01" });
    ui(<SupplierDetail id="sup-shree" />);
    expect(await tile("Spend this year")).toHaveTextContent("₹25.2 L");
  });

  it("a receipt posted on the due date counts as on time (boundary)", async () => {
    const r = (await receiptRepo.list({ pageSize: 100, filters: { poId: "po-in-000204" } })).items[0];
    await receiptRepo.update(r.id, { receivedOn: "2026-11-28" }); // due 2026-11-28
    ui(<SupplierDetail id="sup-shree" />);
    expect(await tile("Delivered on time")).toHaveTextContent("50%");
  });

  it("a supplier whose only order is a draft or cancelled shows the empty sentence", async () => {
    const { unmount } = ui(<SupplierDetail id="sup-saigon" />);
    expect(await screen.findByText("No orders yet with this supplier.")).toBeInTheDocument();
    unmount();
    ui(<SupplierDetail id="sup-lanka" />);
    expect(await screen.findByText("No orders yet with this supplier.")).toBeInTheDocument();
    expect(screen.getByText("Nothing is open with this supplier.")).toBeInTheDocument();
  });
});

describe("S1.17.1 supplier delete is blocked by purchase orders", () => {
  it("orders alone block it, and the message does not mention contracts", async () => {
    ui(<SupplierDetail id="sup-kavya" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    const msg = await screen.findByRole("status");
    expect(msg).toHaveTextContent("Kavya Apparels Tiruppur cannot be deleted because 3 purchase orders refer to them.");
    expect(msg).not.toHaveTextContent(/contract/);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(await supplierRepo.get("sup-kavya")).toBeDefined();
  });

  it("a single cancelled order still blocks it, in the singular", async () => {
    ui(<SupplierDetail id="sup-lanka" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("status")).toHaveTextContent("because 1 purchase order refers to them.");
  });

  it("a draft order blocks it too", async () => {
    ui(<SupplierDetail id="sup-saigon" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("status")).toHaveTextContent("because 1 purchase order refers to them.");
    expect(await supplierRepo.get("sup-saigon")).toBeDefined();
  });

  it("Metro: contracts and orders are both counted (2 contracts, 5 orders)", async () => {
    ui(<SupplierDetail id="sup-metro" />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("status")).toHaveTextContent("because 2 contracts refer and 5 purchase orders refer to them.");
  });

  it("once the last order is removed, delete asks for confirmation", async () => {
    await poRepo.remove("po-sg-000008");
    ui(<SupplierDetail id="sup-lanka" />);
    await screen.findByText("No orders yet with this supplier.");
    await waitFor(async () => expect((await poRepo.list({ pageSize: 100, filters: { supplierId: "sup-lanka" } })).total).toBe(0));
    fireEvent.click(screen.getByRole("button", { name: "Delete supplier" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Delete Lanka Knit Works Colombo?");
  });
});
