// E23.11 edges (R10): the month-close row "Bank accounts are reconciled", from the diff and the AC only.
import { render, screen, within } from "@testing-library/react";
import { createElement } from "react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import type { Ctx } from "@enzi/domain/procurement/requisition";

import { bankRepo } from "../bank/data";
import { lineRepo } from "../bank/lines";
import { reconRepo, undoReconciliation } from "../bank/reconcile";
import { periodRepo } from "../data";
import { postOpening } from "../opening/data";
import { postNewEvents } from "../posting";
import { CloseChecklistPage } from "./checklist-page";
import { closeCheck, closePeriod } from "./data";

const AT = "2026-12-22T04:30:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const NOV = "co-in-2026-08"; // ends 2026-11-30
const MAIN = "bank-in-main";
const SENTENCE = "India main account is not reconciled to 2026-11-30.";
const ALL = { pageSize: 10_000 } as const;

const line = (accountId: string) =>
  lineRepo.create({ accountId, importId: "imp-1", line: 2, date: "2026-11-10", description: "Fee", amountMinor: -100 });
const reconcile = (endDate: string, accountId = MAIN) =>
  reconRepo.create({ accountId, endDate, closingMinor: 0, status: "finished", finishedBy: "usr-farah", finishedAt: AT });
const account = (id: string, name: string, startOn: string, companyId = "co-in", ledgerCode = "1150") =>
  bankRepo.createWithId(id, { name, companyId, kind: "bank", ledgerCode, last4: "", startOn });
const bank = async (periodId = NOV) => (await closeCheck(periodId)).items.find((i) => i.key === "bank");
const status = async (id: string) => (await periodRepo.list(ALL)).items.find((p) => p.id === id)!.status;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("AC1/AC5 which accounts are listed", () => {
  it("a co-sg account with lines does not touch the co-in period", async () => {
    await line("bank-sg-main");
    await line(MAIN);
    await reconcile("2026-11-30");
    expect(await bank()).toMatchObject({ done: true, problems: [] });
  });

  it("a co-in account without lines does not count", async () => {
    await account("bank-idle", "Idle account", "2026-11-01");
    await line(MAIN);
    expect((await bank())!.problems).toEqual([SENTENCE]);
    await reconcile("2026-11-30");
    expect((await bank())!.done).toBe(true);
  });

  it("two accounts with one reconciled lists only the other", async () => {
    await account("bank-pay", "Payroll account", "2026-11-01");
    await line(MAIN);
    await line("bank-pay");
    await reconcile("2026-11-30");
    expect((await bank())!.problems).toEqual(["Payroll account is not reconciled to 2026-11-30."]);
  });

  it("startOn equal to the period end counts; the day after does not", async () => {
    await account("bank-end", "End account", "2026-11-30");
    await account("bank-after", "After account", "2026-12-01", "co-in", "1160");
    await line("bank-end");
    await line("bank-after");
    expect((await bank())!.problems).toEqual(["End account is not reconciled to 2026-11-30."]);
  });
});

describe("AC4 the reconciled date against the period end", () => {
  it("one day before the end is To do; exactly the end is Done", async () => {
    await line(MAIN);
    await reconcile("2026-11-29");
    expect(await bank()).toMatchObject({ done: false, problems: [SENTENCE] });
    await reconcile("2026-11-30");
    expect(await bank()).toMatchObject({ done: true, problems: [] });
  });

  it("reconciled into a later month counts as done", async () => {
    await line(MAIN);
    await reconcile("2026-12-15");
    expect((await bank())!.done).toBe(true);
  });

  it("an undone latest reconciliation falls back to the previous date", async () => {
    await line(MAIN);
    await reconcile("2026-11-20");
    const latest = await reconcile("2026-11-30");
    expect((await bank())!.done).toBe(true);
    expect(await undoReconciliation(latest.id, finance)).toEqual({ ok: true });
    expect(await bank()).toMatchObject({ done: false, problems: [SENTENCE] });
  });
});

describe("AC2 Singapore keeps its rows", () => {
  it("co-sg November lists revaluation and opening, then the bank row last", async () => {
    await line("bank-sg-main");
    const items = (await closeCheck("co-sg-2026-08")).items;
    expect(items.map((i) => i.key).slice(-3)).toEqual(["revaluation", "opening", "bank"]);
    expect(items.at(-1)!.problems).toEqual(["Singapore main account is not reconciled to 2026-11-30."]);
  });
});

describe("AC3 closePeriod", () => {
  it("refuses with only the bank sentence, then closes once the account is reconciled", async () => {
    expect((await postNewEvents(finance)).refusal).toBeUndefined();
    const opened = await postOpening("co-in", [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
    expect(opened.ok).toBe(true);
    await line(MAIN);
    expect(await closePeriod(NOV, finance)).toEqual({ ok: false, error: SENTENCE });
    expect(await status(NOV)).toBe("open");
    await reconcile("2026-11-30");
    expect(await closePeriod(NOV, finance)).toEqual({ ok: true });
    expect(await status(NOV)).toBe("closed");
  });
});

describe("checklist page", () => {
  it("links the To do bank row to /money/bank as Bank and cash", async () => {
    await line(MAIN);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(createElement(CloseChecklistPage, { periodId: NOV }), { wrapper: AppProviders });
    const list = await screen.findByRole("list", { name: "Close checklist" });
    const rows = Array.from(list.children) as HTMLElement[];
    const row = rows.at(-1)!;
    expect(within(row).getByText("Bank accounts are reconciled")).toBeInTheDocument();
    expect(within(row).getByText(SENTENCE)).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Bank and cash" })).toHaveAttribute("href", "/money/bank");
  });
});
