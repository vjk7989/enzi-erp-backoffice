import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal } from "@enzi/domain/finance/journal";

import { journalRepo } from "../data";
import { CompareReport } from "./compare";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

const sale = (number: string, date: string, amount: number): Journal => ({
  number,
  companyId: "co-sg",
  date,
  periodId: "p",
  source: "manual",
  memo: "m",
  lines: [
    { account: "1100", debit: amount, credit: 0 },
    { account: "4000", debit: 0, credit: amount },
  ],
  by: "usr-farah",
  at: `${date}T05:00:00.000Z`,
});

const rowOf = (table: string, line: string) =>
  within(within(screen.getByRole("table", { name: table })).getByRole("cell", { name: line }).closest("tr")!)
    .getAllByRole("cell")
    .map((c) => c.textContent);

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00+05:30"), shouldAdvanceTime: true });
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("Compare periods", () => {
  it("compares this month with the one before and downloads the CSV", async () => {
    await journalRepo.create(sale("JE-SG-2627-000001", "2026-11-10", 10000));
    await journalRepo.create(sale("JE-SG-2627-000002", "2026-12-10", 15000));
    render(<CompareReport />, { wrapper: AppProviders });
    await screen.findByLabelText("Compare periods SG");
    expect(rowOf("Profit and loss", "Revenue")).toEqual(["Revenue", "150.00", "100.00", "50.00", "50.0%", "100.0%"]);
    expect(rowOf("Balance sheet", "Assets")).toEqual(["Assets", "250.00", "100.00", "150.00", "150.0%"]);
    expect(screen.getByText(/^Posted up to /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(csv.downloads).toHaveLength(1));
    expect(csv.downloads[0]!.name).toBe("SG-compare-2026-12-01-2026-12-31.csv");
    expect(csv.downloads[0]!.text).toContain("Profit and loss,Revenue,150,100,50,50,100");
  });

  it("shows a dash when there is no range to compare with", async () => {
    await journalRepo.create(sale("JE-SG-2627-000001", "2026-12-10", 15000));
    render(<CompareReport />, { wrapper: AppProviders });
    await screen.findByLabelText("Compare periods SG");
    fireEvent.click(screen.getByRole("combobox", { name: "Compare with" }));
    fireEvent.click(await screen.findByRole("option", { name: "Same period last year" }));
    await waitFor(() => expect(rowOf("Profit and loss", "Revenue")).toEqual(["Revenue", "150.00", "–", "–", "–", "100.0%"]));
  });
});
