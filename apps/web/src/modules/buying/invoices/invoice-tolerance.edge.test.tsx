import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { localToday } from "@enzi/domain/dates";
import type { SupplierInvoice } from "@enzi/domain/procurement/supplier-invoice";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { invoiceRepo } from "./data";
import { InvoiceDetail } from "./invoice-detail";
import { InvoiceForm } from "./invoice-form";

// E13.1 edge cases on the screens: tolerance in the form and the detail, duplicate numbers, roles.

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  vi.mocked(toast).mockClear();
  search = "po=po-in-000210";
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

const FARAH = "usr-farah"; // finance
const ADITI = "usr-aditi"; // sourcing
const DUP = "This supplier invoice number is already recorded.";
const TOLERATED = "Within the invoice tolerance: ₹35.40 of ₹74.52 allowed.";
const today = localToday();
const all = async () => (await invoiceRepo.list({ pageSize: 1000 })).items;
const byRef = async (ref: string) => (await all()).find((i) => i.supplierRef === ref);

/** A PackCraft invoice on PO-IN-000210 (3,000 received at ₹4.20). */
const packcraft = (over: Partial<SupplierInvoice>) =>
  invoiceRepo.create({
    number: "INV-000090",
    supplierRef: "PC-2190",
    poId: "po-in-000210",
    supplierId: "sup-packcraft",
    invoiceDate: today,
    dueDate: today,
    status: "draft",
    lines: [{ poLineId: "po-in-000210-l1", materialId: "x", uom: "m", qty: 3000, rate: 4.21 }],
    history: [],
    ...over,
  } as never);

async function fill(ref: string, line?: { qty?: string; rate?: string }) {
  fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: ref } });
  if (line?.qty) fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: line.qty } });
  if (line?.rate) fireEvent.change(screen.getByLabelText("Rate billed, line 1"), { target: { value: line.rate } });
}

describe("invoice form: tolerance", () => {
  it("a tolerated match gives the toast the doc names (§4)", async () => {
    renderAs(<InvoiceForm />, ADITI);
    await fill("PC-2101", { rate: "4.21" });
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await byRef("PC-2101"))?.status).toBe("matched");
    expect(toast).toHaveBeenCalledWith("PC-2101 is within the invoice tolerance (₹35.40 of ₹74.52).");
  });

  it("one unit billed over the delivery is a difference although its value is inside the band", async () => {
    renderAs(<InvoiceForm />, FARAH);
    await fill("PC-2102", { qty: "3001" });
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = await byRef("PC-2102");
    expect(made?.status).toBe("difference");
    expect(made?.resolution).toBeUndefined();
    expect(toast).toHaveBeenCalledWith("PC-2102 differs from the order or the delivery.");
  });

  it("billing less (₹4.19) within the band is matched within tolerance", async () => {
    renderAs(<InvoiceForm />, FARAH);
    await fill("PC-2103", { rate: "4.19" });
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = await byRef("PC-2103");
    expect(made?.status).toBe("matched");
    expect(made?.resolution).toMatch(/^Within the invoice tolerance: ₹35\.40 of ₹74\.\d\d allowed\.$/);
  });
});

describe("invoice form: duplicate numbers", () => {
  it.each(["pc_0951", "PC0951", "Pc - 0951"])("refuses %j against PackCraft's PC-0951, which is a difference", async (ref) => {
    renderAs(<InvoiceForm />, FARAH);
    const before = (await all()).length;
    await fill(ref);
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText(DUP)).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith("That invoice number is already recorded for this supplier.");
    expect((await all()).length).toBe(before);
  });

  it("refuses a look-alike of a paid PackCraft invoice", async () => {
    // on PackCraft's other order, so PO-IN-000210 still has quantity to bill
    await packcraft({ supplierRef: "PC-0777", status: "paid", poId: "po-in-000203", lines: [{ poLineId: "po-in-000203-l1", materialId: "x", uom: "m", qty: 1, rate: 4.2 }] as never });
    renderAs(<InvoiceForm />, FARAH);
    await fill("pc 0777");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText(DUP)).toBeInTheDocument();
  });

  it("Shree can save PC-0932, which only PackCraft has", async () => {
    search = "po=po-in-000208";
    renderAs(<InvoiceForm />, FARAH);
    await fill("PC-0932");
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await all()).filter((i) => i.supplierRef === "PC-0932").map((i) => i.supplierId).sort()).toEqual(["sup-packcraft", "sup-shree"]);
  });
});

describe("invoice detail: tolerance", () => {
  it("matching a tolerated draft records the resolution, shows the Accepted tolerance row and the matches headline", async () => {
    const made = await packcraft({});
    renderAs(<InvoiceDetail id={made.id} />, FARAH);
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Rate differs from the order")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(async () => expect((await invoiceRepo.get(made.id))?.status).toBe("matched"));
    expect((await invoiceRepo.get(made.id))?.resolution).toBe(TOLERATED);
    expect(await screen.findByText("Accepted tolerance")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).textContent ?? "").not.toMatch(/bills .* more/);
    expect(screen.getByText(/PC-2190 from .* matches the order and the delivery/)).toBeInTheDocument();
  });

  it("an exact line shows a dash in the Cause column", async () => {
    const made = await packcraft({ supplierRef: "PC-2191", lines: [{ poLineId: "po-in-000210-l1", materialId: "x", uom: "m", qty: 3000, rate: 4.2 }] as never });
    renderAs(<InvoiceDetail id={made.id} />, FARAH);
    const table = await screen.findByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Cause" })).toBeInTheDocument();
    const cells = within(within(table).getAllByRole("row")[1]!).getAllByRole("cell");
    expect(cells.at(-1)?.textContent).toBe("—");
  });

  it("an approved difference with a written reason keeps the plain Accepted label", async () => {
    await invoiceRepo.update("inv-000008", { status: "approved", resolution: "Price rise agreed with the supplier." });
    renderAs(<InvoiceDetail id="inv-000008" />, FARAH);
    expect(await screen.findByText("Price rise agreed with the supplier.")).toBeInTheDocument();
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    expect(screen.queryByText("Accepted tolerance")).not.toBeInTheDocument();
  });

  it("sourcing sees the tolerance row but cannot approve; finance approves with no note", async () => {
    const made = await packcraft({ status: "matched", resolution: TOLERATED });
    const view = renderAs(<InvoiceDetail id={made.id} />, ADITI);
    expect(await screen.findByText("Accepted tolerance")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve for payment" })).not.toBeInTheDocument();
    view.unmount();
    renderAs(<InvoiceDetail id={made.id} />, FARAH);
    fireEvent.click(await screen.findByRole("button", { name: "Approve for payment" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(async () => expect((await invoiceRepo.get(made.id))?.status).toBe("approved"));
  });
});
