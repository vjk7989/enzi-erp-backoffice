import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal } from "@enzi/domain/finance/journal";

import { journalRepo } from "../data";
import { PnlReport } from "./pnl";
import { StorePnlReport } from "./store-pnl";

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

let n = 0;
const sale = (amount: number, locationId?: string, companyId = "co-in"): Journal => ({
  number: `JE-XX-2627-${String(++n).padStart(6, "0")}`,
  companyId,
  date: "2026-12-10",
  periodId: "p",
  source: "manual",
  memo: "m",
  lines: [
    { account: "1100", debit: amount, credit: 0 },
    { account: "4000", debit: 0, credit: amount, ...(locationId ? { locationId } : {}) },
  ],
  by: "usr-farah",
  at: "2026-12-10T05:00:00.000Z",
});
const show = (ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, "usr-farah");
  return render(ui, { wrapper: AppProviders });
};
const cellsOf = (card: HTMLElement, row: string) =>
  within(card).getByRole("rowheader", { name: row }).closest("tr")!.querySelectorAll("td");

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T03:30:00Z") });
});
afterEach(() => vi.useRealTimers());

describe("Store P&L", () => {
  it("shows store columns by name, Not by store and Company total; total equals the P&L report", async () => {
    await journalRepo.create(sale(10000, "loc-store-bandra"));
    await journalRepo.create(sale(5000));
    show(<StorePnlReport />);
    const card = await screen.findByLabelText("Store profit and loss");
    const heads = within(card).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual([
      "Line",
      "Bengaluru Indiranagar store",
      "Delhi Khan Market store",
      "Hyderabad Jubilee Hills store",
      "Mumbai Bandra store",
      "Not by store (website, businesses, head office)",
      "Company total",
    ]);
    expect([...cellsOf(card, "Revenue")].map((c) => c.textContent)).toEqual(["0.00", "0.00", "0.00", "100.00", "50.00", "150.00"]);
    expect(within(card).getByText(/Fiscal year .* to date · Posted up to /)).toBeInTheDocument();
    expect(within(card).getByText("ENZI Singapore has no stores, so this report covers ENZI India only.")).toBeInTheDocument();
    const total = [...cellsOf(card, "Revenue")].pop()!.textContent;

    show(<PnlReport />);
    const pnl = await screen.findByLabelText("Profit and loss IN");
    expect([...cellsOf(pnl, "Revenue")].pop()!.textContent).toBe(total);
  });

  it("empty state with no journals", async () => {
    await journalRepo.create(sale(1000, undefined, "co-sg"));
    show(<StorePnlReport />);
    expect(await screen.findByText("Nothing posted yet")).toBeInTheDocument();
  });

  it("only untagged journals put everything under Not by store", async () => {
    await journalRepo.create(sale(7000));
    show(<StorePnlReport />);
    const card = await screen.findByLabelText("Store profit and loss");
    expect([...cellsOf(card, "Revenue")].map((c) => c.textContent)).toEqual(["0.00", "0.00", "0.00", "0.00", "70.00", "70.00"]);
  });

  it("downloads the table as CSV", async () => {
    await journalRepo.create(sale(10000, "loc-store-bandra"));
    show(<StorePnlReport />);
    await screen.findByLabelText("Store profit and loss");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(csv.downloads).toHaveLength(1));
    const [file] = csv.downloads;
    expect(file!.name).toMatch(/^IN-store-pnl-/);
    expect(file!.text.split("\n")[0]).toContain("Mumbai Bandra store");
    expect(file!.text).toContain("Revenue");
  });

  it("switching the period to one month changes the period text and the Company total", async () => {
    await journalRepo.create(sale(10000, "loc-store-bandra"));
    await journalRepo.create({ ...sale(3000), date: "2026-11-05" });
    show(<StorePnlReport />);
    const card = await screen.findByLabelText("Store profit and loss");
    expect([...cellsOf(card, "Revenue")].pop()!.textContent).toBe("130.00");
    fireEvent.click(await screen.findByRole("combobox", { name: "Period" }));
    fireEvent.click(await screen.findByRole("option", { name: "2026-11" }));
    await waitFor(() => expect(within(card).getByText(/^2026-11 · Posted up to /)).toBeInTheDocument());
    expect([...cellsOf(card, "Revenue")].pop()!.textContent).toBe("30.00");
  });
});
