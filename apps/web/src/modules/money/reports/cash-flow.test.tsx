import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal } from "@enzi/domain/finance/journal";

import { journalRepo } from "../data";
import { CashFlowReport } from "./cash-flow";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

const journal = (number: string, lines: Journal["lines"]): Journal => ({
  number,
  companyId: "co-sg",
  date: "2026-12-10",
  periodId: "p",
  source: "manual",
  memo: "m",
  lines,
  by: "usr-farah",
  at: "2026-12-10T05:00:00.000Z",
});

const amountOf = (line: string) =>
  within(screen.getByRole("table", { name: "Cash flow" })).getByRole("cell", { name: line }).closest("tr")!.lastElementChild!.textContent;

beforeEach(() => {
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00+05:30"), shouldAdvanceTime: true });
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("Cash flow", () => {
  it("shows this month's cash flow and downloads the CSV", async () => {
    await journalRepo.create(journal("JE-SG-2627-000001", [{ account: "1100", debit: 15000, credit: 0 }, { account: "4000", debit: 0, credit: 15000 }]));
    render(<CashFlowReport />, { wrapper: AppProviders });
    await screen.findByLabelText("Cash flow SG");
    expect(amountOf("Operating cash flow")).toBe("150.00");
    expect(amountOf("Closing cash")).toBe("150.00");
    expect(amountOf("Difference")).toBe("0.00");
    expect(screen.queryByText("Does not tie")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(csv.downloads).toHaveLength(1));
    expect(csv.downloads[0]!.name).toBe("SG-cash-flow-2026-12-01-2026-12-31.csv");
    expect(csv.downloads[0]!.text).toContain("Operating,Result,150");
  });

  it("flags books that do not tie", async () => {
    await journalRepo.create(journal("JE-SG-2627-000001", [{ account: "1100", debit: 100, credit: 0 }]));
    render(<CashFlowReport />, { wrapper: AppProviders });
    expect(await screen.findByText("Does not tie")).toBeInTheDocument();
  });
});
