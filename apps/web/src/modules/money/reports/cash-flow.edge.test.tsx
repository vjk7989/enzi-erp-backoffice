// E22.3 edges (AC 2-4): the tab, one table with the sections, "Does not tie" only on a non-zero difference,
// no period gives dashes and no CSV, CSV name and header per company, and companies kept apart.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Journal, JournalLine } from "@enzi/domain/finance/journal";

import { journalRepo } from "../data";
import { CashFlowReport } from "./cash-flow";
import { MoneyReports } from "./page";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/money/reports"), useRouter: () => nav.router, useSearchParams: () => nav.params }));

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

// Lets one test force a difference without building lopsided books.
const forced = vi.hoisted(() => ({ difference: null as number | null }));
vi.mock("@enzi/domain/finance/cash-flow", async (importOriginal) => {
  const real = await importOriginal<typeof import("@enzi/domain/finance/cash-flow")>();
  return {
    ...real,
    cashFlow: (...args: Parameters<typeof real.cashFlow>) => {
      const got = real.cashFlow(...args);
      return forced.difference === null ? got : { ...got, difference: forced.difference };
    },
  };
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

const amountOf = (line: string) =>
  within(screen.getByRole("table", { name: "Cash flow" })).getByRole("cell", { name: line }).closest("tr")!.lastElementChild!.textContent;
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
  render(<CashFlowReport />, { wrapper: AppProviders });
  return screen.findByLabelText("Cash flow SG");
};
const LINES = [
  "Result",
  "Receivables",
  "Inventory",
  "Other current assets",
  "Payables",
  "Tax",
  "Other current liabilities",
  "Unclassified",
  "Operating cash flow",
  "Fixed assets",
  "Investing cash flow",
  "Long-term liabilities",
  "Equity",
  "Financing cash flow",
  "Net change",
  "Opening cash",
  "Closing cash",
  "Difference",
];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  forced.difference = null;
  nav.params = new URLSearchParams();
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00+05:30"), shouldAdvanceTime: true });
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("Cash flow tab", () => {
  it("is listed after Compare periods and opens the report", async () => {
    nav.params = new URLSearchParams("report=cash-flow");
    render(<MoneyReports />, { wrapper: AppProviders });
    const tabs = within(screen.getByRole("navigation", { name: "Report" })).getAllByRole("link").map((a) => a.textContent);
    expect(tabs.slice(tabs.indexOf("Compare periods"), tabs.indexOf("Compare periods") + 2)).toEqual(["Compare periods", "Cash flow"]);
    expect(screen.getByRole("link", { name: "Cash flow" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByLabelText("Cash flow SG")).toBeInTheDocument();
  });
});

describe("Cash flow screen (AC 2, 3)", () => {
  it("empty books: one table with every section line at 0.00, no -0.00, and no pill", async () => {
    await show();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    for (const line of LINES) expect(amountOf(line)).toBe("0.00");
    for (const section of ["Operating", "Investing", "Financing", "Cash"]) expect(screen.getByRole("cell", { name: section })).toBeInTheDocument();
    expect(screen.queryByText("Does not tie")).not.toBeInTheDocument();
  });

  it("a non-zero difference shows the red Does not tie pill", async () => {
    forced.difference = 1;
    await show();
    expect(await screen.findByText("Does not tie")).toBeInTheDocument();
    expect(amountOf("Difference")).toBe("0.01");
  });

  it("a negative difference also shows the pill", async () => {
    forced.difference = -250;
    await show();
    expect(await screen.findByText("Does not tie")).toBeInTheDocument();
  });

  it("no period covering today: dashes, No period, no pill, CSV disabled", async () => {
    vi.setSystemTime(new Date("2035-06-15T10:00:00+05:30"));
    forced.difference = 5; // must not matter: there is no flow without a range
    await show();
    expect(screen.getByText("No period", { selector: "p" })).toBeInTheDocument();
    for (const line of LINES) expect(amountOf(line)).toBe("–");
    expect(screen.queryByText("Does not tie")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
  });

  it("India shows India's journals only; Singapore's sale does not leak in", async () => {
    await save(sale("co-in", "2026-12-05", 15000), sale("co-sg", "2026-12-05", 99900));
    await show();
    expect(amountOf("Operating cash flow")).toBe("999.00");
    await choose("Company", /^(ENZI India|IN)$/);
    await screen.findByLabelText("Cash flow IN");
    await waitFor(() => expect(amountOf("Operating cash flow")).toBe("150.00"));
    expect(amountOf("Closing cash")).toBe("150.00");
    expect(amountOf("Difference")).toBe("0.00");
  });

  it("a till (clearing account) sale counts as cash and ties", async () => {
    await save(je("co-sg", "2026-12-05", [L("1120", 4000, 0), L("4000", 0, 4000)]));
    await show();
    expect(amountOf("Closing cash")).toBe("40.00");
    expect(amountOf("Difference")).toBe("0.00");
    expect(screen.queryByText("Does not tie")).not.toBeInTheDocument();
  });
});

describe("Cash flow CSV (AC 4)", () => {
  it("India: IN-cash-flow-<from>-<to>.csv, header with the range label, one row per line", async () => {
    await save(sale("co-in", "2026-12-05", 15000));
    await show();
    await choose("Company", /^(ENZI India|IN)$/);
    await screen.findByLabelText("Cash flow IN");
    const { name, lines } = await download();
    expect(name).toBe("IN-cash-flow-2026-12-01-2026-12-31.csv");
    expect(lines[0]).toBe("Section,Line,2026-12");
    expect(lines).toContain("Operating,Result,150");
    expect(lines).toContain("Cash,Difference,0");
    expect(lines).toHaveLength(1 + LINES.length);
  });

  it("Basis Quarter widens the range in the file name (Q3 FY 2627)", async () => {
    await show();
    await choose("Basis", "Quarter");
    const { name, lines } = await download();
    expect(name).toBe("SG-cash-flow-2026-10-01-2026-12-31.csv");
    expect(lines[0]).toBe("Section,Line,Q3 FY 2627");
  });

  it("a picked earlier period sets the file name (2026-04)", async () => {
    await show();
    await choose("Period", "2026-04");
    const { name } = await download();
    expect(name).toBe("SG-cash-flow-2026-04-01-2026-04-30.csv");
  });
});
