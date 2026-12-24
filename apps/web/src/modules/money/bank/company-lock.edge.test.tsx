// E23 review fix edges: a 115x account with book entries keeps its company (AC 1-4 of the fix; ADR-075).
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { resetAll } from "@/src/data/local-store";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { reverseJournal, sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { draftRepo, journalRepo, postJournals } from "../data";
import { recordExpense } from "../expenses/data";
import { bankRepo, saveBankAccount, type BankValues } from "./data";
import { BankForm } from "./form";
import { importStatement } from "./lines";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: vi.fn(() => "/money/bank"),
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(""),
  notFound: vi.fn(),
}));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-22T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const ALL = { pageSize: 10_000 } as const;
const SENTENCE = "This account has entries in the books, so its company cannot change.";
const IMPORTED = "A statement has been imported, so the company and start date cannot change.";
const values: BankValues = { name: "Savings", companyId: "co-in", kind: "bank", bankName: "HDFC", last4: "4321", startOn: "2026-12-01" };

const chartRow = async (code: string) => (await accountRepo.list(ALL)).items.find((a) => a.code === code);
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
const post = async (...drafts: NewJournal[]) => {
  const res = await postJournals(drafts, FARAH);
  if (!res.ok) throw new Error(JSON.stringify(res.refusals));
  return res.posted;
};
const savings = async () => {
  const res = await saveBankAccount(values, FARAH);
  if (!res.ok) throw new Error(res.error);
  return res.account.id;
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
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("saveBankAccount: entries in the old book (AC 1)", () => {
  it("an expense paid from the 115x account (no transfer) blocks the move; nothing is saved, not even the name", async () => {
    const id = await savings();
    const paid = await recordExpense(
      { companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1150", lines: [{ account: "6410", what: "Shoot", amount: 1000, gstPct: 0 }] },
      FARAH,
    );
    expect(paid.ok, JSON.stringify(paid)).toBe(true);
    const res = await saveBankAccount({ ...values, name: "Moved", companyId: "co-sg" }, FARAH, id);
    expect(res).toEqual({ ok: false, error: SENTENCE });
    expect(await bankRepo.get(id)).toMatchObject({ name: "Savings", companyId: "co-in" });
    expect((await chartRow("1150"))?.name).toBe("Savings");
  });

  it("a journal and its own reversal (net zero) still block the move", async () => {
    const id = await savings();
    const [original] = await post(journal("co-in", "j1", "1150", 10_000));
    const rev = reverseJournal(original!, "2026-12-15", "usr-farah", "typo", (await journalRepo.list(ALL)).items, AT);
    if (!rev.ok) throw new Error(rev.error);
    await post(rev.patch.journal);
    expect(await saveBankAccount({ ...values, companyId: "co-sg" }, FARAH, id)).toEqual({ ok: false, error: SENTENCE });
  });

  it("a journal of the OTHER company on the same code does not block (each book has its own 1150)", async () => {
    const id = await savings();
    await post(journal("co-sg", "sg-1150", "1150", 70_000));
    const res = await saveBankAccount({ ...values, companyId: "co-sg" }, FARAH, id);
    expect(res.ok && res.account.companyId).toBe("co-sg");
  });

  it("a journal of the same company on a neighbouring code (1151) does not block 1150", async () => {
    const id = await savings();
    await saveBankAccount({ ...values, name: "Petty" }, FARAH); // takes 1151
    await post(journal("co-in", "in-1151", "1151", 5_000));
    expect((await saveBankAccount({ ...values, companyId: "co-sg" }, FARAH, id)).ok).toBe(true);
  });

  it("a manual journal draft (not posted) on 1150 does not block: only posted journals count", async () => {
    const id = await savings();
    await draftRepo.create({ companyId: "co-in", date: "2026-12-14", memo: "draft", lines: journal("co-in", "d", "1150", 100).lines, by: "usr-farah" });
    expect((await saveBankAccount({ ...values, companyId: "co-sg" }, FARAH, id)).ok).toBe(true);
  });

  it("with entries, a rename and a start date change in the same company are still saved, chart name included (AC 1, AC 3)", async () => {
    const id = await savings();
    await post(journal("co-in", "j1", "1150", 10_000));
    const res = await saveBankAccount({ ...values, name: "Reserve", startOn: "2026-11-15" }, FARAH, id);
    expect(res.ok).toBe(true);
    expect(await bankRepo.get(id)).toMatchObject({ name: "Reserve", startOn: "2026-11-15", companyId: "co-in" });
    expect((await chartRow("1150"))?.name).toBe("Reserve");
  });
});

describe("priority of the older refusals (AC 4)", () => {
  it("an account with imported lines AND journals gets the imported-lines sentence", async () => {
    const id = await savings();
    await post(journal("co-in", "j1", "1150", 10_000));
    const imp = await importStatement(id, ["Date,Description,Reference,Amount", "02/12/2026,Fee,,-250.00", ""].join("\n"), DEFAULT_MAPPING, FARAH);
    expect(imp.ok, JSON.stringify(imp)).toBe(true);
    expect(await saveBankAccount({ ...values, companyId: "co-sg" }, FARAH, id)).toEqual({ ok: false, error: IMPORTED });
  });

  it("1100 with journals still gets the main-account sentence", async () => {
    await post(journal("co-sg", "sg-1100", "1100", 50_000));
    const res = await saveBankAccount({ ...values, companyId: "co-in" }, FARAH, "bank-sg-main");
    expect(res).toEqual({ ok: false, error: "The main bank account stays with its company." });
  });
});

describe("the edit form (AC 2)", () => {
  it("an account without entries keeps Company editable and shows no hint", async () => {
    const id = await savings();
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<BankForm id={id} />, { wrapper: AppProviders });
    await screen.findByLabelText("Name");
    expect(screen.getByRole("combobox", { name: "Company" })).not.toBeDisabled();
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it("an account with entries shows Company read only with the sentence; start date stays editable", async () => {
    const id = await savings();
    await post(journal("co-in", "j1", "1150", 10_000));
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<BankForm id={id} />, { wrapper: AppProviders });
    expect(await screen.findByText(SENTENCE)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Company" })).toBeDisabled();
    expect(screen.getByLabelText("Start date")).not.toBeDisabled();
  });

  it("a stale form: a journal posted after the form loaded makes save refuse; nothing is saved", async () => {
    const id = await savings();
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<BankForm id={id} />, { wrapper: AppProviders });
    await screen.findByLabelText("Name");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Company" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "ENZI Singapore" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Moved" } });
    await post(journal("co-in", "late", "1150", 10_000));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getAllByText(SENTENCE).length).toBeGreaterThan(0));
    expect(router.push).not.toHaveBeenCalled();
    expect(await bankRepo.get(id)).toMatchObject({ name: "Savings", companyId: "co-in" });
    expect((await chartRow("1150"))?.name).toBe("Savings");
  });
});
