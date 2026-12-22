// E22.2 edges: closing ties to the trial balance on the posted seed (co-in, co-sg), default dates from the fiscal year that
// holds today, an unknown code in the address, reversal + original, no "-0.00", the CSV name and header, the empty prompt,
// ErrorState, and the trial-balance code link (period scope carried, heading rows not linked).
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { chartFrom, type Account } from "@enzi/domain/finance/chart";
import { generalLedger } from "@enzi/domain/finance/general-ledger";
import { reverseJournal, trialBalance, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { journalRepo, postJournals } from "../data";
import { postNewEvents } from "../posting";
import { GeneralLedger } from "./general-ledger";
import { TrialBalance } from "./trial-balance";

const search = vi.hoisted(() => ({ q: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search.q), useRouter: () => ({ push: vi.fn() }) }));

const csv = vi.hoisted(() => ({ downloads: [] as { name: string; text: string }[] }));
vi.mock("../../buying/reports/csv", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../buying/reports/csv")>();
  return { ...real, downloadCsv: (name: string, text: string) => csv.downloads.push({ name, text }) };
});

// Seam for a load failure: the real hook runs; when the flag is set the caller sees a failed query.
const ctl = vi.hoisted(() => ({ journalsError: false }));
vi.mock("../data", async (importOriginal) => {
  const real = await importOriginal<typeof import("../data")>();
  return {
    ...real,
    journalHooks: {
      ...real.journalHooks,
      useList: (q: Parameters<typeof real.journalHooks.useList>[0]) => {
        const r = real.journalHooks.useList(q);
        return ctl.journalsError ? { ...r, data: undefined, isPending: false, isError: true, isSuccess: false } : r;
      },
    },
  };
});

// Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

const FY = { from: "2026-04-01", to: "2027-03-31" };
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" };
const draft = (companyId: string, date: string, debit: string, credit: string, amount: number, memo: string): NewJournal => ({
  companyId,
  date,
  source: "manual",
  memo,
  lines: [
    { account: debit, debit: amount, credit: 0 },
    { account: credit, debit: 0, credit: amount },
  ],
  by: "usr-farah",
  at: finance.at,
});
const post = async (...drafts: NewJournal[]) => {
  const r = await postJournals(drafts, finance);
  if (!r.ok) throw new Error(JSON.stringify(r));
};
const all = async <T,>(repo: { list: (q: { pageSize: number }) => Promise<{ items: T[] }> }) => (await repo.list({ pageSize: 10_000 })).items;
const show = (ui: ReactElement) => {
  localStorage.setItem(SESSION_KEY, "usr-farah");
  return render(ui, { wrapper: AppProviders });
};
const choose = (trigger: HTMLElement, option: string) => {
  fireEvent.keyDown(trigger, { key: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter" });
};
const balanceOf = (rowName: RegExp) => [...screen.getByRole("row", { name: rowName }).querySelectorAll("td")].at(-1)?.textContent;
const scopeOf = (href: string) => {
  const [path, query] = href.split("?");
  return { path, query: Object.fromEntries(new URLSearchParams(query)) };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  localStorage.clear();
  resetAll();
  search.q = "";
  csv.downloads = [];
  ctl.journalsError = false;
});
afterEach(() => vi.useRealTimers());

describe("closing ties to the trial balance (AC 1)", () => {
  it("for every account of co-in and co-sg after the seed events are posted", async () => {
    await postNewEvents(finance);
    await post(draft("co-sg", "2026-12-10", "1100", "3000", 5_000, "SG capital"), draft("co-sg", "2026-12-11", "6100", "1100", 120, "SG fee"));
    const journals = await all<Journal>(journalRepo);
    const chart = chartFrom(await all<Account>(accountRepo));
    for (const companyId of ["co-in", "co-sg"]) {
      const rows = trialBalance(journals, { companyId, ...FY }, chart);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        const l = generalLedger(journals, chart, { companyId, account: row.code, ...FY });
        expect([companyId, row.code, l.closing]).toEqual([companyId, row.code, row.closing]);
      }
    }
  });
});

describe("filters and table (AC 2)", () => {
  it("defaults From and To to the fiscal year that holds today when the address has no dates", async () => {
    await post(draft("co-sg", "2026-12-10", "1100", "3000", 5_000, "SG capital"));
    search.q = "account=1100";
    show(<GeneralLedger />);
    expect(await screen.findByRole("link", { name: "JE-SG-2627-000001" })).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toHaveValue(FY.from);
    expect(screen.getByLabelText("To")).toHaveValue(FY.to);
    expect(screen.getByRole("row", { name: /Opening balance/ })).toHaveTextContent(FY.from);
    expect(screen.getByRole("row", { name: /Closing balance/ })).toHaveTextContent(FY.to);
  });

  it("a company the address names that is not a book falls back to the first company", async () => {
    await post(draft("co-sg", "2026-12-10", "1100", "3000", 5_000, "SG capital"));
    search.q = "company=co-xx&account=1100";
    show(<GeneralLedger />);
    expect(await screen.findByRole("link", { name: "JE-SG-2627-000001" })).toBeInTheDocument();
    expect(balanceOf(/Closing balance/)).toBe("50.00");
  });

  it("the range ends in the address are inclusive and the day before lands in opening", async () => {
    await post(
      draft("co-sg", "2026-12-09", "1100", "3000", 100, "Before"),
      draft("co-sg", "2026-12-10", "1100", "3000", 200, "First day"),
      draft("co-sg", "2026-12-20", "1100", "3000", 300, "Last day"),
      draft("co-sg", "2026-12-21", "1100", "3000", 400, "After"),
    );
    search.q = "company=co-sg&account=1100&from=2026-12-10&to=2026-12-20";
    show(<GeneralLedger />);
    expect(await screen.findByRole("row", { name: /First day/ })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Last day/ })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /Before|After/ })).toBeNull();
    expect(balanceOf(/Opening balance/)).toBe("1.00");
    expect(balanceOf(/Closing balance/)).toBe("6.00");
  });

  it("an unknown code in the address is kept as 'Unknown account' and shows zero, not -0.00", async () => {
    search.q = "company=co-sg&account=9999&from=2026-04-01&to=2027-03-31";
    show(<GeneralLedger />);
    expect(await screen.findByRole("row", { name: /Closing balance/ })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Account" })).toHaveTextContent("9999 Unknown account");
    expect(balanceOf(/Opening balance/)).toBe("0.00");
    expect(balanceOf(/Closing balance/)).toBe("0.00");
  });

  it("a reversal and its original both show, each linked, and the credit-normal account closes at 0.00", async () => {
    await post(draft("co-sg", "2026-12-10", "1100", "3000", 5_000, "SG capital"));
    const [original] = await all<Journal>(journalRepo);
    const made = reverseJournal(original!, "2026-12-12", "usr-farah", "posted twice", [original!], finance.at);
    if (!made.ok) throw new Error(made.error);
    await post(made.patch.journal);
    search.q = "company=co-sg&account=3000&from=2026-04-01&to=2027-03-31";
    show(<GeneralLedger />);
    expect(await screen.findByRole("link", { name: "JE-SG-2627-000001" })).toHaveAttribute("href", "/money/journals/view?id=JE-SG-2627-000001");
    expect(screen.getByRole("link", { name: "JE-SG-2627-000002" })).toHaveAttribute("href", "/money/journals/view?id=JE-SG-2627-000002");
    expect([...screen.getByRole("link", { name: "JE-SG-2627-000001" }).closest("tr")!.querySelectorAll("td")].at(-1)?.textContent).toBe("50.00");
    expect([...screen.getByRole("link", { name: "JE-SG-2627-000002" }).closest("tr")!.querySelectorAll("td")].at(-1)?.textContent).toBe("0.00");
    expect(balanceOf(/Closing balance/)).toBe("0.00");
    expect(screen.queryByText("-0.00")).toBeNull();
  });
});

describe("CSV (AC 3)", () => {
  it("names the file <SG>-GL-<code>-<from>-<to>.csv with the header row and one line per entry", async () => {
    await post(draft("co-sg", "2026-12-10", "1100", "3000", 5_000, "SG capital"));
    search.q = "company=co-sg&account=1100&from=2026-04-01&to=2027-03-31";
    show(<GeneralLedger />);
    await screen.findByRole("link", { name: "JE-SG-2627-000001" });
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads).toHaveLength(1);
    const [{ name, text }] = csv.downloads as [{ name: string; text: string }];
    expect(name).toBe("SG-GL-1100-2026-04-01-2027-03-31.csv");
    const lines = text.split("\r\n");
    expect(lines[0]).toBe("Date,Journal,Memo,Source,Debit,Credit,Balance");
    expect(lines.slice(1)).toEqual(["2026-12-10,JE-SG-2627-000001,SG capital,Manual,50,0,50"]);
  });

  it("names an IN file after the co-in book", async () => {
    await post(draft("co-in", "2026-12-10", "1100", "3000", 5_000, "IN capital"));
    search.q = "company=co-in&account=3000&from=2026-12-01&to=2026-12-31";
    show(<GeneralLedger />);
    await screen.findByRole("link", { name: "JE-IN-2627-000001" });
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(csv.downloads.map((d) => d.name)).toEqual(["IN-GL-3000-2026-12-01-2026-12-31.csv"]);
  });
});

describe("empty and error states (AC 4)", () => {
  it("asks for an account and offers no download when none is chosen", async () => {
    show(<GeneralLedger />);
    expect(await screen.findByText("Choose an account to see its ledger.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
  });

  it("shows ErrorState with a retry when the journals fail to load, and no download", async () => {
    ctl.journalsError = true;
    search.q = "company=co-sg&account=1100";
    show(<GeneralLedger />);
    expect(await screen.findByText("The ledger could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
    expect(screen.queryByText("Choose an account to see its ledger.")).toBeNull();
    expect(screen.getByRole("button", { name: "Download CSV" })).toBeDisabled();
  });
});

describe("trial balance link (AC 5)", () => {
  it("carries the chosen period's scope, not only the fiscal year", async () => {
    await post(draft("co-sg", "2026-12-10", "1100", "3000", 5_000, "SG capital"));
    show(<TrialBalance />);
    await screen.findByRole("link", { name: /^1100 / });
    choose(screen.getByRole("combobox", { name: "Period" }), "2026-12");
    const link = await screen.findByRole("link", { name: /^3000 / });
    expect(scopeOf(link.getAttribute("href")!)).toEqual({
      path: "/money/journals/general-ledger",
      query: { company: "co-sg", account: "3000", from: "2026-12-01", to: "2026-12-31" },
    });
  });

  it("links child and stand-alone rows but not a heading row", async () => {
    await accountRepo.create({ code: "1105", name: "Bank SG current", type: "asset", subType: "cash", parentId: "acc-1100", status: "active" });
    await post(draft("co-sg", "2026-12-10", "1105", "3000", 5_000, "SG capital"));
    show(<TrialBalance />);
    const child = await screen.findByRole("link", { name: /^1105 / });
    expect(scopeOf(child.getAttribute("href")!).query).toEqual({ company: "co-sg", account: "1105", ...FY });
    expect(screen.getByRole("link", { name: /^3000 / })).toBeInTheDocument();
    const heading = screen.getByRole("row", { name: /^1100 Bank/ });
    expect(within(heading).queryByRole("link")).toBeNull();
    expect(within(heading).getByText("1100 Bank").closest("a")).toBeNull();
    expect(screen.queryByRole("link", { name: /^1100 / })).toBeNull();
  });
});
