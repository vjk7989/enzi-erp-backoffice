// E22.1 edges (AC 2-6): empty books, Basis / Period / Compare with changing the columns, the balance sheet as at the end with
// earlier activity, the CSV name and header per company, "Posted up to", the local day at midnight, and the other tabs kept.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal, JournalLine } from "@enzi/domain/finance/journal";

import { journalRepo } from "../data";
import { CompareReport } from "./compare";
import { MoneyReports } from "./page";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/money/reports"), useRouter: () => nav.router, useSearchParams: () => nav.params }));

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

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
const sale = (companyId: string, date: string, amount: number) => je(companyId, date, [L("1100", amount, 0), L("4000", 0, amount)]);
const save = async (...js: Journal[]) => {
  for (const x of js) await journalRepo.create(x);
};

const rowOf = (table: string, line: string) =>
  within(within(screen.getByRole("table", { name: table })).getByRole("cell", { name: line }).closest("tr")!)
    .getAllByRole("cell")
    .map((c) => c.textContent);
const headersOf = (table: string) =>
  within(screen.getByRole("table", { name: table }))
    .getAllByRole("columnheader")
    .map((c) => c.textContent);
const choose = async (filter: string, option: string | RegExp) => {
  fireEvent.click(screen.getByRole("combobox", { name: filter }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
const download = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
  await waitFor(() => expect(csv.downloads).toHaveLength(1));
  const { name, text } = csv.downloads[0]!;
  return { name, lines: text.split("\r\n") };
};
const show = () => {
  render(<CompareReport />, { wrapper: AppProviders });
  return screen.findByLabelText("Compare periods SG");
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  nav.params = new URLSearchParams();
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00+05:30"), shouldAdvanceTime: true });
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("Compare periods tab (AC 6)", () => {
  it("adds the tab and keeps the P&L, Store P&L, Margin, Balance sheet and Liabilities tabs", async () => {
    nav.params = new URLSearchParams("report=compare");
    render(<MoneyReports />, { wrapper: AppProviders });
    const tabs = within(screen.getByRole("navigation", { name: "Report" })).getAllByRole("link").map((a) => a.textContent);
    expect(tabs).toEqual(["Profit and loss", "Store P&L", "Margin", "Balance sheet", "Liabilities and export", "Compare periods", "Cash flow", "GST summary"]);
    expect(screen.getByRole("link", { name: "Compare periods" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByLabelText("Compare periods SG")).toBeInTheDocument();
  });
});

describe("Compare periods screen", () => {
  it("empty books: zeros, dashes for % and margin, the BS difference is 0, and nothing posted yet (AC 2, 4)", async () => {
    await show();
    expect(screen.getByText("Nothing posted yet")).toBeInTheDocument();
    expect(headersOf("Profit and loss")).toEqual(["Line", "2026-12", "2026-11", "Change", "Change %", "% of revenue"]);
    expect(headersOf("Balance sheet")).toEqual(["Line", "2026-12", "2026-11", "Change", "Change %"]);
    expect(rowOf("Profit and loss", "Revenue")).toEqual(["Revenue", "0.00", "0.00", "0.00", "–", "–"]);
    expect(rowOf("Profit and loss", "Margin %")).toEqual(["Margin %", "–", "–", "–", "–", "–"]);
    expect(rowOf("Balance sheet", "Difference")).toEqual(["Difference", "0.00", "0.00", "0.00", "–"]);
  });

  it("the balance sheet is as at the end of each range with earlier months included (AC 2)", async () => {
    await save(je("co-sg", "2026-05-01", [L("1100", 10000, 0), L("3000", 0, 10000)]), sale("co-sg", "2026-12-10", 15000));
    await show();
    expect(rowOf("Balance sheet", "Assets")).toEqual(["Assets", "250.00", "100.00", "150.00", "150.0%"]);
    expect(rowOf("Balance sheet", "Equity")).toEqual(["Equity", "100.00", "100.00", "0.00", "0.0%"]);
    expect(rowOf("Balance sheet", "Current-year result")).toEqual(["Current-year result", "150.00", "0.00", "150.00", "–"]);
    expect(rowOf("Balance sheet", "Difference")).toEqual(["Difference", "0.00", "0.00", "0.00", "–"]);
    expect(rowOf("Profit and loss", "Revenue")).toEqual(["Revenue", "150.00", "0.00", "150.00", "–", "100.0%"]);
  });

  it("Basis Quarter changes the columns and the CSV range (Q3 FY 2627 = 2026-10-01..2026-12-31) (AC 1, 3, 5)", async () => {
    await save(sale("co-sg", "2026-09-30", 2000), sale("co-sg", "2026-10-01", 3000), sale("co-sg", "2026-12-31", 1000));
    await show();
    await choose("Basis", "Quarter");
    await waitFor(() => expect(headersOf("Profit and loss")).toEqual(["Line", "Q3 FY 2627", "Q2 FY 2627", "Change", "Change %", "% of revenue"]));
    expect(headersOf("Balance sheet")).toEqual(["Line", "Q3 FY 2627", "Q2 FY 2627", "Change", "Change %"]);
    expect(rowOf("Profit and loss", "Revenue")).toEqual(["Revenue", "40.00", "20.00", "20.00", "100.0%", "100.0%"]);
    const { name, lines } = await download();
    expect(name).toBe("SG-compare-2026-10-01-2026-12-31.csv");
    expect(lines[0]).toBe("Statement,Line,Q3 FY 2627,Q2 FY 2627,Change,Change %,% of revenue");
  });

  it("Basis Fiscal year with no earlier year shows No period and dashes (AC 1, 2)", async () => {
    await save(sale("co-sg", "2026-06-10", 5000));
    await show();
    await choose("Basis", "Fiscal year");
    await waitFor(() => expect(headersOf("Profit and loss")).toEqual(["Line", "Fiscal year 2627", "No period", "Change", "Change %", "% of revenue"]));
    expect(rowOf("Profit and loss", "Revenue")).toEqual(["Revenue", "50.00", "–", "–", "–", "100.0%"]);
    expect(rowOf("Balance sheet", "Assets")).toEqual(["Assets", "50.00", "–", "–", "–"]);
  });

  it("Period April with Previous period has nothing before it in the seed; the CSV is for April (AC 1, 3, 5)", async () => {
    await show();
    await choose("Period", "2026-04");
    await waitFor(() => expect(headersOf("Balance sheet")).toEqual(["Line", "2026-04", "No period", "Change", "Change %"]));
    const { name, lines } = await download();
    expect(name).toBe("SG-compare-2026-04-01-2026-04-30.csv");
    expect(lines[0]).toBe("Statement,Line,2026-04,No period,Change,Change %,% of revenue");
  });

  it("India: CSV name IN-…, header, raw major values with blanks for null, both statements (AC 5)", async () => {
    await save(sale("co-in", "2026-12-05", 15000), sale("co-sg", "2026-12-05", 99900));
    await show();
    await choose("Company", /^(ENZI India|IN)$/);
    await screen.findByLabelText("Compare periods IN");
    const { name, lines } = await download();
    expect(name).toBe("IN-compare-2026-12-01-2026-12-31.csv");
    expect(lines[0]).toBe("Statement,Line,2026-12,2026-11,Change,Change %,% of revenue");
    expect(lines).toContain("Profit and loss,Revenue,150,0,150,,100");
    expect(lines).toContain("Profit and loss,Margin %,100,,,,");
    expect(lines).toContain("Balance sheet,Difference,0,0,0,,");
    expect(lines).toHaveLength(1 + 9 + 5);
  });

  it('"Posted up to" follows the chosen company; a company with nothing posted says so (AC 4)', async () => {
    await save(sale("co-sg", "2026-12-10", 100));
    await show();
    expect(screen.getByText(/^Posted up to /)).toBeInTheDocument();
    await choose("Company", /^(ENZI India|IN)$/);
    await screen.findByLabelText("Compare periods IN");
    expect(screen.getByText("Nothing posted yet")).toBeInTheDocument();
    expect(screen.queryByText(/^Posted up to /)).not.toBeInTheDocument();
  });

  it("the default period is the local (IST) day: 00:30 on 1 Dec is December, 23:30 on 30 Nov is November", async () => {
    vi.setSystemTime(new Date("2026-11-30T19:00:00Z"));
    const first = render(<CompareReport />, { wrapper: AppProviders });
    await screen.findByLabelText("Compare periods SG");
    expect(headersOf("Balance sheet")[1]).toBe("2026-12");
    first.unmount();
    vi.setSystemTime(new Date("2026-11-30T18:00:00Z"));
    render(<CompareReport />, { wrapper: AppProviders });
    await screen.findByLabelText("Compare periods SG");
    expect(headersOf("Balance sheet")[1]).toBe("2026-11");
  });
});
