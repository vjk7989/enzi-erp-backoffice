// E14.5 edges: list order and "+n more", Payables link by role, Money guard, detail facts, expenseMoney.
import { render, screen, waitFor } from "@testing-library/react";
import { usePathname, useSearchParams } from "next/navigation";

import ExpensesRoute from "@/app/(console)/money/expenses/page";
import ExpenseViewRoute from "@/app/(console)/money/expenses/view/page";
import NewExpenseRoute from "@/app/(console)/money/expenses/new/page";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";
import { recordHref } from "@/src/shell/links";

import type { ExpenseInput } from "@enzi/domain/finance/expense";
import { reverseJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, postJournals } from "../data";
import { Payables } from "../payables/page";
import { expenseMoney, recordExpense } from "./data";
import { ExpenseDetail } from "./expense-detail";
import { ExpensesPage } from "./expenses-page";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/expenses"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: vi.fn(() => new URLSearchParams("")),
  notFound: vi.fn(),
}));

const finance: Ctx = { user: { id: "usr-farah", name: "Finance Tester", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
type Line = ExpenseInput["lines"][number];
const line = (over: Partial<Line> = {}): Line => ({ account: "6410", what: "Lookbook shoot", amount: 45000, gstPct: 18, ...over });
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1100", lines: [line()], ...over });
const record = async (over: Partial<ExpenseInput> = {}) => {
  const r = await recordExpense(input(over), finance);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const show = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};
const bodyRows = () => screen.getAllByRole("row").filter((r) => r.querySelector("td"));
const cells = (row: HTMLElement) => [...row.querySelectorAll("td")].map((c) => c.textContent?.trim() ?? "");

beforeEach(() => {
  localStorage.clear();
  vi.mocked(usePathname).mockReturnValue("/money/expenses");
  vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams("") as unknown as ReturnType<typeof useSearchParams>);
});

describe("ExpensesPage list (§4.5)", () => {
  it("sorts newest date first, then by number (newest number first on the same date)", async () => {
    await record({ date: "2026-12-10", payee: "Payee A" }); // EXP-IN-000001
    await record({ date: "2026-12-12", payee: "Payee B" }); // EXP-IN-000002
    await record({ date: "2026-12-10", payee: "Payee C" }); // EXP-IN-000003
    await record({ date: "2026-12-01", payee: "Payee D" }); // EXP-IN-000004
    show("usr-farah", <ExpensesPage />);
    await screen.findByText("Payee D");
    expect(bodyRows().map((r) => cells(r)[0])).toEqual(["EXP-IN-000002", "EXP-IN-000003", "EXP-IN-000001", "EXP-IN-000004"]);
  });

  it('"For" shows the first account only for one line, and "+2 more" for three lines', async () => {
    await record({ payee: "One line", lines: [line({ account: "6420", what: "Courier", amount: 100, gstPct: 0 })] });
    await record({ payee: "Three lines", lines: [line(), line({ account: "6420", what: "Courier", amount: 10, gstPct: 0 }), line({ account: "6330", what: "Power", amount: 10, gstPct: 0 })] });
    show("usr-farah", <ExpensesPage />);
    await screen.findByText("Three lines");
    const byPayee = (p: string) => cells(bodyRows().find((r) => r.textContent?.includes(p))!);
    expect(byPayee("Three lines")[4]).toBe("6410 Marketing +2 more");
    expect(byPayee("One line")[4]).not.toContain("more");
    expect(byPayee("One line")[4]).toMatch(/^6420 /);
  });

  it("shows company code IN / SG, an empty Store for no store, and SG total in S$", async () => {
    await record({ payee: "India no store", lines: [line({ amount: 100, gstPct: 0 })] });
    await record({ companyId: "co-sg", payee: "Courier Co", lines: [line({ account: "6420", amount: 1234.5, gstPct: 0 })] });
    show("usr-farah", <ExpensesPage />);
    await screen.findByText("Courier Co");
    const sg = cells(bodyRows().find((r) => r.textContent?.includes("Courier Co"))!);
    const inr = cells(bodyRows().find((r) => r.textContent?.includes("India no store"))!);
    expect(sg[0]).toBe("EXP-SG-000001");
    expect(sg[2]).toBe("SG");
    expect(sg[6]).toBe("S$1,234.50");
    expect(inr[2]).toBe("IN");
    expect(inr[5]).toBe("");
    expect(inr[6]).toBe("₹100.00");
  });

  it("header: Direct expenses title, subtitle and the back link to Payables", async () => {
    show("usr-anil", <ExpensesPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Direct expenses" })).toBeInTheDocument();
    expect(screen.getByText("Costs paid straight from the bank, without a supplier bill to approve.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Money · Payables/ })).toHaveAttribute("href", "/money/payables");
    expect(await screen.findByText("No expenses recorded yet.")).toBeInTheDocument();
  });

  it("the founder also sees Record an expense", async () => {
    show("usr-sujith", <ExpensesPage />);
    expect(await screen.findByRole("link", { name: "Record an expense" })).toHaveAttribute("href", "/money/expenses/new");
  });
});

describe("Payables link (§4.4, AC 5)", () => {
  it.each([["usr-farah"], ["usr-anil"], ["usr-sujith"]])("%s sees Direct expenses -> /money/expenses on Payables", async (user) => {
    vi.mocked(usePathname).mockReturnValue("/money/payables");
    show(user, <Payables />);
    expect(await screen.findByRole("link", { name: "Direct expenses" })).toHaveAttribute("href", "/money/expenses");
  });
});

describe("Money guard on the expense routes (AC 5)", () => {
  it.each([["/money/expenses", <ExpensesRoute key="l" />], ["/money/expenses/new", <NewExpenseRoute key="n" />]] as const)(
    "sourcing cannot open %s",
    async (path, ui) => {
      vi.mocked(usePathname).mockReturnValue(path);
      show("usr-aditi", <AreaGuard>{ui}</AreaGuard>);
      expect(screen.getByText("You don't have access to Money.")).toBeInTheDocument();
      expect(screen.queryByRole("heading", { level: 1, name: "Direct expenses" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Record and post" })).toBeNull();
    },
  );

  it("the auditor passes the guard on the list route", async () => {
    show("usr-anil", <AreaGuard><ExpensesRoute /></AreaGuard>);
    expect(await screen.findByRole("heading", { level: 1, name: "Direct expenses" })).toBeInTheDocument();
  });
});

describe("ExpenseDetail (§4.7)", () => {
  it("SG expense: S$ figures, Store and Reference show a dash, journal link goes to the journal record", async () => {
    const r = await record({ companyId: "co-sg", payee: "Courier Co", lines: [line({ account: "6420", what: "Courier", amount: 85, gstPct: 0 })] });
    show("usr-anil", <ExpenseDetail id={r.expense.id} />);
    expect(await screen.findByText("EXP-SG-000001 · Courier Co")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: r.journalNumber })).toHaveAttribute("href", recordHref("journals", r.journalNumber));
    expect(screen.getByText("ENZI Singapore")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
    await waitFor(() => expect(screen.getAllByText("S$85.00").length).toBeGreaterThan(0));
    expect(screen.getAllByText("S$0.00").length).toBeGreaterThan(0);
    expect(screen.queryByText(/₹/)).toBeNull();
    expect(screen.getByRole("link", { name: /Money · Direct expenses/ })).toHaveAttribute("href", "/money/expenses");
  });

  it("India expense with a store and a reference shows both facts", async () => {
    const r = await record({ payee: "Bandra Power", reference: "BILL-77", storeId: "loc-store-bandra", lines: [line({ account: "6330", what: "Electricity", amount: 12400, gstPct: 0 })] });
    show("usr-farah", <ExpenseDetail id={r.expense.id} />);
    expect(await screen.findByText("EXP-IN-000001 · Bandra Power")).toBeInTheDocument();
    expect(screen.getByText("Mumbai Bandra store")).toBeInTheDocument();
    expect(screen.getByText("BILL-77")).toBeInTheDocument();
    expect(screen.getByText("ENZI India")).toBeInTheDocument();
    expect(screen.getByText("Posted")).toBeInTheDocument();
  });

  it("a reversed expense shows the Reversed pill and links the reversing journal, not the hint", async () => {
    const r = await record();
    const original = (await journalRepo.list({ pageSize: 100 })).items.find((j) => j.number === r.journalNumber)!;
    const rev = reverseJournal(original, "2026-12-11", "usr-farah", "typo", [original], finance.at);
    if (!rev.ok) throw new Error(rev.error);
    const posted = await postJournals([rev.patch.journal], finance);
    if (!posted.ok) throw new Error("reversal refused");
    const revNo = posted.posted[0]!.number;
    show("usr-farah", <ExpenseDetail id={r.expense.id} />);
    expect(await screen.findByRole("link", { name: revNo })).toHaveAttribute("href", recordHref("journals", revNo));
    expect(screen.getByText("Reversed")).toBeInTheDocument();
    expect(screen.queryByText("Posted")).toBeNull();
  });

  it("an unknown id offers the way back to the list", async () => {
    show("usr-farah", <ExpenseDetail id="exp-in-999999" />);
    expect(await screen.findByText("We could not find that expense.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to direct expenses" })).toHaveAttribute("href", "/money/expenses");
  });

  it("the view route without an id says no record was chosen", async () => {
    show("usr-farah", <ExpenseViewRoute />);
    expect(await screen.findByText("No record was chosen.")).toBeInTheDocument();
  });

  it("the view route with ?id= opens that expense", async () => {
    const r = await record();
    vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams(`id=${r.expense.id}`) as unknown as ReturnType<typeof useSearchParams>);
    show("usr-farah", <ExpenseViewRoute />);
    expect(await screen.findByText("EXP-IN-000001 · Studio Lumen")).toBeInTheDocument();
  });
});

describe("expenseMoney", () => {
  it.each([
    [0, "INR", "₹0.00"],
    [999.99, "INR", "₹999.99"],
    [1234567.5, "INR", "₹12,34,567.50"],
    [100000, "INR", "₹1,00,000.00"],
    [85, "SGD", "S$85.00"],
    [1234567.5, "SGD", "S$1,234,567.50"],
    [10, "USD", "USD 10.00"],
  ] as const)("%s %s -> %s", (amount, ccy, out) => {
    expect(expenseMoney(amount, ccy)).toBe(out);
  });
});

