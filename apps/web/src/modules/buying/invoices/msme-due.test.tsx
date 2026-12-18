import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { supplierRepo } from "../suppliers/data";
import { invoiceRepo } from "./data";
import { InvoiceForm } from "./invoice-form";

const push = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

const FARAH = "usr-farah";

beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
});

// PO-IN-000202 (Metro, Net 30): goods arrived 24 Nov 2026, so a micro supplier must be paid by 8 Jan 2027.
const fill = async (due: string) => {
  search = "po=po-in-000202";
  renderAs(<InvoiceForm />, FARAH);
  await screen.findByLabelText("Quantity billed, line 1");
  fireEvent.change(screen.getByLabelText("Quantity billed, line 1"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Number on their invoice"), { target: { value: "MT-9001" } });
  fireEvent.change(screen.getByLabelText("Due date"), { target: { value: due } });
  fireEvent.click(screen.getByRole("button", { name: "Save as draft" }));
};

describe("MSME due date on a supplier invoice", () => {
  it("a micro supplier: the hint names the pay-by day, and the day after it is refused with nothing saved", async () => {
    await supplierRepo.update("sup-metro", { msme: "micro", udyam: "UDYAM-MH-19-0012345" });
    const before = (await invoiceRepo.list({ pageSize: 10_000 })).items.length;
    await fill("2027-01-09");
    expect(await screen.findByText("Metro Trims is a micro enterprise (MSME), so pay by 8 Jan: 45 days after the goods arrived on 24 Nov.")).toBeInTheDocument();
    expect(screen.getByText(/MSME: pay by 8 Jan at the latest\./)).toBeInTheDocument();
    expect((await invoiceRepo.list({ pageSize: 10_000 })).items.length).toBe(before);
  });

  it("a micro supplier: the pay-by day itself saves", async () => {
    await supplierRepo.update("sup-metro", { msme: "micro", udyam: "UDYAM-MH-19-0012345" });
    await fill("2027-01-08");
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("a supplier with no MSME status has no limit", async () => {
    await supplierRepo.update("sup-metro", { msme: undefined, udyam: undefined });
    await fill("2027-06-01");
    await waitFor(() => expect(push).toHaveBeenCalled());
  });
});
