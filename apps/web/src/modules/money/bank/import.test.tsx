import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { sourceKey } from "@enzi/domain/finance/journal";

import { postJournals } from "../data";
import { bankRepo, saveBankAccount } from "./data";
import { BankDetail } from "./detail";
import { BankForm } from "./form";
import { ImportPage } from "./import-page";
import { importStatement, lineRepo, removeImport } from "./lines";

const router = vi.hoisted(() => ({ push: vi.fn() }));
const toasts = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/money/bank" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: toasts }));

const ID = "bank-in-main";
const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" } as Parameters<typeof saveBankAccount>[1];
const auditor = { ...ctx, user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" } } as typeof ctx;
const csv = "Date,Description,Reference,Amount\n01/12/2026,Fee,,-250.00\n01/12/2026,Fee,,-250.00\n02/12/2026,Payout,R1,100.00\n";
const stored = async () => (await lineRepo.list({ pageSize: 10_000 })).items;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00"));
  resetAll();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("importStatement", () => {
  it("adds each line once, under one import, and remembers the mapping", async () => {
    expect(await importStatement(ID, csv, DEFAULT_MAPPING, ctx)).toEqual({ ok: true, added: 3, alreadyImported: 0 });
    expect(new Set((await stored()).map((l) => l.importId)).size).toBe(1);
    expect((await bankRepo.get(ID))?.mapping).toEqual(DEFAULT_MAPPING);
    expect(await importStatement(ID, csv, DEFAULT_MAPPING, ctx)).toEqual({ ok: true, added: 0, alreadyImported: 3 });
    expect(await stored()).toHaveLength(3);
  });

  it("refuses the whole file for a bad date range, and an auditor", async () => {
    const early = `${csv}31/10/2026,Old,,1\n`;
    expect(await importStatement(ID, early, DEFAULT_MAPPING, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("Line 5") });
    expect(await importStatement(ID, csv, DEFAULT_MAPPING, auditor)).toMatchObject({ ok: false });
    expect(await stored()).toHaveLength(0);
  });

  it("removes an import unless a match of it posted a journal", async () => {
    await importStatement(ID, csv, DEFAULT_MAPPING, ctx);
    const [first] = await stored();
    await lineRepo.update(first.id, { match: { journals: ["J"], by: "u", at: "t", posted: "J" } });
    expect(await removeImport(ID, first.importId, ctx)).toMatchObject({ ok: false });
    expect(await stored()).toHaveLength(3);
    await lineRepo.update(first.id, { match: { journals: ["J"], by: "u", at: "t" } });
    expect(await removeImport(ID, first.importId, auditor)).toMatchObject({ ok: false });
    expect(await removeImport(ID, first.importId, ctx)).toEqual({ ok: true });
    expect(await stored()).toHaveLength(0);
  });

  it("locks the company and start date once there are lines", async () => {
    await importStatement(ID, csv, DEFAULT_MAPPING, ctx);
    const account = (await bankRepo.get(ID))!;
    const res = await saveBankAccount({ ...account, startOn: "2026-10-01" }, ctx, ID);
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("statement has been imported") });
    expect((await saveBankAccount({ ...account, name: "Renamed" }, ctx, ID)).ok).toBe(true);
    render(<BankForm id={ID} />, { wrapper: AppProviders });
    await waitFor(() => expect((screen.getByLabelText("Start date") as HTMLInputElement).disabled).toBe(true));
  });
});

describe("ImportPage", () => {
  it("previews the demo statement and imports it", async () => {
    const res = await postJournals(
      ["2026-12-10", "2026-12-12"].map((date, i) => ({
        companyId: "co-in",
        date,
        source: { type: "bank-test", id: `T${i}`, key: sourceKey("bank-test", `T${i}`) },
        memo: `Sale ${i}`,
        lines: [
          { account: "1100", debit: 5000, credit: 0 },
          { account: "3000", debit: 0, credit: 5000 },
        ],
        by: "u",
        at: ctx.at,
      })),
      ctx,
    );
    expect(res.ok).toBe(true);
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    const load = await screen.findByRole("button", { name: "Load demo statement" });
    await waitFor(() => expect((load as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(load);
    const table = await screen.findByRole("table", { name: "Preview: 2 lines" });
    expect(within(table).getByText("BANK CHARGES")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/money/bank/view?id=${ID}`));
    expect(toasts).toHaveBeenCalledWith("2 lines were imported.");
    expect(await stored()).toHaveLength(2);
  });

  it("with no open entry says why and leaves the text alone; the sentence goes once there is one", async () => {
    const sentence = "The books have no open entry for this account, so there is no demo statement yet. Post a settlement on Money > Store money first.";
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    const load = await screen.findByRole("button", { name: "Load demo statement" });
    await waitFor(() => expect((load as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("Or paste the statement"), { target: { value: "typed" } });
    fireEvent.click(load);
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect((screen.getByLabelText("Or paste the statement") as HTMLTextAreaElement).value).toBe("typed");
    cleanup();

    const lines = [
      { account: "1100", debit: 5000, credit: 0 },
      { account: "3000", debit: 0, credit: 5000 },
    ];
    await postJournals([{ companyId: "co-in", date: "2026-12-10", source: { type: "settlement", id: "S1", key: sourceKey("settlement", "S1") }, memo: "Settlement S1", lines, by: "u", at: ctx.at }], ctx);
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    const again = await screen.findByRole("button", { name: "Load demo statement" });
    await waitFor(() => expect((again as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(again);
    expect(await screen.findByRole("table", { name: "Preview: 1 line" })).toBeTruthy();
    expect(screen.queryByText(sentence)).toBeNull();
  });

  it("is closed to auditors", async () => {
    localStorage.setItem(SESSION_KEY, "usr-anil");
    render(<ImportPage id={ID} />, { wrapper: AppProviders });
    expect(await screen.findByText("Only finance or the founder can import statements.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Import" })).toBeNull();
  });
});

describe("BankDetail", () => {
  it("shows the lines and removes the import", async () => {
    await importStatement(ID, csv, DEFAULT_MAPPING, ctx);
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    expect(await screen.findByText("Payout")).toBeTruthy();
    expect(screen.getByText("Never")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove this import, 2026-12-01 to 2026-12-02" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove lines" }));
    await waitFor(async () => expect(await stored()).toHaveLength(0));
    expect(await screen.findByText("No statement lines yet.")).toBeTruthy();
  });
});
