import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "@enzi/ui";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { invoiceRepo } from "./data";
import { InvoiceDetail } from "./invoice-detail";
import { InvoiceForm } from "./invoice-form";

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

const FARAH = "usr-farah";
const find = async (ref: string) => (await invoiceRepo.list({ pageSize: 100 })).items.find((i) => i.supplierRef === ref)!;

describe("invoice tolerance in the form", () => {
  it("matches a slightly higher rate within tolerance and records why", async () => {
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "PC-2001" } });
    fireEvent.change(screen.getByLabelText("Rate billed, line 1"), { target: { value: "4.21" } });
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const made = await find("PC-2001");
    expect(made.status).toBe("matched");
    expect(made.resolution).toBe("Within the invoice tolerance: ₹35.40 of ₹74.52 allowed.");
    expect(toast).toHaveBeenCalledWith("PC-2001 is within the invoice tolerance (₹35.40 of ₹74.52).");
  });

  it("keeps a rate above the band as a difference", async () => {
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "PC-2002" } });
    fireEvent.change(screen.getByLabelText("Rate billed, line 1"), { target: { value: "4.23" } });
    fireEvent.click(screen.getByRole("button", { name: "Match it to the order" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect((await find("PC-2002")).status).toBe("difference");
  });

  it.each(["pc 0932", "PC/0932", " PC.0932 "])("refuses %j as a duplicate for PackCraft", async (ref) => {
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: ref } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    expect(await screen.findByText("This supplier invoice number is already recorded.")).toBeInTheDocument();
    expect((await invoiceRepo.list({ pageSize: 100 })).total).toBe(12);
  });

  it("saves PC-0933", async () => {
    renderAs(<InvoiceForm />, FARAH);
    fireEvent.change(await screen.findByLabelText("Number on their invoice"), { target: { value: "PC-0933" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(await find("PC-0933")).toBeDefined();
  });
});

describe("invoice tolerance on the detail", () => {
  it("shows the Cause column for an over-billed line", async () => {
    renderAs(<InvoiceDetail id="inv-000001" />, FARAH);
    await screen.findByRole("heading", { level: 1 });
    const table = screen.getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Cause" })).toBeInTheDocument();
    expect(within(table).getByText("Billed more than delivered")).toBeInTheDocument();
  });

  it("a tolerated invoice shows the Accepted tolerance row and approves without a note", async () => {
    await invoiceRepo.update("inv-000012", { status: "matched", resolution: "Within the invoice tolerance: ₹35.40 of ₹74.52 allowed." });
    renderAs(<InvoiceDetail id="inv-000012" />, FARAH);
    expect(await screen.findByText("Accepted tolerance")).toBeInTheDocument();
    expect(screen.getByText("Within the invoice tolerance: ₹35.40 of ₹74.52 allowed.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve for payment" }));
    await waitFor(async () => expect((await invoiceRepo.get("inv-000012"))!.status).toBe("approved"));
  });
});
