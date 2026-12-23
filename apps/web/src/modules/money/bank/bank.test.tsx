import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/src/data/providers";
import { resetAll } from "@/src/data/local-store";

import { accountRepo } from "../chart/data";
import { bankRepo, saveBankAccount, type BankValues } from "./data";
import { BankList } from "./list";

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

describe("BankList", () => {
  it("lists both seeded accounts with their balance and state", async () => {
    render(<BankList />, { wrapper: AppProviders });
    const row = (await screen.findByRole("link", { name: "India main account" })).closest("tr")!;
    expect(within(row).getByText("\u20b90.00")).toBeTruthy();
    expect(within(row).getByText("Active")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Singapore main account" }).getAttribute("href")).toBe("/money/bank/view?id=bank-sg-main");
  });
});
