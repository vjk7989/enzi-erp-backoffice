import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "../purchase-orders/test-utils";
import { InvoiceDetail } from "../invoices/invoice-detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
beforeEach(() => localStorage.clear());

describe("attachments on an invoice", () => {
  it("shows the block with add for a finance user and the list only for a designer", async () => {
    const first = renderAs(<InvoiceDetail id="inv-000001" />);
    expect(await screen.findByLabelText("Add a file")).toBeInTheDocument();
    first.unmount();
    localStorage.clear();
    renderAs(<InvoiceDetail id="inv-000001" />, "usr-kabir");
    expect(await screen.findByLabelText("Attachments")).toBeInTheDocument();
    expect(screen.queryByLabelText("Add a file")).not.toBeInTheDocument();
  });
});
