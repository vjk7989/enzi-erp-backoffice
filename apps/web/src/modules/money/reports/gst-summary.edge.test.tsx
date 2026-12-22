// E22.4 edges (AC 1-5): the tab, rows by GSTIN/rate/HSN with a credit note, the totals footer, the GSTIN filter (the check stays
// all-GSTIN), the ledger check from co-in journals only, inclusive dates, empty range, the portal sentence and the CSV.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal, JournalLine } from "@enzi/domain/finance/journal";

import { journalRepo } from "../data";
import { GstSummaryReport } from "./gst-summary";
import { MoneyReports } from "./page";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/money/reports"), useRouter: () => nav.router, useSearchParams: () => nav.params }));

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

const MH = "27AAEZD1234A1Z5";
const DL = "07AAEZD1234A1Z6";
const docs = vi.hoisted(() => ({ invoices: [] as unknown[], notes: [] as unknown[] }));
vi.mock("../../selling/tax-invoices/data", () => ({
  useTaxInvoices: () => ({ data: docs.invoices, isPending: false, isError: false }),
  useCreditNotes: () => ({ data: docs.notes, isPending: false, isError: false }),
}));

const line = (hsn: string, rate: number, qty: number, taxable: number, cgst: number, sgst: number, igst: number) => ({
  description: "x",
  hsn,
  qty,
  rate,
  taxable,
  cgst,
  sgst,
  igst,
  total: taxable + cgst + sgst + igst,
});
const doc = (date: string, supplierGstin: string, lines: ReturnType<typeof line>[]) => ({ date, supplierGstin, lines });

const L = (account: string, debit: number, credit: number): JournalLine => ({ account, debit, credit });
let seq = 0;
const je = (companyId: string, date: string, lines: JournalLine[]): Journal => ({
  number: `JE-${companyId === "co-in" ? "IN" : "SG"}-2627-${String(++seq).padStart(6, "0")}`,
  companyId,
  date,
  periodId: "p",
  source: "manual",
  memo: "m",
  lines,
  by: "usr-farah",
  at: `${date}T05:00:00.000Z`,
});
const save = async (...js: Journal[]) => {
  for (const x of js) await journalRepo.create(x);
};

const TABLE = "GST by rate and HSN";
const rowsOf = () =>
  within(screen.getByRole("table", { name: TABLE }))
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).getAllByRole("cell").map((c) => c.textContent));
const figure = (label: string) => within(screen.getByLabelText("GST check")).getByText(label).nextElementSibling?.textContent;
const show = async () => {
  render(<GstSummaryReport />, { wrapper: AppProviders });
  await screen.findByLabelText("GST check");
};
const PORTAL = "Prepared from ENZI records. File GSTR-1 and GSTR-3B on the portal.";
const EMPTY = "No tax invoices or credit notes in this range.";

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  nav.params = new URLSearchParams();
  // December: MH 5%/6109 CGST+SGST and 18%/6203 (credit-noted), DL 5%/6109 IGST on the last day; one day either side is outside.
  docs.invoices = [
    doc("2026-12-01", MH, [line("6109", 5, 2, 1000, 25, 25, 0), line("6203", 18, 1, 500, 45, 45, 0)]),
    doc("2026-12-31", DL, [line("6109", 5, 1, 200, 0, 0, 10)]),
    doc("2026-11-30", MH, [line("6109", 5, 9, 9000, 225, 225, 0)]),
    doc("2027-01-01", DL, [line("6109", 5, 9, 9000, 0, 0, 450)]),
  ];
  docs.notes = [doc("2026-12-10", MH, [line("6203", 18, 1, 100, 9, 9, 0)])];
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00+05:30"), shouldAdvanceTime: true });
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("GST summary tab (AC 3)", () => {
  it("is the last report tab, marked current, and shows the report", async () => {
    nav.params = new URLSearchParams("report=gst");
    render(<MoneyReports />, { wrapper: AppProviders });
    const tabs = within(screen.getByRole("navigation", { name: "Report" })).getAllByRole("link").map((a) => a.textContent);
    expect(tabs.at(-1)).toBe("GST summary");
    expect(screen.getByRole("link", { name: "GST summary" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("table", { name: TABLE })).toBeInTheDocument();
  });
});

describe("GST summary screen", () => {
  it("rows sorted GSTIN -> rate -> HSN, boundary days in, credit note nets its own row, totals footer (AC 1, 3)", async () => {
    await show();
    expect(rowsOf()).toEqual([
      [DL, "5", "6109", "1", "₹200.00", "₹0.00", "₹0.00", "₹10.00", "₹210.00"],
      [MH, "5", "6109", "2", "₹1,000.00", "₹25.00", "₹25.00", "₹0.00", "₹1,050.00"],
      [MH, "18", "6203", "0", "₹400.00", "₹36.00", "₹36.00", "₹0.00", "₹472.00"],
      ["Total", "", "", "3", "₹1,600.00", "₹61.00", "₹61.00", "₹10.00", "₹1,732.00"],
    ]);
    expect(screen.getByText(PORTAL)).toBeInTheDocument();
  });

  it("the check uses co-in journals in range only: documents vs 2200+2210+2220, difference, input 1400+1410, net payable (AC 2)", async () => {
    await save(
      je("co-in", "2026-12-05", [L("1100", 13000, 0), L("2200", 0, 6100), L("2210", 0, 6100), L("2220", 0, 800)]),
      je("co-in", "2026-12-06", [L("1400", 2000, 0), L("1410", 1000, 0), L("1100", 0, 3000)]),
      je("co-in", "2026-11-30", [L("1100", 99900, 0), L("2200", 0, 99900)]),
      je("co-sg", "2026-12-05", [L("1100", 50000, 0), L("2200", 0, 50000)]),
    );
    await show();
    await waitFor(() => expect(figure("Output tax in ledger")).toBe("₹130.00"));
    expect(figure("Output tax from documents")).toBe("₹132.00");
    expect(figure("Difference")).toBe("₹2.00");
    expect(figure("Input tax in ledger")).toBe("₹30.00");
    expect(figure("Net payable (indicative)")).toBe("₹100.00");
  });

  it("the GSTIN filter keeps only that GSTIN in the table and CSV, and the check still covers all GSTINs (AC 1, 3)", async () => {
    await show();
    const filter = screen.getByRole("combobox", { name: "GSTIN" });
    expect(filter).toHaveTextContent("All GSTINs");
    fireEvent.click(filter);
    fireEvent.click(await screen.findByRole("option", { name: `DL ${DL}` }));
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    expect(rowsOf()).toEqual([
      [DL, "5", "6109", "1", "₹200.00", "₹0.00", "₹0.00", "₹10.00", "₹210.00"],
      ["Total", "", "", "1", "₹200.00", "₹0.00", "₹0.00", "₹10.00", "₹210.00"],
    ]);
    expect(figure("Output tax from documents")).toBe("₹132.00");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads[0]!.text.split("\r\n")).toEqual(["GSTIN,Rate %,HSN,Qty,Taxable,CGST,SGST,IGST,Total", `${DL},5,6109,1,200,0,0,10,210`]);
  });

  it("CSV is named GST-<from>-<to>.csv with the header and every row, net of credit notes (AC 4)", async () => {
    await show();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads).toHaveLength(1);
    expect(csv.downloads[0]!.name).toBe("GST-2026-12-01-2026-12-31.csv");
    expect(csv.downloads[0]!.text.split("\r\n")).toEqual([
      "GSTIN,Rate %,HSN,Qty,Taxable,CGST,SGST,IGST,Total",
      `${DL},5,6109,1,200,0,0,10,210`,
      `${MH},5,6109,2,1000,25,25,0,1050`,
      `${MH},18,6203,0,400,36,36,0,472`,
    ]);
  });

  it("a one-day range on the last day keeps that day and names the CSV after it (AC 1, 4)", async () => {
    await show();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-31" } });
    expect(rowsOf()).toEqual([
      [DL, "5", "6109", "1", "₹200.00", "₹0.00", "₹0.00", "₹10.00", "₹210.00"],
      ["Total", "", "", "1", "₹200.00", "₹0.00", "₹0.00", "₹10.00", "₹210.00"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads[0]!.name).toBe("GST-2026-12-31-2026-12-31.csv");
  });

  it("an empty range shows the message, no table, a disabled download, and still the portal sentence (AC 3, 5)", async () => {
    docs.invoices = [];
    docs.notes = [];
    await show();
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: TABLE })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
    expect(screen.getByText(PORTAL)).toBeInTheDocument();
    expect(figure("Output tax from documents")).toBe("₹0.00");
    expect(csv.downloads).toEqual([]);
  });

  it("defaults to the current month, including a leap February (AC 3)", async () => {
    vi.setSystemTime(new Date("2028-02-15T10:00:00+05:30"));
    await show();
    expect(screen.getByLabelText("From")).toHaveValue("2028-02-01");
    expect(screen.getByLabelText("To")).toHaveValue("2028-02-29");
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
  });
});
