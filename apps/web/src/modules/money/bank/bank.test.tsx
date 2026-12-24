import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { resetAll } from "@/src/data/local-store";
import { SESSION_KEY } from "@/src/data/session";

import { accountRepo } from "../chart/data";
import { bankRepo, saveBankAccount, type BankValues } from "./data";
import { BankForm } from "./form";
import { BankList } from "./list";
import { recordTransfer, reverseTransfer } from "./transfers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank" }));

const ctx = { user: { id: "u-finance", name: "Finance", role: "finance" }, at: "2026-12-24T10:00:00.000Z" } as Parameters<typeof saveBankAccount>[1];
const values: BankValues = { name: "Savings", companyId: "co-in", kind: "bank", last4: "", startOn: "2026-11-01" };
const chartRow = async (code: string) => (await accountRepo.list({ pageSize: 10_000 })).items.find((a) => a.code === code);

beforeEach(() => resetAll());
afterEach(() => vi.restoreAllMocks());

describe("saveBankAccount", () => {
  it("creates the chart account with the record, and renames both", async () => {
    const res = await saveBankAccount(values, ctx);
    if (!res.ok) throw new Error(res.error);
    expect(res.account.ledgerCode).toBe("1150");
    expect(await chartRow("1150")).toMatchObject({ name: "Savings", type: "asset", subType: "cash", status: "active" });
    await saveBankAccount({ ...values, name: "Reserve" }, ctx, res.account.id);
    expect((await chartRow("1150"))?.name).toBe("Reserve");
  });

  it("leaves neither when the bank record fails", async () => {
    vi.spyOn(bankRepo, "create").mockRejectedValueOnce(new Error("full"));
    await expect(saveBankAccount(values, ctx)).rejects.toThrow("full");
    expect(await chartRow("1150")).toBeUndefined();
  });

  it("keeps a 1100 account with its company", async () => {
    const res = await saveBankAccount({ ...values, companyId: "co-in" }, ctx, "bank-sg-main");
    expect(res).toEqual({ ok: false, error: "The main bank account stays with its company." });
    expect((await bankRepo.get("bank-sg-main"))?.companyId).toBe("co-sg");
  });

  it("keeps the name of 1100", async () => {
    const before = (await chartRow("1100"))?.name;
    await saveBankAccount({ ...values, name: "Renamed" }, ctx, "bank-in-main");
    expect((await chartRow("1100"))?.name).toBe(before);
    expect((await bankRepo.get("bank-in-main"))?.name).toBe("Renamed");
  });
});

describe("company lock on an account with book entries", () => {
  const SENTENCE = "This account has entries in the books, so its company cannot change.";
  const savings = async () => {
    const res = await saveBankAccount(values, ctx);
    if (!res.ok) throw new Error(res.error);
    return res.account.id;
  };
  const moveToIt = async (id: string) => {
    const sent = await recordTransfer({ date: "2026-11-10", fromId: "bank-in-main", toId: id, amount: 500 }, ctx);
    if (!sent.ok) throw new Error(sent.error);
    return sent.id;
  };

  it("refuses the move, also once the entries are reversed, and renames nothing", async () => {
    const id = await savings();
    const transfer = await moveToIt(id);
    expect((await reverseTransfer(transfer, ctx)).ok).toBe(true);
    const res = await saveBankAccount({ ...values, name: "Moved", companyId: "co-sg" }, ctx, id);
    expect(res).toEqual({ ok: false, error: SENTENCE });
    expect(await bankRepo.get(id)).toMatchObject({ name: "Savings", companyId: "co-in" });
    expect((await chartRow("1150"))?.name).toBe("Savings");
    expect((await saveBankAccount({ ...values, startOn: "2026-10-01" }, ctx, id)).ok).toBe(true);
  });

  it("lets an account with no entries move", async () => {
    const id = await savings();
    expect((await saveBankAccount({ ...values, companyId: "co-sg" }, ctx, id)).ok).toBe(true);
  });

  it("shows the Company field read only with the sentence", async () => {
    const id = await savings();
    await moveToIt(id);
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<BankForm id={id} />, { wrapper: AppProviders });
    expect(await screen.findByText(SENTENCE)).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Company" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("BankList", () => {
  it("lists both seeded accounts with their balance and state", async () => {
    render(<BankList />, { wrapper: AppProviders });
    const row = (await screen.findByRole("link", { name: "India main account" })).closest("tr")!;
    expect(within(row).getByText("\u20b90.00")).toBeTruthy();
    expect(within(row).getByText("Active")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Singapore main account" }).getAttribute("href")).toBe("/money/bank/view?id=bank-sg-main");
  });
});
