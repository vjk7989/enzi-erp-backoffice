import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PurchaseOrder } from "@enzi/domain/procurement/purchase-order";
import { poRepo } from "./data";
import { PurchaseOrderDetail } from "./po-detail";
import { PurchaseOrderForm } from "./po-form";
import { PurchaseOrderList } from "./po-list";
import { renderAs } from "./test-utils";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
  localStorage.clear();
  search = "";
  push.mockClear();
  vi.mocked(toast).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => vi.useRealTimers());

const SOURCING = "usr-aditi";
const DESIGNER = "usr-kabir";
const pick = async (name: string, option: RegExp) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const optionsOf = async (name: string) => {
  fireEvent.pointerDown(await screen.findByRole("combobox", { name }), { button: 0, ctrlKey: false, pointerType: "mouse" });
  return (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
};
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function fillServiceOrder(qty: string) {
  search = "kind=service";
  renderAs(<PurchaseOrderForm />, SOURCING);
  await pick("Supplier", /^PackCraft Bhiwandi/);
  await pick("Deliver to", /^Bhiwandi/);
  await pick("Material, line 1", /SVC-PACK-DESIGN/);
  fill("Quantity, line 1", qty);
  fill("Rate, line 1", "40000");
  fill("Tax percent, line 1", "18");
  fill("Due date, line 1", "2026-12-30");
}
const newest = async () => (await poRepo.list({ pageSize: 500 })).items.find((p) => p.number.startsWith("PO-IN-") && p.kind === "service")!;

const base = (over: Partial<PurchaseOrder> = {}): Omit<PurchaseOrder, "id" | "createdAt" | "updatedAt"> => ({
  number: "PO-IN-000299", status: "sent", kind: "service", companyId: "co-in", supplierId: "sup-packcraft", deliverToId: "loc-bhiwandi", currency: "INR", fxRate: 1,
  paymentTerms: "Net 30 days", purpose: "Packaging design", ownerId: "usr-aditi", orderDate: "2026-12-01",
  lines: [{ id: "sl1", materialId: "mat-svc-pack-design", qty: 3, uom: "pcs", rate: 40000, taxPct: 18, tolerancePct: 0, dueDate: "2026-12-30", receivedQty: 0, invoicedQty: 0, accountCode: "6410" }],
  charges: { freight: 0, insurance: 0, duty: 0, other: 0 }, notes: "", history: [], ...over,
});
const seedService = async (over: Partial<PurchaseOrder> = {}) => {
  const loc = (await import("@/src/data/seed/locations.json")).default.find((l) => l.name.startsWith("Bhiwandi"))!;
  await poRepo.createWithId("po-svc-1", { ...base(over), deliverToId: loc.id } as never);
};

describe("service order form", () => {
  it("shows its title and subtitle, and lists only services", async () => {
    search = "kind=service";
    renderAs(<PurchaseOrderForm />, SOURCING);
    expect(await screen.findByRole("heading", { name: "New service order" })).toBeInTheDocument();
    expect(screen.getByText("Choose the supplier and the services. Nothing goes out until you send it.")).toBeInTheDocument();
    const options = await optionsOf("Material, line 1");
    expect(options).toHaveLength(3);
    expect(options.every((o) => o.startsWith("SVC-"))).toBe(true);
  });

  it("the goods form lists no service", async () => {
    renderAs(<PurchaseOrderForm />, SOURCING);
    const options = await optionsOf("Material, line 1");
    expect(options.length).toBeGreaterThan(5);
    expect(options.some((o) => o.startsWith("SVC-"))).toBe(false);
  });

  it("the work-order components list no service", async () => {
    search = "kind=job-work";
    renderAs(<PurchaseOrderForm />, SOURCING);
    const options = await optionsOf("Supplied material, row 1");
    expect(options.length).toBeGreaterThan(3);
    expect(options.some((o) => o.startsWith("SVC-"))).toBe(false);
  });

  it("3 x 40,000 at 18% saves and sends with the account on the line", async () => {
    await fillServiceOrder("3");
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const po = await newest();
    expect(po).toMatchObject({ kind: "service", status: "sent" });
    expect(po.lines[0]).toMatchObject({ accountCode: "6410", uom: "pcs" });
    expect(vi.mocked(toast).mock.calls.map((c) => c[0]).join(" ")).toMatch(/sent to PackCraft Bhiwandi/);
  });

  it("6 x 40,000 waits for the founder", async () => {
    await fillServiceOrder("6");
    fireEvent.click(screen.getByRole("button", { name: "Save and send" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await newest()).status).toBe("pending-approval");
  });
});

describe("service order detail", () => {
  it("confirms work in parts: Partly done, then Done, with the history line", async () => {
    await seedService();
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm done" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/Ordered 3 · done so far 0/)).toHaveValue("3");
    fireEvent.change(within(dialog).getByLabelText(/Ordered 3/), { target: { value: "2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm done" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Work confirmed on PO-IN-000299."));
    let stored = (await poRepo.get("po-svc-1"))!;
    expect(stored.status).toBe("partly-received");
    expect(stored.lines[0]!.receivedQty).toBe(2);
    expect(stored.history[0]!.text).toBe("Confirmed done: 2 of 3 on line 1");
    expect((await screen.findAllByText("Partly done")).length).toBeGreaterThan(0);

    fireEvent.click(await screen.findByRole("button", { name: "Confirm done" }));
    const second = await screen.findByRole("dialog");
    expect(within(second).getByLabelText(/done so far 2/)).toHaveValue("1");
    fireEvent.click(within(second).getByRole("button", { name: "Confirm done" }));
    await waitFor(async () => expect((await poRepo.get("po-svc-1"))!.status).toBe("received"));
    stored = (await poRepo.get("po-svc-1"))!;
    expect(stored.lines[0]!.receivedQty).toBe(3);
  });

  it("refuses more than ordered and saves nothing", async () => {
    await seedService();
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm done" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Ordered 3/), { target: { value: "4" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm done" }));
    expect(await within(dialog).findByText("Line 1: 4 done is more than the 3 ordered.")).toBeInTheDocument();
    expect((await poRepo.get("po-svc-1"))!.lines[0]!.receivedQty).toBe(0);
  });

  it("a double click confirms once", async () => {
    await seedService();
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    fireEvent.click(await screen.findByRole("button", { name: "Confirm done" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Ordered 3/), { target: { value: "1" } });
    const button = within(dialog).getByRole("button", { name: "Confirm done" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Work confirmed on PO-IN-000299."));
    expect((await poRepo.get("po-svc-1"))!.lines[0]!.receivedQty).toBe(1);
  });

  it("no delivery or Mark confirmed; Record an invoice only after the first confirm", async () => {
    await seedService();
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    await screen.findByRole("button", { name: "Confirm done" });
    expect(screen.queryByRole("button", { name: "Mark confirmed" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Record a delivery" })).not.toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(screen.queryByRole("menuitem", { name: "Record an invoice" })).not.toBeInTheDocument();
  });

  it("after a part is done, Record an invoice shows and delivery still does not", async () => {
    await seedService({ status: "partly-received", lines: [{ ...base().lines[0]!, receivedQty: 2 }] });
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    await screen.findByRole("button", { name: "Confirm done" });
    fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    expect(await screen.findByRole("menuitem", { name: "Record an invoice" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Record a delivery" })).not.toBeInTheDocument();
  });

  it("Duplicate gives a draft service order with its accounts", async () => {
    await seedService();
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    await screen.findByRole("button", { name: "Confirm done" });
    fireEvent.pointerDown(screen.getByRole("button", { name: "More" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const copy = (await poRepo.list({ pageSize: 500 })).items.find((p) => p.history[0]?.text === "Copied from PO-IN-000299")!;
    expect(copy).toMatchObject({ kind: "service", status: "draft" });
    expect(copy.lines[0]).toMatchObject({ accountCode: "6410", receivedQty: 0 });
  });

  it("the designer does not see Confirm done", async () => {
    await seedService();
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, DESIGNER);
    await screen.findByText("PO-IN-000299");
    expect(screen.queryByRole("button", { name: "Confirm done" })).not.toBeInTheDocument();
  });

  it("a draft service order is sent with the Send step, not Mark confirmed", async () => {
    await seedService({ status: "draft" });
    renderAs(<PurchaseOrderDetail id="po-svc-1" />, SOURCING);
    expect(await screen.findByRole("button", { name: /^Send to PackCraft/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm done" })).not.toBeInTheDocument();
  });
});

describe("service order list", () => {
  it("has New service order, a Service pill and Done", async () => {
    search = "status=received";
    await seedService({ status: "received", lines: [{ ...base().lines[0]!, receivedQty: 3 }] });
    renderAs(<PurchaseOrderList />, SOURCING);
    const link = await screen.findByRole("link", { name: /New service order/ });
    expect(link).toHaveAttribute("href", "/buying/purchase-orders/new?kind=service");
    const row = (await screen.findByText("PO-IN-000299")).closest("tr")!;
    expect(within(row).getByText("Service")).toBeInTheDocument();
    expect(within(row).getByText("Done")).toBeInTheDocument();
  });

  it("the designer cannot raise one", async () => {
    renderAs(<PurchaseOrderList />, DESIGNER);
    await screen.findByRole("table");
    expect(screen.queryByRole("link", { name: /New service order/ })).not.toBeInTheDocument();
  });
});
