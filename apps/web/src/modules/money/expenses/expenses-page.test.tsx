import { render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { reverseJournal } from "@enzi/domain/finance/journal";
import type { ExpenseInput } from "@enzi/domain/finance/expense";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, postJournals } from "../data";
import { ExpenseDetail } from "./expense-detail";
import { ExpensesPage } from "./expenses-page";
import { recordExpense } from "./data";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const line = (over: Partial<ExpenseInput["lines"][number]> = {}) => ({ account: "6410", what: "Lookbook shoot", amount: 45000, gstPct: 18, ...over });
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1100", lines: [line()], ...over });
const show = (user: string, ui: React.ReactElement) => {
  localStorage.setItem(SESSION_KEY, user);
  return render(ui, { wrapper: AppProviders });
};

beforeEach(() => localStorage.clear());

describe("ExpensesPage", () => {
  it("shows the empty state, and Record an expense for finance", async () => {
    show("usr-farah", <ExpensesPage />);
    expect(await screen.findByText("No expenses recorded yet.")).toBeInTheDocument();
    expect(screen.getByText("Record rent, courier and other costs paid straight from the bank.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Record an expense" })).toHaveAttribute("href", "/money/expenses/new");
  });

  it("the auditor sees the list without Record an expense", async () => {
    await recordExpense(input(), finance);
    show("usr-anil", <ExpensesPage />);
    expect(await screen.findByText("EXP-IN-000001")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Record an expense" })).toBeNull();
  });

  it("lists the number as a link with payee, first account, store, total and Posted", async () => {
    await recordExpense(input({ lines: [line(), line({ account: "6420", what: "Courier", amount: 100, gstPct: 0 })] }), finance);
    await recordExpense(input({ date: "2026-12-12", payee: "Bandra Power", storeId: "loc-store-bandra", lines: [line({ account: "6330", amount: 12400, gstPct: 0 })] }), finance);
    show("usr-farah", <ExpensesPage />);
    await screen.findByText("Bandra Power");
    const rows = screen.getAllByRole("row");
    const text = rows.map((r) => r.textContent);
    expect(text[1]).toContain("Bandra Power");
    expect(text[1]).toContain("Mumbai Bandra store");
    expect(text[1]).toContain("₹12,400.00");
    expect(text[2]).toContain("6410 Marketing +1 more");
    expect(text[2]).toContain("₹53,200.00");
    expect(text[2]).toContain("Posted");
    expect(screen.getByRole("link", { name: "EXP-IN-000001" })).toHaveAttribute("href", "/money/expenses/view?id=exp-in-000001");
  });

  it("shows an SGD amount as S$", async () => {
    await recordExpense(input({ companyId: "co-sg", payee: "Courier Co", lines: [line({ account: "6420", amount: 85, gstPct: 0 })] }), finance);
    show("usr-farah", <ExpensesPage />);
    expect(await screen.findByText("S$85.00")).toBeInTheDocument();
  });

  it("shows Reversed after the journal is reversed", async () => {
    await recordExpense(input(), finance);
    const original = (await journalRepo.list({ pageSize: 100 })).items[0]!;
    const rev = reverseJournal(original, "2026-12-11", "usr-farah", "typo", [original], finance.at);
    if (!rev.ok) throw new Error(rev.error);
    await postJournals([rev.patch.journal], finance);
    show("usr-farah", <ExpensesPage />);
    expect(await screen.findByText("Reversed")).toBeInTheDocument();
  });
});

describe("ExpenseDetail", () => {
  it("shows the journal link and the three figures, with the correction hint", async () => {
    const res = await recordExpense(input(), finance);
    if (!res.ok) throw new Error(res.error);
    show("usr-farah", <ExpenseDetail id={res.expense.id} />);
    expect(await screen.findByText("EXP-IN-000001 · Studio Lumen")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: res.journalNumber })).toHaveAttribute("href", expect.stringContaining(res.journalNumber));
    for (const f of ["₹45,000.00", "₹8,100.00", "₹53,100.00"]) expect((await screen.findAllByText(f)).length).toBeGreaterThan(0);
    expect(screen.getByText("Reverse it in Money › Journals to correct it.")).toBeInTheDocument();
  });

  it("shows Reversed by the reversing journal", async () => {
    const res = await recordExpense(input(), finance);
    if (!res.ok) throw new Error(res.error);
    const original = (await journalRepo.list({ pageSize: 100 })).items[0]!;
    const rev = reverseJournal(original, "2026-12-11", "usr-farah", "typo", [original], finance.at);
    if (!rev.ok) throw new Error(rev.error);
    const posted = await postJournals([rev.patch.journal], finance);
    if (!posted.ok) throw new Error("reversal refused");
    show("usr-farah", <ExpenseDetail id={res.expense.id} />);
    expect(await screen.findByRole("link", { name: posted.posted[0]!.number })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Reversed by/)).toBeInTheDocument());
    expect(screen.queryByText("Reverse it in Money › Journals to correct it.")).toBeNull();
  });

  it("says when the expense is not found", async () => {
    show("usr-farah", <ExpenseDetail id="nope" />);
    expect(await screen.findByText("We could not find that expense.")).toBeInTheDocument();
  });
});
