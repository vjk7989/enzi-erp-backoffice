// E23.7 edges: bank account page and statement import (spec e23-bank-reconciliation R1, R3, §5, story E23.7; ADR-075).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname, useSearchParams } from "next/navigation";

import ImportRoute from "@/app/(console)/money/bank/import/page";
import { AppProviders } from "@/src/data/providers";
import { resetAll } from "@/src/data/local-store";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";

import { DEFAULT_MAPPING, type StatementMapping } from "@enzi/domain/finance/bank-statement";
import { amountText } from "@enzi/domain/finance/chart";
import { sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, postJournals } from "../data";
import { bankRepo, saveBankAccount, type BankValues } from "./data";
import { BankDetail } from "./detail";
import { BankForm } from "./form";
import { ImportPage } from "./import-page";
import { importStatement, lineRepo, removeImport } from "./lines";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const toasts = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/bank"),
  useRouter: () => router,
  useSearchParams: vi.fn(() => new URLSearchParams("")),
  notFound: vi.fn(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: toasts }));

type Role = Ctx["user"]["role"];
const AT = "2026-12-22T04:30:00.000Z";
const ctxOf = (id: string, name: string, role: Role): Ctx => ({ user: { id, name, role }, at: AT });
const FARAH = ctxOf("usr-farah", "Farah Khan", "finance");
const ANIL = ctxOf("usr-anil", "Anil Mehta", "auditor");
const ID = "bank-in-main"; // seed: co-in, ledger 1100, startOn 2026-11-01
const ALL = { pageSize: 100_000 } as const;
const HEAD = "Date,Description,Reference,Amount";
const file = (...rows: string[]) => [HEAD, ...rows, ""].join("\n");
const FEE = "01/12/2026,Fee,,-250.00";

const stored = async (accountId?: string) => (await lineRepo.list(ALL)).items.filter((l) => accountId === undefined || l.accountId === accountId);
const as = (userId: string) => localStorage.setItem(SESSION_KEY, userId);
const paste = async (text: string) => fireEvent.change(await screen.findByLabelText("Or paste the statement"), { target: { value: text } });
const journal = (date: string, id: string, minor: number): NewJournal => ({
  companyId: "co-in",
  date,
  source: { type: "bank-test", id, key: sourceKey("bank-test", id) },
  memo: `Sale ${id}`,
  lines: [
    { account: "1100", debit: minor, credit: 0 },
    { account: "3000", debit: 0, credit: minor },
  ],
  by: "usr-farah",
  at: AT,
});
const savings: BankValues = { name: "Savings", companyId: "co-in", kind: "bank", bankName: "HDFC", last4: "4321", startOn: "2026-12-01" };
const newAccount = async () => {
  const res = await saveBankAccount(savings, FARAH);
  if (!res.ok) throw new Error(res.error);
  return res.account;
};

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
  toasts.mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("importStatement: duplicates (AC 2, AC 4)", () => {
  it("two genuine identical ₹250 lines import as 2; the same file again adds nothing and the toast says so", async () => {
    const twice = file(FEE, FEE);
    expect(await importStatement(ID, twice, DEFAULT_MAPPING, FARAH)).toEqual({ ok: true, added: 2, alreadyImported: 0 });
    as("usr-farah");
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    await paste(twice);
    await screen.findByRole("table", { name: "Preview: 2 lines" });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/money/bank/view?id=${ID}`));
    expect(toasts).toHaveBeenCalledWith(expect.stringContaining("2 lines were already imported"));
    expect(await stored(ID)).toHaveLength(2);
  });

  it("a file overlapping an earlier import adds only the new lines, under a new importId", async () => {
    await importStatement(ID, file(FEE, "02/12/2026,Payout,R1,100.00"), DEFAULT_MAPPING, FARAH);
    const res = await importStatement(ID, file("02/12/2026,Payout,R1,100.00", "03/12/2026,Payout,R2,300.00"), DEFAULT_MAPPING, FARAH);
    expect(res).toEqual({ ok: true, added: 1, alreadyImported: 1 });
    const lines = await stored(ID);
    expect(lines.map((l) => l.reference ?? "").sort()).toEqual(["", "R1", "R2"]);
    expect(new Set(lines.map((l) => l.importId)).size).toBe(2);
    expect(lines.find((l) => l.reference === "R2")?.amountMinor).toBe(30000);
  });

  it("another account's lines neither count as duplicates nor show on this account's page", async () => {
    const other = await newAccount();
    await importStatement(other.id, file(FEE, "02/12/2026,Elsewhere,,75.00"), DEFAULT_MAPPING, FARAH);
    expect(await importStatement(ID, file(FEE), DEFAULT_MAPPING, FARAH)).toEqual({ ok: true, added: 1, alreadyImported: 0 });
    expect(await stored(ID)).toHaveLength(1);
    expect(await stored(other.id)).toHaveLength(2);
    as("usr-farah");
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    expect(await screen.findByText("Fee")).toBeInTheDocument();
    expect(screen.queryByText("Elsewhere")).toBeNull();
  });
});

describe("importStatement: refusals, all or none (AC 2)", () => {
  it("a line one day before startOn refuses the whole file; the startOn day itself is accepted", async () => {
    const res = await importStatement(ID, file("01/11/2026,On start,,10.00", "31/10/2026,Too early,,10.00"), DEFAULT_MAPPING, FARAH);
    expect(res).toEqual({ ok: false, error: "Line 3: 2026-10-31 is before the account's start date, 2026-11-01." });
    expect(await stored()).toHaveLength(0);
    expect((await bankRepo.get(ID))?.mapping).toBeUndefined();
    expect(await importStatement(ID, file("01/11/2026,On start,,10.00"), DEFAULT_MAPPING, FARAH)).toMatchObject({ ok: true, added: 1 });
  });

  it("a line dated tomorrow is refused, today is accepted, and the page shows only the first sentence", async () => {
    expect(await importStatement(ID, file("23/12/2026,Tomorrow,,10.00"), DEFAULT_MAPPING, FARAH)).toEqual({
      ok: false,
      error: "Line 2: 2026-12-23 is after today.",
    });
    as("usr-farah");
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    await paste(file("23/12/2026,Tomorrow,,10.00", "31/10/2026,Too early,,10.00"));
    await screen.findByRole("table", { name: "Preview: 2 lines" });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Line 2: 2026-12-23 is after today.");
    expect(router.push).not.toHaveBeenCalled();
    expect(await stored()).toHaveLength(0);
    expect(await importStatement(ID, file("22/12/2026,Today,,10.00"), DEFAULT_MAPPING, FARAH)).toMatchObject({ ok: true, added: 1 });
  });

  it("importProblems looks at new lines only: an already-imported line now before startOn does not refuse the file", async () => {
    await importStatement(ID, file(FEE), DEFAULT_MAPPING, FARAH);
    // Moved behind the guard on purpose: the stored line now sits before the start date.
    await bankRepo.update(ID, { startOn: "2026-12-05" });
    expect(await importStatement(ID, file(FEE, "10/12/2026,Later,,10.00"), DEFAULT_MAPPING, FARAH)).toEqual({ ok: true, added: 1, alreadyImported: 1 });
    expect(await stored(ID)).toHaveLength(2);
  });

  it("a failure while writing the lines keeps none of them", async () => {
    const original = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key.endsWith(":bank-lines")) throw new Error("QuotaExceededError");
      return original.call(this, key, value);
    });
    await expect(importStatement(ID, file(FEE, FEE, "02/12/2026,Payout,R1,100.00"), DEFAULT_MAPPING, FARAH)).rejects.toThrow("QuotaExceededError");
    vi.mocked(Storage.prototype.setItem).mockRestore();
    expect(await stored()).toHaveLength(0);
    // A retry after the failure imports the whole file, nothing counted as already there.
    expect(await importStatement(ID, file(FEE, FEE, "02/12/2026,Payout,R1,100.00"), DEFAULT_MAPPING, FARAH)).toEqual({ ok: true, added: 3, alreadyImported: 0 });
  });

  it("an empty paste shows the sentence and saves nothing; headings with no rows show the parse error", async () => {
    expect(await importStatement(ID, "", DEFAULT_MAPPING, FARAH)).toMatchObject({ ok: false });
    as("usr-farah");
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    await paste("   \n ");
    fireEvent.click(await screen.findByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a file or paste the statement.");
    await paste(`${HEAD}\n`);
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.push).not.toHaveBeenCalled());
    expect(await stored()).toHaveLength(0);
    // The real reason is the parse error; a generic column prompt hides it.
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("This file has headings but no rows."));
    expect(await stored()).toHaveLength(0);
    expect((await bankRepo.get(ID))?.mapping).toBeUndefined();
  });
});

describe("ImportPage: mapping and demo (AC 2, AC 3)", () => {
  it("the remembered debit+credit mapping with headerLine 3 is pre-filled on the next visit and imports", async () => {
    const mapping: StatementMapping = { headerLine: 3, date: "Txn Date", dateFormat: "DD-MMM-YYYY", description: "Narration", debit: "Withdrawal", credit: "Deposit" };
    const bankFile = (...rows: string[]) => ["HDFC BANK", "Account 4321", "Txn Date,Narration,Withdrawal,Deposit", ...rows, ""].join("\n");
    expect(await importStatement(ID, bankFile("01-Dec-2026,Fee,250.00,0"), mapping, FARAH)).toMatchObject({ ok: true, added: 1 });
    expect((await bankRepo.get(ID))?.mapping).toEqual(mapping);

    as("usr-farah");
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    expect(((await screen.findByLabelText("Heading line")) as HTMLInputElement).value).toBe("3");
    expect(screen.getByLabelText("Amounts").textContent).toContain("Debit and credit columns");
    expect(screen.getByLabelText("Date format").textContent).toContain("DD-MMM-YYYY");
    await paste(bankFile("01-Dec-2026,Fee,250.00,0", "05-Dec-2026,Refund,-,1200.50"));
    const table = await screen.findByRole("table", { name: "Preview: 2 lines" });
    expect(within(table).getByText("Refund")).toBeInTheDocument();
    expect(screen.getByLabelText("Debit column").textContent).toContain("Withdrawal");
    expect(screen.getByLabelText("Credit column").textContent).toContain("Deposit");
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(toasts).toHaveBeenCalledWith("1 line was imported. 1 line was already imported.");
    expect((await stored(ID)).find((l) => l.description === "Refund")?.amountMinor).toBe(120050);
  });

  it("the demo statement leaves out tomorrow's entry, resets the mapping, and imports with no refusal", async () => {
    const posted = await postJournals(
      [journal("2026-12-10", "D1", 5000), journal("2026-12-15", "D2", 7000), journal("2026-12-20", "D3", 9000), journal("2026-12-23", "D4", 11000)],
      FARAH,
    );
    expect(posted.ok).toBe(true);
    as("usr-farah");
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    fireEvent.change(await screen.findByLabelText("Heading line"), { target: { value: "4" } });
    const load = screen.getByRole("button", { name: "Load demo statement" });
    await waitFor(() => expect((load as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(load);
    expect((screen.getByLabelText("Or paste the statement") as HTMLTextAreaElement).value).toMatch(/^Date,Description,Reference,Amount/);
    expect((screen.getByLabelText("Heading line") as HTMLInputElement).value).toBe("1");
    // 12-10 and 12-15 plus bank charges; 12-20 is the newest that "has not reached the bank"; 12-23 is after today.
    const table = await screen.findByRole("table", { name: "Preview: 3 lines" });
    expect(within(table).queryByText("Sale D4")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/money/bank/view?id=${ID}`));
    expect(toasts).toHaveBeenCalledWith("3 lines were imported.");
    expect((await stored(ID)).map((l) => l.description).sort()).toEqual(["BANK CHARGES", "Sale D1", "Sale D2"]);
  });
});

describe("BankDetail: page and removal (AC 1, AC 5)", () => {
  it("shows the book balance, 'Never' and the lines", async () => {
    expect((await postJournals([journal("2026-12-10", "B1", 123456)], FARAH)).ok).toBe(true);
    await importStatement(ID, file("10/12/2026,Sale,,1234.56"), DEFAULT_MAPPING, FARAH);
    as("usr-farah");
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    const lines = await screen.findByRole("table", { name: "Statement lines" });
    expect(within(lines).getByText("Sale")).toBeInTheDocument();
    expect(screen.getByText("Never")).toBeInTheDocument();
    expect(screen.getAllByText(amountText(123456, "INR")).length).toBeGreaterThanOrEqual(2);
  });

  it("remove is refused when one line of the import has a posted match; every line stays", async () => {
    await importStatement(ID, file(FEE, "02/12/2026,Payout,R1,100.00"), DEFAULT_MAPPING, FARAH);
    const [first] = await stored(ID);
    await lineRepo.update(first.id, { match: { journals: ["J-1"], by: "usr-farah", at: AT, posted: "J-1" } });
    as("usr-farah");
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Remove this import, 2026-12-01 to 2026-12-02" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove lines" }));
    expect((await screen.findByRole("alert")).textContent).toBe("A line of this import has a posted journal. Undo that match first.");
    expect(await stored(ID)).toHaveLength(2);
    expect(toasts).not.toHaveBeenCalled();
  });

  it("removing a clean import deletes only that import's lines", async () => {
    await importStatement(ID, file(FEE), DEFAULT_MAPPING, FARAH);
    await importStatement(ID, file("05/12/2026,Payout,R9,500.00"), DEFAULT_MAPPING, FARAH);
    as("usr-farah");
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: "Remove this import, 2026-12-01 to 2026-12-01" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove lines" }));
    await waitFor(async () => expect((await stored(ID)).map((l) => l.description)).toEqual(["Payout"]));
    expect(toasts).toHaveBeenCalledWith("The import is removed.");
    await waitFor(() => expect(screen.queryByText("Fee")).toBeNull());
    expect(screen.getByRole("button", { name: "Remove this import, 2026-12-05 to 2026-12-05" })).toBeInTheDocument();
  });
});

describe("access (AC 6)", () => {
  it("an auditor sees no Import or Remove button, and direct import and remove calls are refused", async () => {
    await importStatement(ID, file(FEE), DEFAULT_MAPPING, FARAH);
    const [line] = await stored(ID);
    as("usr-anil");
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    expect(await screen.findByText("Fee")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Import statement" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove this import/ })).toBeNull();
    expect(await importStatement(ID, file("02/12/2026,Payout,R1,100.00"), DEFAULT_MAPPING, ANIL)).toEqual({
      ok: false,
      error: "Only finance or the founder can import statements.",
    });
    expect(await removeImport(ID, line.importId, ANIL)).toMatchObject({ ok: false });
    expect(await stored(ID)).toHaveLength(1);
  });

  it("a store user at /money/bank/import gets the access page", async () => {
    as("usr-priya");
    vi.mocked(usePathname).mockReturnValue("/money/bank/import");
    vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams(`id=${ID}`) as unknown as ReturnType<typeof useSearchParams>);
    render(
      <AreaGuard>
        <ImportRoute />
      </AreaGuard>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
  });
});

describe("R1 lock once lines exist (AC 7)", () => {
  it("a company or startOn change is refused by saveBankAccount after an import, and both fields are disabled", async () => {
    const account = await newAccount();
    // Before any line the company may still change.
    expect((await saveBankAccount({ ...savings, companyId: "co-sg" }, FARAH, account.id)).ok).toBe(true);
    expect((await saveBankAccount(savings, FARAH, account.id)).ok).toBe(true);
    await importStatement(account.id, file(FEE), DEFAULT_MAPPING, FARAH);
    const refused = { ok: false, error: "A statement has been imported, so the company and start date cannot change." };
    expect(await saveBankAccount({ ...savings, companyId: "co-sg" }, FARAH, account.id)).toEqual(refused);
    expect(await saveBankAccount({ ...savings, startOn: "2026-11-30" }, FARAH, account.id)).toEqual(refused);
    expect(await bankRepo.get(account.id)).toMatchObject({ companyId: "co-in", startOn: "2026-12-01" });
    expect((await saveBankAccount({ ...savings, name: "Savings renamed" }, FARAH, account.id)).ok).toBe(true);

    as("usr-farah");
    render(<BankForm id={account.id} />, { wrapper: AppProviders });
    await waitFor(() => expect((screen.getByLabelText("Start date") as HTMLInputElement).disabled).toBe(true));
    expect((screen.getByLabelText("Company") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText("A statement has been imported, so this cannot change.")).toHaveLength(2);
  });
});

describe("Load demo statement without an open entry (E38.13)", () => {
  const SENTENCE = "The books have no open entry for this account, so there is no demo statement yet. Post a settlement on Money > Store money first.";
  const TYPED = file(FEE);
  const box = () => screen.getByLabelText("Or paste the statement") as HTMLTextAreaElement;
  const open = async (id = ID) => {
    as("usr-farah");
    render(<ImportPage id={id} />, { wrapper: AppProviders });
    const button = await screen.findByRole("button", { name: "Load demo statement" });
    await waitFor(() => expect(button).toBeEnabled());
    return button;
  };

  it("a double click shows the sentence once and leaves a typed statement and its preview alone", async () => {
    const button = await open();
    await paste(TYPED);
    fireEvent.doubleClick(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
    expect(box().value).toBe(TYPED);
    expect(screen.getByRole("table", { name: "Preview: 1 line" })).toBeInTheDocument();
    await paste(`${TYPED}02/12/2026,Payout,R1,100.00\n`);
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it("an entry on one account does not count for another account that has none", async () => {
    await postJournals([journal("2026-12-10", "S1", 5000)], FARAH);
    const button = await open((await newAccount()).id);
    fireEvent.click(button);
    expect(screen.getByText(SENTENCE)).toBeInTheDocument();
    expect(box().value).toBe("");
  });

  it("an entry that is already matched is not open", async () => {
    await postJournals([journal("2026-12-10", "S1", 5000)], FARAH);
    const button = await open();
    fireEvent.click(button);
    expect(await screen.findByRole("table", { name: "Preview: 1 line" })).toBeInTheDocument();
    cleanup();

    await importStatement(ID, file("10/12/2026,Payout,R1,50.00"), DEFAULT_MAPPING, FARAH);
    const [line] = await stored(ID);
    const [entry] = (await journalRepo.list(ALL)).items.filter((j) => j.memo === "Sale S1");
    await lineRepo.update(line.id, { match: { journals: [entry.number], by: "usr-farah", at: AT } });
    fireEvent.click(await open());
    expect(screen.getByText(SENTENCE)).toBeInTheDocument();
  });

  it("an entry dated tomorrow is refused today; the next day it loads, the sentence goes, and a double click loads it once", async () => {
    await postJournals([journal("2026-12-23", "S1", 5000)], FARAH);
    const button = await open();
    fireEvent.click(button);
    expect(screen.getByText(SENTENCE)).toBeInTheDocument();
    vi.setSystemTime(new Date("2026-12-23T10:00:00+05:30"));
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole("table", { name: "Preview: 1 line" })).toBeInTheDocument();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    // The demo leaves the newest entry out as not at the bank yet, and adds the charges.
    expect(box().value.trim().split(/\r?\n/)).toEqual([HEAD, '23/12/2026,"BANK CHARGES",,-250.00']);
  });
});
