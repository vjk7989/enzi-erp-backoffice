// E8.7 edges: store columns + "Not by store" add up to "Company total" on every row, the total equals the P&L report on
// every row, D7 columns (active stores by name, inactive store folded to "Not by store", store with no status kept),
// period boundaries, SG left out, CSV shape, loading without a zero flash, empty state, who sees it, the deep link.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";

import type { Journal, JournalLine } from "@enzi/domain/finance/journal";

import { locationRepo } from "../../buying/masters";
import { journalRepo } from "../data";
import { MoneyReports } from "./page";
import { PnlReport } from "./pnl";
import { StorePnlReport } from "./store-pnl";

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/money/reports"), useRouter: () => nav.router, useSearchParams: () => nav.params }));

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

// Seams for "still loading": the real hooks always run; when a flag is set the caller sees a pending query.
const ctl = vi.hoisted(() => ({ chartPending: false, journalsPending: false }));
vi.mock("../chart/data", async (importOriginal) => {
  const real = await importOriginal<typeof import("../chart/data")>();
  const { chartFrom: from } = await import("@enzi/domain/finance/chart");
  return {
    ...real,
    useChart: () => {
      const r = real.useChart();
      return ctl.chartPending ? { chart: from([]), records: [], isPending: true, isError: false } : r;
    },
  };
});
vi.mock("../data", async (importOriginal) => {
  const real = await importOriginal<typeof import("../data")>();
  return {
    ...real,
    journalHooks: {
      ...real.journalHooks,
      useList: (q: Parameters<typeof real.journalHooks.useList>[0]) => {
        const r = real.journalHooks.useList(q);
        return ctl.journalsPending ? { ...r, data: undefined, isPending: true, isError: false, isSuccess: false } : r;
      },
    },
  };
});

const L = (account: string, debit: number, credit: number, locationId?: string): JournalLine => ({ account, debit, credit, ...(locationId ? { locationId } : {}) });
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
const sale = (date: string, amount: number, locationId?: string, companyId = "co-in") => je(companyId, date, [L("1100", amount, 0), L("4000", 0, amount, locationId)]);
const save = async (...js: Journal[]) => {
  for (const x of js) await journalRepo.create(x);
};

const show = (ui: ReactElement, userId = "usr-farah") => {
  localStorage.setItem(SESSION_KEY, userId);
  return render(ui, { wrapper: AppProviders });
};
const storeCard = () => screen.findByLabelText("Store profit and loss");
const heads = (card: HTMLElement) => within(card).getAllByRole("columnheader").map((h) => h.textContent);
const cells = (card: HTMLElement, line: string) =>
  within(within(card).getByRole("rowheader", { name: line }).closest("tr")!)
    .getAllByRole("cell")
    .map((c) => c.textContent ?? "");
const minor = (s: string) => {
  expect(s).toMatch(/^-?\d+\.\d{2}$/);
  return Number(s.replace(".", ""));
};
/** One CSV line into cells, honouring double quotes. */
const splitCsv = (line: string) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].slice(0, -1).map((m) => m[1]!.replace(/^"|"$/g, "").replace(/""/g, '"'));
const pickPeriod = async (name: string) => {
  fireEvent.click(await screen.findByRole("combobox", { name: "Period" }));
  fireEvent.click(await screen.findByRole("option", { name }));
};

const ROWS = ["Revenue", "Cost of goods sold", "Gross margin", "Margin %", "Purchase price variance", "Expenses", "Exchange, net", "Other income", "Result"];
const ADDITIVE = ROWS.filter((r) => r !== "Margin %");
const STORES = ["Bengaluru Indiranagar store", "Delhi Khan Market store", "Hyderabad Jubilee Hills store", "Mumbai Bandra store"];
const NONE = "Not by store (website, businesses, head office)";
const TOTAL = "Company total";

// A December mix touching every P&L row: one sale split across two stores, COGS across two stores, an untagged online
// sale, a tagged return, untagged PPV, a founder expense on 6310 tagged to Khan Market, FX both ways, tagged other income.
const MIX = [
  je("co-in", "2026-12-02", [L("1100", 30000, 0), L("4000", 0, 10000, "loc-store-bandra"), L("4000", 0, 20000, "loc-store-khan")]),
  je("co-in", "2026-12-03", [L("5000", 4000, 0, "loc-store-bandra"), L("5000", 3000, 0, "loc-store-jubilee"), L("1300", 0, 7000)]),
  je("co-in", "2026-12-04", [L("1100", 9000, 0), L("4010", 0, 9000)]),
  je("co-in", "2026-12-05", [L("4050", 1500, 0, "loc-store-khan"), L("1100", 0, 1500)]),
  je("co-in", "2026-12-06", [L("5100", 700, 0), L("1300", 0, 700)]),
  je("co-in", "2026-12-07", [L("6310", 5000, 0, "loc-store-khan"), L("1100", 0, 5000)]),
  je("co-in", "2026-12-08", [L("1100", 250, 0), L("4900", 0, 250)]),
  je("co-in", "2026-12-08", [L("6900", 100, 0, "loc-store-bandra"), L("1100", 0, 100)]),
  je("co-in", "2026-12-09", [L("1100", 400, 0), L("4200", 0, 400, "loc-store-jubilee")]),
];

const expectColumnsAddUp = (card: HTMLElement) => {
  for (const row of ADDITIVE) {
    const values = cells(card, row).map(minor);
    const total = values.pop()!;
    expect(values.reduce((a, b) => a + b, 0), row).toBe(total);
  }
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  localStorage.clear();
  resetAll();
  csv.downloads = [];
  ctl.chartPending = false;
  ctl.journalsPending = false;
  nav.params = new URLSearchParams();
  vi.mocked(usePathname).mockReturnValue("/money/reports");
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-11T03:30:00Z") }); // 09:00 IST, 11 Dec; FY 2026 from 1 Apr
});
afterEach(() => vi.useRealTimers());

describe("columns add up to Company total (AC 2, ADR-068)", () => {
  it("every additive row: stores + Not by store = Company total, with exact per-store figures", async () => {
    await save(...MIX);
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(heads(card)).toEqual(["Line", ...STORES, NONE, TOTAL]);
    expect(within(card).getAllByRole("rowheader").map((r) => r.textContent)).toEqual(ROWS);
    expectColumnsAddUp(card);
    //                                         Indira   Khan     Jubilee  Bandra   None     Total
    expect(cells(card, "Revenue")).toEqual(["0.00", "185.00", "0.00", "100.00", "90.00", "375.00"]);
    expect(cells(card, "Cost of goods sold")).toEqual(["0.00", "0.00", "30.00", "40.00", "0.00", "70.00"]);
    expect(cells(card, "Purchase price variance")).toEqual(["0.00", "0.00", "0.00", "0.00", "7.00", "7.00"]);
    expect(cells(card, "Expenses")).toEqual(["0.00", "50.00", "0.00", "0.00", "0.00", "50.00"]);
    expect(cells(card, "Exchange, net")).toEqual(["0.00", "0.00", "0.00", "-1.00", "2.50", "1.50"]);
    expect(cells(card, "Other income")).toEqual(["0.00", "0.00", "4.00", "0.00", "0.00", "4.00"]);
    // A store with no revenue shows a dash for margin, never NaN or Infinity.
    expect(cells(card, "Margin %")[0]).toBe("–");
    expect(card.textContent).not.toMatch(/NaN|Infinity|undefined|null|-0\.00/);
  });

  it("a tag on a non-store location (warehouse) lands in Not by store, so the columns still add up", async () => {
    await save(sale("2026-12-05", 4200, "loc-bhiwandi"), sale("2026-12-05", 1000, "loc-store-indira"));
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(heads(card)).toEqual(["Line", ...STORES, NONE, TOTAL]);
    expect(cells(card, "Revenue")).toEqual(["10.00", "0.00", "0.00", "0.00", "42.00", "52.00"]);
    expectColumnsAddUp(card);
  });
});

describe("Company total equals the P&L report on every row (AC 2)", () => {
  const pnlColumn = async (index: number) => {
    const pnl = await screen.findByLabelText("Profit and loss IN");
    return ROWS.map((r) => cells(pnl, r)[index]);
  };
  const storeTotals = (card: HTMLElement) => ROWS.map((r) => cells(card, r).at(-1));

  it("fiscal year to date (default) = P&L 'Fiscal year to date', including rows other than Revenue", async () => {
    await save(...MIX, sale("2026-04-01", 800, "loc-store-bandra"), sale("2026-03-31", 50, "loc-store-bandra"));
    const { unmount } = show(<StorePnlReport />);
    const totals = storeTotals(await storeCard());
    unmount();
    show(<PnlReport />);
    expect(totals).toEqual(await pnlColumn(2));
  });

  it("a single month = the P&L 'This month' and 'Last month' columns", async () => {
    await save(...MIX, je("co-in", "2026-11-20", [L("6310", 2500, 0, "loc-store-khan"), L("1100", 0, 2500)]), sale("2026-11-30", 3000));
    const { unmount } = show(<StorePnlReport />);
    const card = await storeCard();
    await pickPeriod("2026-12");
    await waitFor(() => expect(within(card).getByText(/^2026-12 · Posted up to /)).toBeInTheDocument());
    const dec = storeTotals(card);
    await pickPeriod("2026-11");
    await waitFor(() => expect(within(card).getByText(/^2026-11 · Posted up to /)).toBeInTheDocument());
    const nov = storeTotals(card);
    expectColumnsAddUp(card);
    unmount();
    show(<PnlReport />);
    expect(dec).toEqual(await pnlColumn(0));
    expect(nov).toEqual(await pnlColumn(1));
  });
});

describe("columns (D7)", () => {
  it("a store with no activity shows zeros on every row and a dash for margin", async () => {
    await save(sale("2026-12-05", 1000, "loc-store-bandra"));
    show(<StorePnlReport />);
    const card = await storeCard();
    for (const row of ROWS) {
      const c = cells(card, row);
      expect(c).toHaveLength(STORES.length + 2);
      expect(c[0]).toBe(row === "Margin %" ? "–" : "0.00");
    }
  });

  it("an inactive store has no column, and its old tagged lines go to Not by store", async () => {
    await save(sale("2026-12-05", 10000, "loc-store-bandra"), sale("2026-12-05", 2000, "loc-store-khan"), sale("2026-12-06", 500));
    await locationRepo.update("loc-store-bandra", { status: "inactive" });
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(heads(card)).toEqual(["Line", "Bengaluru Indiranagar store", "Delhi Khan Market store", "Hyderabad Jubilee Hills store", NONE, TOTAL]);
    expect(cells(card, "Revenue")).toEqual(["0.00", "20.00", "0.00", "105.00", "125.00"]);
    expectColumnsAddUp(card);
  });

  it("a store with no status counts as active and sorts by name", async () => {
    const extra = await locationRepo.create({ name: "Agra Sadar store", kind: "store", country: "India" } as never);
    await save(sale("2026-12-05", 3300, extra.id));
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(heads(card)).toEqual(["Line", "Agra Sadar store", ...STORES, NONE, TOTAL]);
    expect(cells(card, "Revenue")).toEqual(["33.00", "0.00", "0.00", "0.00", "0.00", "0.00", "33.00"]);
  });
});

describe("period boundaries (AC 1)", () => {
  const EDGES = [
    sale("2026-03-31", 1, "loc-store-bandra"), // last fiscal year
    sale("2026-04-01", 10, "loc-store-bandra"), // first day of FY 2026
    sale("2026-11-30", 100, "loc-store-bandra"), // last day of November
    sale("2026-12-01", 1000, "loc-store-bandra"), // first day of December
    sale("2026-12-31", 10000, "loc-store-bandra"), // last day of December
    sale("2027-01-01", 100000, "loc-store-bandra"), // next month
  ];

  it("fiscal year to date is the default: from 1 April through the end of this month", async () => {
    await save(...EDGES);
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(screen.getByRole("combobox", { name: "Period" })).toHaveTextContent("Fiscal year to date");
    expect(within(card).getByText(/^Fiscal year 2627 to date · Posted up to /)).toBeInTheDocument();
    expect(cells(card, "Revenue").at(3)).toBe("111.10");
    expect(cells(card, "Revenue").at(-1)).toBe("111.10");
  });

  it("a month includes its first and last day and nothing either side", async () => {
    await save(...EDGES);
    show(<StorePnlReport />);
    const card = await storeCard();
    await pickPeriod("2026-12");
    await waitFor(() => expect(within(card).getByText(/^2026-12 · Posted up to /)).toBeInTheDocument());
    expect(cells(card, "Revenue").at(3)).toBe("110.00");
    await pickPeriod("2026-11");
    await waitFor(() => expect(within(card).getByText(/^2026-11 · Posted up to /)).toBeInTheDocument());
    expect(cells(card, "Revenue").at(3)).toBe("1.00");
    await pickPeriod("2026-04");
    await waitFor(() => expect(within(card).getByText(/^2026-04 · Posted up to /)).toBeInTheDocument());
    expect(cells(card, "Revenue").at(3)).toBe("0.10");
  });

  it("the Select lists the IN months plus Fiscal year to date", async () => {
    await save(sale("2026-12-05", 100));
    show(<StorePnlReport />);
    await storeCard();
    fireEvent.click(await screen.findByRole("combobox", { name: "Period" }));
    const options = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(options).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03", "Fiscal year to date"]);
  });
});

describe("SG is left out (D7)", () => {
  it("SG journals, even tagged with an IN store id, never reach any column; the note names both books", async () => {
    await save(sale("2026-12-05", 1000, "loc-store-bandra"), sale("2026-12-05", 999999, "loc-store-bandra", "co-sg"), sale("2026-12-06", 77777, undefined, "co-sg"));
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(cells(card, "Revenue")).toEqual(["0.00", "0.00", "0.00", "10.00", "0.00", "10.00"]);
    expect(within(card).getByText("ENZI Singapore has no stores, so this report covers ENZI India only.")).toBeInTheDocument();
    expect(within(card).getByText(/Store profit and loss \(INR\)/)).toBeInTheDocument();
  });
});

describe("CSV (AC 3)", () => {
  const download = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(csv.downloads.length).toBeGreaterThan(0));
    return csv.downloads[csv.downloads.length - 1]!;
  };

  it("header = the column titles, one line per row, cells equal the table, amounts plain (no thousands separator)", async () => {
    await save(...MIX, sale("2026-12-10", 123456789, "loc-store-indira"));
    show(<StorePnlReport />);
    const card = await storeCard();
    const file = await download();
    const lines = file.text.split("\r\n");
    expect(lines).toHaveLength(1 + ROWS.length);
    expect(lines[0]).toBe(["Line", ...STORES, `"${NONE}"`, TOTAL].join(","));
    expect(lines.slice(1).map((l) => splitCsv(l)[0])).toEqual(ROWS);
    expect(lines[1]).toContain(",1234567.89,");
    expect(file.text).not.toMatch(/₹|INR/);
    expect(lines[ROWS.indexOf("Margin %") + 1]).toBe(["Margin %", ...cells(card, "Margin %")].join(","));
  });

  it("amounts are plain numbers like the other report CSVs: negatives are not turned into text with a leading apostrophe", async () => {
    // Jubilee has COGS but no revenue, so its gross margin and result are negative; Bandra has an exchange loss.
    await save(...MIX);
    show(<StorePnlReport />);
    const card = await storeCard();
    expect(cells(card, "Gross margin")[2]).toBe("-30.00");
    const lines = (await download()).text.split("\r\n");
    for (const row of ADDITIVE) {
      const csvCells = splitCsv(lines[ROWS.indexOf(row) + 1]!).slice(1);
      expect(csvCells.every((c) => /^-?\d+(\.\d+)?$/.test(c)), `${row}: ${csvCells.join(",")}`).toBe(true);
      expect(csvCells.map((c) => Math.round(Number(c) * 100)), row).toEqual(cells(card, row).map(minor));
    }
  });

  it("the file name carries the period: fiscal year to date, then the picked month", async () => {
    await save(sale("2026-12-05", 100));
    show(<StorePnlReport />);
    const card = await storeCard();
    expect((await download()).name).toBe("IN-store-pnl-Fiscal-year-2627-to-date.csv");
    await pickPeriod("2026-11");
    await waitFor(() => expect(within(card).getByText(/^2026-11 · /)).toBeInTheDocument());
    expect((await download()).name).toBe("IN-store-pnl-2026-11.csv");
  });
});

describe("loading (no zero flash)", () => {
  it.each([
    ["chart", () => (ctl.chartPending = true)],
    ["journals", () => (ctl.journalsPending = true)],
  ])("while the %s is pending: a busy skeleton, no table, no zeros, no empty state", async (_what, pend) => {
    await save(sale("2026-12-05", 1000, "loc-store-bandra"));
    pend();
    const { container } = show(<StorePnlReport />);
    await waitFor(() => expect(container.querySelector("[aria-busy]")).not.toBeNull());
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/0\.00|Nothing posted yet/);
    expect(screen.queryByRole("button", { name: "Download CSV" })).not.toBeInTheDocument();
  });
});

describe("empty (AC 4)", () => {
  it("no journals at all: empty state, no table, no CSV button", async () => {
    show(<StorePnlReport />);
    expect(await screen.findByText("Nothing posted yet")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download CSV" })).not.toBeInTheDocument();
  });

  it("IN journals only outside the fiscal year: the table shows all zeros, not the empty state", async () => {
    await save(sale("2026-03-31", 1000, "loc-store-bandra"));
    show(<StorePnlReport />);
    const card = await storeCard();
    for (const row of ADDITIVE) expect(cells(card, row).every((c) => c === "0.00"), row).toBe(true);
  });
});

describe("who sees it and the deep link (AC 1)", () => {
  const page = (userId: string) => {
    nav.params = new URLSearchParams("report=store-pnl");
    return show(
      <AreaGuard>
        <MoneyReports />
      </AreaGuard>,
      userId,
    );
  };

  it("?report=store-pnl opens this report with its chip selected", async () => {
    await save(sale("2026-12-05", 1000, "loc-store-bandra"));
    page("usr-farah");
    expect(await storeCard()).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Store P&L" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Store P&L" })).toHaveAttribute("href", "/money/reports?report=store-pnl");
    expect(screen.getByRole("link", { name: "Profit and loss" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByLabelText("Profit and loss IN")).not.toBeInTheDocument();
  });

  it.each([
    ["founder", "usr-sujith"],
    ["finance", "usr-farah"],
    ["auditor (read-only)", "usr-anil"],
  ])("%s sees the same figures", async (_role, id) => {
    await save(sale("2026-12-05", 1000, "loc-store-bandra"));
    page(id);
    const card = await storeCard();
    expect(cells(card, "Revenue")).toEqual(["0.00", "0.00", "0.00", "10.00", "0.00", "10.00"]);
    expect(within(card).getByRole("button", { name: "Download CSV" })).toBeInTheDocument();
  });

  it("the designer is blocked", async () => {
    page("usr-kabir");
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Store profit and loss")).not.toBeInTheDocument();
  });
});
