import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderAs } from "../purchase-orders/test-utils";
import { supplierRepo } from "../suppliers/data";
import { invoiceRepo } from "./data";
import { InvoiceDetail } from "./invoice-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

// E20.4 edges, AC 1 and 4 at the screen; ruling 3 (row "TDS", formatMoney value).
const KAVYA = { id: "sup-kavya", name: "Kavya Apparels Tiruppur", country: "India", pan: "AAACK5678D", tdsSection: "194C" };
const PACKCRAFT = { id: "sup-packcraft", name: "Packcraft", country: "India", pan: "AAACP4321B", tdsSection: "194C" };
let suppliers: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  // SupplierSchema has no tdsSection until E20.3 (ruling 4).
  suppliers = vi.spyOn(supplierRepo, "list").mockResolvedValue({ items: [KAVYA, PACKCRAFT] } as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("invoice TDS edges", () => {
  it("does not recompute on release, even after the supplier's section changed", async () => {
    renderAs(<InvoiceDetail id="inv-000007" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve for payment" }));
    await waitFor(async () => expect((await invoiceRepo.get("inv-000007"))!.tds).toBeDefined());
    const stored = (await invoiceRepo.get("inv-000007"))!.tds;

    suppliers.mockResolvedValue({ items: [{ ...KAVYA, tdsSection: "194J-professional" }] } as never);
    vi.setSystemTime(new Date("2026-12-23T10:00:00+05:30"));
    fireEvent.click(await screen.findByRole("button", { name: "Hold the payment" }));
    fireEvent.change(await screen.findByLabelText("Why is it held?"), { target: { value: "Check" } });
    fireEvent.click(screen.getByRole("button", { name: "Hold the payment" }));
    fireEvent.click(await screen.findByRole("button", { name: "Release the hold" }));
    await waitFor(async () => expect((await invoiceRepo.get("inv-000007"))!.status).toBe("approved"));
    expect((await invoiceRepo.get("inv-000007"))!.tds).toEqual(stored);
    expect(screen.getByText("₹5,040")).toBeInTheDocument();
  });

  it("freezes TDS when a difference is accepted at approval", async () => {
    renderAs(<InvoiceDetail id="inv-000008" />);
    fireEvent.click(await screen.findByRole("button", { name: "Approve and accept the difference" }));
    fireEvent.change(await screen.findByLabelText("Why is the difference accepted?"), { target: { value: "Agreed" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve it" }));
    await waitFor(async () => expect((await invoiceRepo.get("inv-000008"))!.status).toBe("approved"));
    // ₹32,000 in one bill is over ₹30,000: 2 % = ₹640.
    expect((await invoiceRepo.get("inv-000008"))!.tds).toMatchObject({ section: "194C", base: 32000, amount: 640, deductedOn: "2026-12-22" });
    expect(await screen.findByText("₹640")).toBeInTheDocument();
  });

  it("shows no TDS row on an old approved invoice without tds", async () => {
    renderAs(<InvoiceDetail id="inv-000004" />);
    expect(await screen.findByText("Tax")).toBeInTheDocument();
    expect(screen.queryByText("TDS")).not.toBeInTheDocument();
    expect((await invoiceRepo.get("inv-000004"))!.tds).toBeUndefined();
  });
});
