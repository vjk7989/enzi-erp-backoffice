import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAs } from "@/src/modules/buying/purchase-orders/test-utils";
import { issueCreditNote, issueTaxInvoice, type InvoiceSource } from "./data";
import { TaxInvoiceList } from "./tax-invoice-list";
import { TaxInvoicePrint } from "./tax-invoice-print";
import { TaxInvoiceView } from "./tax-invoice-view";

// These tests start from an empty register; the shipped-order invoices live in the seed (S3.3.4).
vi.mock("@/src/data/seed/selling/tax-invoices-web.json", () => ({ default: [] }));
vi.mock("@/src/data/seed/selling/credit-notes.json", () => ({ default: [] }));

const push = vi.fn();
const replace = vi.fn();
let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(search),
}));

const base: InvoiceSource = {
  series: "W",
  locationId: "loc-bhiwandi",
  date: "2026-12-11",
  recipient: { name: "Asha Rao", address: "12 MG Road, Pune" },
  placeOfSupplyState: "DL",
  lines: [{ skuId: "sku-1", hsn: "6109", description: "Pace Tee M", qty: 2, unitPrice: 1050 }],
  refType: "sales-order",
  refId: "o1",
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("enzi:v1:tax-invoices", "[]"); // the till invoices are seeded; these tests start from an empty register
  push.mockClear();
  replace.mockClear();
  search = "";
});

describe("register", () => {
  it("shows a clean empty state with empty seeds", async () => {
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("No tax invoices yet.")).toBeInTheDocument();
  });

  it("lists web invoices with split columns and filters by registration", async () => {
    await issueTaxInvoice(base);
    await issueTaxInvoice({ ...base, refId: "t1", series: "KM", locationId: "loc-store-khan" });
    const view = renderAs(<TaxInvoiceList />);
    const row = (await screen.findByText("MH-W-2627-000001")).closest("tr")!;
    expect(row).toHaveTextContent("Asha Rao");
    expect(row).toHaveTextContent("Delhi (07)");
    expect(row).toHaveTextContent("₹100.00");
    expect(row).toHaveTextContent("₹2,100.00");
    expect(screen.queryByText("DL-KM-2627-00001")).toBeNull();
    fireEvent.click(row);
    expect(push).toHaveBeenCalledWith(expect.stringContaining("/selling/tax-invoices/view?id=tin-"));
    view.unmount();
    search = "reg=07AAEZD1234A1Z6";
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText(/Nothing matches/)).toBeInTheDocument();
    expect(screen.queryByText("MH-W-2627-000001")).toBeNull();
  });

  it("shows credit notes under their chip", async () => {
    const inv = await issueTaxInvoice(base);
    await issueCreditNote(inv, base.lines.map((l) => ({ ...l, qty: 1 })), "2026-12-12");
    search = "chip=credit-notes";
    renderAs(<TaxInvoiceList />);
    expect(await screen.findByText("MH-CN-2627-00001")).toBeInTheDocument();
    expect(screen.queryByText("MH-W-2627-000001")).toBeNull();
  });
});

describe("view and print", () => {
  it("prints the Rule 46 fields", async () => {
    const inv = await issueTaxInvoice(base);
    renderAs(<TaxInvoicePrint id={inv.id} />);
    expect(await screen.findByText("MH-W-2627-000001")).toBeInTheDocument();
    for (const t of ["ENZI Apparel Pvt Ltd (demo)", "27AAEZD1234A1Z5", "Asha Rao", "Delhi (07)", "6109", "Reverse charge: No", "Tax invoice (demo – adviser confirms)", "Authorised signatory", "Print or save as PDF", "₹2,100.00", "5%"]) {
      expect(screen.getAllByText(new RegExp(t.replace(/[()]/g, "\\$&"))).length).toBeGreaterThan(0);
    }
  });

  it("views a credit note naming its original", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines, "2026-12-12");
    renderAs(<TaxInvoiceView id={cn.id} credit />);
    expect(await screen.findByText("MH-CN-2627-00001")).toBeInTheDocument();
    expect(screen.getByText("MH-W-2627-000001")).toBeInTheDocument();
  });

  it("prints a credit note with its original invoice, and the view links to it", async () => {
    const inv = await issueTaxInvoice(base);
    const cn = await issueCreditNote(inv, base.lines.map((l) => ({ ...l, qty: 1 })), "2026-12-12");
    const view = renderAs(<TaxInvoiceView id={cn.id} credit />);
    expect((await screen.findByRole("link", { name: "Print" })).getAttribute("href")).toBe(`/selling/credit-notes/print?id=${cn.id}`);
    view.unmount();
    renderAs(<TaxInvoicePrint id={cn.id} credit />);
    expect(await screen.findByText("MH-CN-2627-00001")).toBeInTheDocument();
    expect(screen.getByText(/Credit note \(demo/)).toBeInTheDocument();
    expect(screen.getByText("MH-W-2627-000001")).toBeInTheDocument();
    expect(screen.getByText(/Reverse charge: No/)).toBeInTheDocument();
    expect(screen.getByText("Authorised signatory")).toBeInTheDocument();
  });

  it("says so for an unknown id", async () => {
    renderAs(<TaxInvoicePrint id="nope" />);
    expect(await screen.findByText("We can't find that tax invoice.")).toBeInTheDocument();
    renderAs(<TaxInvoiceView id="nope" />);
    expect(await screen.findAllByText(/can't find that tax invoice/)).not.toHaveLength(0);
  });
});
