// E23.5 edges: bank and cash accounts, list and form (spec e23-bank-reconciliation R1, §5, story E23.5; ADR-075).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";

import BankRoute from "@/app/(console)/money/bank/page";
import { AppProviders } from "@/src/data/providers";
import { resetAll } from "@/src/data/local-store";
import seed from "@/src/data/seed/money/bank-accounts.json";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";

import { sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { postJournals } from "../data";
import { bankRepo, saveBankAccount, type BankValues } from "./data";
import { BankForm } from "./form";
import { BankList } from "./list";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/bank"),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

type Role = Ctx["user"]["role"];
const AT = "2026-12-22T04:30:00.000Z";
const ctxOf = (id: string, name: string, role: Role): Ctx => ({ user: { id, name, role }, at: AT });
const FARAH = ctxOf("usr-farah", "Farah Khan", "finance");
const PRIYA = ctxOf("usr-priya", "Priya", "store");
const ANIL = ctxOf("usr-anil", "Anil Mehta", "auditor");
const ALL = { pageSize: 10_000 } as const;
const values: BankValues = { name: "Savings", companyId: "co-in", kind: "bank", bankName: "HDFC", last4: "4321", startOn: "2026-12-01" };

const chartRow = async (code: string) => (await accountRepo.list(ALL)).items.find((a) => a.code === code);
const banks = async () => (await bankRepo.list(ALL)).items;
const as = (userId: string) => localStorage.setItem(SESSION_KEY, userId);
const rowOf = async (name: string) => (await screen.findByRole("link", { name })).closest("tr")!;
const journal = (companyId: string, id: string, account: string, minor: number): NewJournal => ({
  companyId,
  date: "2026-12-14",
  source: { type: "bank-test", id, key: sourceKey("bank-test", id) },
  memo: `bank-test ${id}`,
  lines: [
    { account, debit: minor, credit: 0 },
    { account: "3000", debit: 0, credit: minor },
  ],
  by: "usr-farah",
  at: AT,
});

beforeAll(() => {
  // Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
  localStorage.clear();
  resetAll();
  router.push.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("saveBankAccount: codes (AC 2)", () => {
  it("the second new account gets 1151 once 1150 exists, both as asset/cash chart accounts", async () => {
    const a = await saveBankAccount(values, FARAH);
    const b = await saveBankAccount({ ...values, name: "Petty cash", kind: "cash", bankName: undefined, last4: "" }, FARAH);
    expect(a.ok && a.account.ledgerCode).toBe("1150");
    expect(b.ok && b.account.ledgerCode).toBe("1151");
    expect(await chartRow("1151")).toMatchObject({ name: "Petty cash", type: "asset", subType: "cash", status: "active" });
  });

  it("a retired 1150 still holds its code: the new account gets 1151", async () => {
    await accountRepo.create({ code: "1150", name: "Old bank", type: "asset", subType: "cash", status: "retired" });
    const res = await saveBankAccount(values, FARAH);
    expect(res.ok && res.account.ledgerCode).toBe("1151");
    expect((await chartRow("1150"))?.name).toBe("Old bank");
  });

  it("all 50 codes in use: the form shows the full sentence and saves nothing", async () => {
    for (let n = 1150; n <= 1199; n++) await accountRepo.create({ code: String(n), name: `Bank ${n}`, type: "asset", subType: "cash", status: "active" });
    const chartBefore = (await accountRepo.list(ALL)).items.length;
    as("usr-farah");
    render(<BankForm />, { wrapper: AppProviders });
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "One too many" } });
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Add account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("All bank account codes 1150-1199 are used.");
    expect(await banks()).toHaveLength(2);
    expect((await accountRepo.list(ALL)).items).toHaveLength(chartBefore);
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("saveBankAccount: all or nothing (AC 2, 3)", () => {
  it("chart write succeeds, bank write fails: no orphan chart account, and the next save reuses 1150", async () => {
    const chartBefore = (await accountRepo.list(ALL)).items.length;
    vi.spyOn(bankRepo, "create").mockRejectedValueOnce(new Error("disk full"));
    await expect(saveBankAccount(values, FARAH)).rejects.toThrow("disk full");
    expect((await accountRepo.list(ALL)).items).toHaveLength(chartBefore);
    expect(await chartRow("1150")).toBeUndefined();
    expect(await banks()).toHaveLength(2);
    const again = await saveBankAccount(values, FARAH);
    expect(again.ok && again.account.ledgerCode).toBe("1150");
  });

  it("a rename whose bank write fails puts the old chart name back", async () => {
    const res = await saveBankAccount(values, FARAH);
    if (!res.ok) throw new Error(res.error);
    vi.spyOn(bankRepo, "update").mockRejectedValueOnce(new Error("disk full"));
    await expect(saveBankAccount({ ...values, name: "Reserve" }, FARAH, res.account.id)).rejects.toThrow("disk full");
    expect((await chartRow("1150"))?.name).toBe("Savings");
    expect((await bankRepo.get(res.account.id))?.name).toBe("Savings");
  });

  it("a 1100 company change is refused and nothing changes", async () => {
    const chartName = (await chartRow("1100"))?.name;
    const res = await saveBankAccount({ ...values, name: "Moved", companyId: "co-sg" }, FARAH, "bank-in-main");
    expect(res).toEqual({ ok: false, error: "The main bank account stays with its company." });
    expect(await bankRepo.get("bank-in-main")).toMatchObject({ name: "India main account", companyId: "co-in" });
    expect((await chartRow("1100"))?.name).toBe(chartName);
  });

  it("a store user and an auditor cannot save", async () => {
    for (const ctx of [PRIYA, ANIL]) {
      expect(await saveBankAccount(values, ctx)).toEqual({ ok: false, error: "Only finance or the founder can change bank accounts." });
    }
    expect(await banks()).toHaveLength(2);
    expect(await chartRow("1150")).toBeUndefined();
  });
});

describe("the edit form (AC 3; rulings)", () => {
  it("1100: name, bank name and last4 change; the 1100 chart name stays; company and kind are read only", async () => {
    const chartName = (await chartRow("1100"))?.name;
    as("usr-farah");
    render(<BankForm id="bank-in-main" />, { wrapper: AppProviders });
    const name = await screen.findByLabelText("Name");
    expect(screen.getByRole("combobox", { name: "Company" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Kind" })).toBeDisabled();
    expect(screen.getByText("The main bank account stays with its company.")).toBeInTheDocument();
    fireEvent.change(name, { target: { value: "India operating" } });
    fireEvent.change(screen.getByLabelText("Bank name"), { target: { value: "ICICI" } });
    fireEvent.change(screen.getByLabelText("Last 4 digits"), { target: { value: "9876" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/money/bank"));
    expect(await bankRepo.get("bank-in-main")).toMatchObject({ name: "India operating", bankName: "ICICI", last4: "9876", companyId: "co-in", ledgerCode: "1100" });
    expect((await chartRow("1100"))?.name).toBe(chartName);
  });

  it("a non-1100 account: kind is read only, company is editable", async () => {
    const res = await saveBankAccount(values, FARAH);
    if (!res.ok) throw new Error(res.error);
    as("usr-farah");
    render(<BankForm id={res.account.id} />, { wrapper: AppProviders });
    await screen.findByLabelText("Name");
    expect(screen.getByRole("combobox", { name: "Kind" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Company" })).not.toBeDisabled();
  });

  it.each([
    ["12", "too short"],
    ["12345", "too long"],
    ["123456789012", "a full account number"],
    ["12a4", "not digits"],
  ])("last4 %s (%s) shows the message and saves nothing", async (last4) => {
    as("usr-farah");
    render(<BankForm />, { wrapper: AppProviders });
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Savings" } });
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Last 4 digits"), { target: { value: last4 } });
    fireEvent.click(screen.getByRole("button", { name: "Add account" }));
    expect(await screen.findByText("Enter the last 4 digits only.")).toBeInTheDocument();
    expect(await banks()).toHaveLength(2);
    expect(await chartRow("1150")).toBeUndefined();
  });

  it("a double click on Add account creates one account", async () => {
    as("usr-farah");
    render(<BankForm />, { wrapper: AppProviders });
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Savings" } });
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    const save = screen.getByRole("button", { name: "Add account" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/money/bank"));
    expect(await banks()).toHaveLength(3);
    expect(await chartRow("1150")).toMatchObject({ name: "Savings" });
    expect(await chartRow("1151")).toBeUndefined();
  });
});

describe("the list (AC 1, 4, 5)", () => {
  it("auditor: both seeds with company, kind, balance, state and view link; no New account, no Edit", async () => {
    as("usr-anil");
    render(<BankList />, { wrapper: AppProviders });
    const sg = await rowOf("Singapore main account");
    expect(within(sg).getByText("ENZI Singapore")).toBeInTheDocument();
    expect(within(sg).getByText("Bank")).toBeInTheDocument();
    expect(within(sg).getByText("S$0.00")).toBeInTheDocument();
    expect(within(sg).getByText("Active")).toBeInTheDocument();
    expect(within(await rowOf("India main account")).getByText("ENZI India")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "India main account" })).toHaveAttribute("href", "/money/bank/view?id=bank-in-main");
    expect(screen.queryByRole("link", { name: "New account" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Edit / })).toBeNull();
  });

  it("finance: New account and an Edit button per row pointing at the edit form", async () => {
    as("usr-farah");
    render(<BankList />, { wrapper: AppProviders });
    await rowOf("India main account");
    expect(screen.getByRole("link", { name: "New account" })).toHaveAttribute("href", "/money/bank/new");
    expect(screen.getByRole("link", { name: "Edit India main account, ENZI India" })).toHaveAttribute("href", "/money/bank/edit?id=bank-in-main");
    expect(screen.getByRole("link", { name: "Edit Singapore main account, ENZI Singapore" })).toHaveAttribute("href", "/money/bank/edit?id=bank-sg-main");
  });

  it("the company filter keeps only that company's accounts", async () => {
    as("usr-farah");
    render(<BankList />, { wrapper: AppProviders });
    await rowOf("India main account");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Company" }), { key: "ArrowDown" });
    fireEvent.click(screen.getByRole("option", { name: "ENZI Singapore" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "India main account" })).toBeNull());
    expect(screen.getByRole("link", { name: "Singapore main account" })).toBeInTheDocument();
  });

  it("book balance counts posted journals on the account's code in its own book only", async () => {
    const res = await saveBankAccount({ ...values, name: "India savings" }, FARAH);
    if (!res.ok) throw new Error(res.error);
    const posted = await postJournals(
      [journal("co-sg", "sg-1100", "1100", 50_000), journal("co-in", "in-1100", "1100", 12_345), journal("co-sg", "sg-1150", "1150", 70_000)],
      FARAH,
    );
    expect(posted.ok, JSON.stringify(posted)).toBe(true);
    as("usr-farah");
    render(<BankList />, { wrapper: AppProviders });
    expect(within(await rowOf("Singapore main account")).getByText("S$500.00")).toBeInTheDocument();
    expect(within(await rowOf("India main account")).getByText("\u20b9123.45")).toBeInTheDocument();
    // The co-sg journal on 1150 does not reach the India account on 1150.
    expect(within(await rowOf("India savings")).getByText("\u20b90.00")).toBeInTheDocument();
  });

  it("an account whose chart account is retired reads Closed", async () => {
    const res = await saveBankAccount(values, FARAH);
    if (!res.ok) throw new Error(res.error);
    await accountRepo.update((await chartRow("1150"))!.id, { status: "retired" });
    as("usr-farah");
    render(<BankList />, { wrapper: AppProviders });
    expect(within(await rowOf("Savings")).getByText("Closed")).toBeInTheDocument();
    expect(within(await rowOf("India main account")).getByText("Active")).toBeInTheDocument();
  });

  it("a store user at /money/bank gets the access page", async () => {
    as("usr-priya");
    vi.mocked(usePathname).mockReturnValue("/money/bank");
    render(
      <AreaGuard>
        <BankRoute />
      </AreaGuard>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "India main account" })).toBeNull();
  });

  it("an auditor at the new form sees the read-only notice, not the fields", async () => {
    as("usr-anil");
    render(<BankForm />, { wrapper: AppProviders });
    expect(await screen.findByText("Only finance or the founder can change bank accounts.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add account" })).toBeNull();
  });
});

describe("the seed (AC 6)", () => {
  it("holds no account number: only last4, empty or four digits, and no long digit run", () => {
    for (const a of seed as Record<string, unknown>[]) {
      expect(Object.keys(a).filter((k) => /account.?(no|number)|iban/i.test(k))).toEqual([]);
      expect(a.last4).toMatch(/^(\d{4})?$/);
    }
    expect(JSON.stringify(seed)).not.toMatch(/\d{5,}/);
  });
});
