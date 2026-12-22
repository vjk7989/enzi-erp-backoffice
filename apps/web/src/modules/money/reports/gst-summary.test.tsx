import { fireEvent, render, screen, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { GstSummaryReport } from "./gst-summary";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});
vi.mock("../../selling/tax-invoices/data", () => {
  const line = { description: "Shirt", hsn: "6109", qty: 2, rate: 5, taxable: 1000, cgst: 25, sgst: 25, igst: 0, total: 1050 };
  const invoices = [{ date: "2026-12-05", supplierGstin: "27AAAAA0000A1Z5", lines: [line] }];
  return {
    useTaxInvoices: () => ({ data: invoices, isPending: false, isError: false }),
    useCreditNotes: () => ({ data: [], isPending: false, isError: false }),
  };
});

beforeEach(() => {
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00+05:30"), shouldAdvanceTime: true });
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("GST summary", () => {
  it("shows this month by rate and HSN, downloads the CSV and says when a range is empty", async () => {
    render(<GstSummaryReport />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "GST by rate and HSN" });
    expect(within(table).getByRole("cell", { name: "6109" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-12-31");
    expect(screen.getByText("Prepared from ENZI records. File GSTR-1 and GSTR-3B on the portal.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads).toEqual([
      { name: "GST-2026-12-01-2026-12-31.csv", text: "GSTIN,Rate %,HSN,Qty,Taxable,CGST,SGST,IGST,Total\r\n27AAAAA0000A1Z5,5,6109,2,1000,25,25,0,1050" },
    ]);
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-06" } });
    expect(screen.getByText("No tax invoices or credit notes in this range.")).toBeInTheDocument();
  });
});
