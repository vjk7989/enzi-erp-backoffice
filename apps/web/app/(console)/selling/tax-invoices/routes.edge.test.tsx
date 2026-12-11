// S3.2.6 edge cases: the thin route files for the register, invoice view, print and credit-note view.
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { issueCreditNote, issueTaxInvoice, type InvoiceSource } from "@/src/modules/selling/tax-invoices/data";
import CreditNotePrintPage from "../credit-notes/print/page";
import CreditNoteViewPage from "../credit-notes/view/page";
import RegisterPage from "./page";
import PrintPage from "./print/page";
import ViewPage from "./view/page";

const state = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(state.query),
}));

const base: InvoiceSource = {
  series: "W",
  locationId: "loc-bhiwandi",
  date: "2026-12-11",
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "MH",
  lines: [{ skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 1, unitPrice: 1050 }],
  refType: "sales-order",
  refId: "o1",
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]"); // S3.3.5 seeds till invoices; these tests start from an empty register
  localStorage.setItem("enzi:v1:credit-notes", "[]"); // S3.4.1 seeds a credit note; the same
  state.query = "";
});

describe("selling tax-invoice routes", () => {
  it("the register page renders the list (empty register: empty state)", async () => {
    renderAs(<RegisterPage />);
    expect(await screen.findByText("No tax invoices yet.")).toBeInTheDocument();
  });

  it.each([
    ["view", ViewPage],
    ["print", PrintPage],
    ["credit-note view", CreditNoteViewPage],
    ["credit-note print", CreditNotePrintPage],
  ] as const)("%s without ?id= says no record was chosen", async (_, Page) => {
    renderAs(<Page />);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
  });

  it("view and print read ?id=", async () => {
    const inv = await issueTaxInvoice(base);
    state.query = `id=${inv.id}`;
    const v = renderAs(<ViewPage />);
    expect(await screen.findByText("MH-W-2627-000001")).toBeInTheDocument();
    v.unmount();
    renderAs(<PrintPage />);
    expect(await screen.findByText("Reverse charge: No")).toBeInTheDocument();
  });

  it("the credit-note view route shows the credit note, not an invoice", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    state.query = `id=${cn.id}`;
    renderAs(<CreditNoteViewPage />);
    expect(await screen.findByText("MH-CN-2627-00001")).toBeInTheDocument();
    expect(screen.getByText("Credit note")).toBeInTheDocument();
  });

  it("the credit-note print route prints the credit note citing its invoice", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    state.query = `id=${cn.id}`;
    renderAs(<CreditNotePrintPage />);
    expect(await screen.findByText("MH-CN-2627-00001")).toBeInTheDocument();
    expect(screen.getByText(/Against invoice/)).toHaveTextContent("MH-W-2627-000001");
  });

  it("the invoice view route with a credit-note id is not found", async () => {
    const cn = await issueCreditNote(await issueTaxInvoice(base), base.lines, "2026-12-12");
    state.query = `id=${cn.id}`;
    renderAs(<ViewPage />);
    expect(await screen.findByText("We can't find that tax invoice.")).toBeInTheDocument();
  });
});
