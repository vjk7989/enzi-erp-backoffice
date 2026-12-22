import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderAs } from "../purchase-orders/test-utils";
import { supplierRepo } from "../suppliers/data";
import { invoiceRepo } from "./data";
import { InvoiceDetail } from "./invoice-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const NOTE = "194C at 2 %: ₹2,52,000 is over ₹30,000 in one bill.";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  // SupplierSchema has no tdsSection until E20.3, so the store would drop it.
  vi.spyOn(supplierRepo, "list").mockResolvedValue({
    items: [{ id: "sup-kavya", name: "Kavya Apparels Tiruppur", country: "India", pan: "AAACK5678D", tdsSection: "194C" }],
  } as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TDS on invoice approval", () => {
  it("stores it, shows it, and keeps it through hold and release", async () => {
    renderAs(<InvoiceDetail id="inv-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve for payment" }));
    expect(await screen.findByText("₹5,040")).toBeInTheDocument();
    expect(screen.getByText("TDS")).toBeInTheDocument();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    const stored = (await invoiceRepo.get("inv-000007"))!.tds;
    expect(stored).toMatchObject({ amount: 5040, deductedOn: "2026-12-22", note: NOTE });

    vi.setSystemTime(new Date("2026-12-23T10:00:00+05:30"));
    fireEvent.click(screen.getByRole("button", { name: "Hold the payment" }));
    fireEvent.change(await screen.findByLabelText("Why is it held?"), { target: { value: "Check" } });
    fireEvent.click(screen.getByRole("button", { name: "Hold the payment" }));
    fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }));
    await waitFor(async () => expect((await invoiceRepo.get("inv-000007"))!.status).toBe("approved"));
    expect((await invoiceRepo.get("inv-000007"))!.tds).toEqual(stored);
  });
});
