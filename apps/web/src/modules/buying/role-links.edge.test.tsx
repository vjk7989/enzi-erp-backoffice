// "Raise a purchase order" and "Ask for a credit note" became links in S1.17.1. Three older negative checks still query
// role "button" and so pass whatever the screen shows; these restore them against the link.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PurchaseOrderDetail } from "./purchase-orders/po-detail";
import { PO_212, renderAs } from "./purchase-orders/test-utils";
import { RequisitionDetail } from "./requisitions/detail";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

beforeEach(() => localStorage.clear());

describe("Who gets the converted links", () => {
  it("the designer gets no 'Raise a purchase order' link on an approved requisition (was detail.test.tsx:82)", async () => {
    renderAs(<RequisitionDetail id="req-003" />, "usr-kabir");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Raise a purchase order" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Raise a purchase order" })).toBeNull();
  });

  it("a submitted requisition offers no 'Raise a purchase order' link (was requisitions.edge.test.tsx:175)", async () => {
    renderAs(<RequisitionDetail id="req-002" />, "usr-aditi");
    await screen.findByRole("button", { name: "Approve this requisition" });
    expect(screen.queryByRole("link", { name: "Raise a purchase order" })).toBeNull();
  });

  it("sourcing does get the link on an approved requisition", async () => {
    renderAs(<RequisitionDetail id="req-003" />, "usr-aditi");
    expect(await screen.findByRole("link", { name: "Raise a purchase order" })).toHaveAttribute("href", "/buying/purchase-orders/new?fromRequisition=req-003");
  });

  // ADR-030: the credit-note link follows return.raise (sourcing, founder, finance, warehouse).
  it("warehouse gets the 'Ask for a credit note' link on the short card (return.raise)", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, "usr-rajesh");
    await screen.findByText("120 m did not arrive");
    expect(screen.getByRole("link", { name: "Ask for a credit note" })).toHaveAttribute("href", `/buying/returns/new?po=${PO_212}&kind=short`);
  });

  it("finance gets the 'Ask for a credit note' link on the order too (return.raise)", async () => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, "usr-farah");
    await screen.findByText("120 m did not arrive");
    expect(screen.getByRole("link", { name: "Ask for a credit note" })).toBeInTheDocument();
  });

  it.each(["usr-kabir", "usr-meera", "usr-anil"])("%s (designer, qc, auditor: no return.raise) gets no 'Ask for a credit note' link or button", async (id) => {
    renderAs(<PurchaseOrderDetail id={PO_212} />, id);
    await screen.findByText("120 m did not arrive");
    expect(screen.queryByRole("link", { name: "Ask for a credit note" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ask for a credit note" })).toBeNull();
  });
});
