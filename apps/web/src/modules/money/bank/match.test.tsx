import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { sourceKey, type NewJournal } from "@enzi/domain/finance/journal";

import { journalRepo, lockRepo, postJournals } from "../data";
import type { saveBankAccount } from "./data";
import { BankDetail } from "./detail";
import { importStatement, lineRepo, removeImport } from "./lines";
import { matchLine, runAutoMatch, undoMatch } from "./match";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank/view" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: toasts }));

const ID = "bank-in-main";
const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" } as Parameters<typeof saveBankAccount>[1];
const auditor = { ...ctx, user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" } } as typeof ctx;
const journal = (id: string, minor: number): NewJournal => ({
  companyId: "co-in",
  date: "2026-12-10",
  source: { type: "bank-test", id, key: sourceKey("bank-test", id) },
  memo: `Sale ${id}`,
  lines: [
    { account: "1100", debit: minor, credit: 0 },
    { account: "3000", debit: 0, credit: minor },
  ],
  by: "usr-farah",
  at: ctx.at,
});
const csv = (...rows: string[]) => ["Date,Description,Reference,Amount", ...rows, ""].join("\n");
const load = (...rows: string[]) => importStatement(ID, csv(...rows), DEFAULT_MAPPING, ctx);
const lines = async () => (await lineRepo.list({ pageSize: 100 })).items;
const only = async () => (await lines())[0]!;
const journals = async () => (await journalRepo.list({ pageSize: 100 })).items;
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00"));
  resetAll();
  vi.clearAllMocks();
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("match data", () => {
  it("auto-matches on import without posting, and again on demand", async () => {
    await postJournals([journal("A", 5000)], ctx);
    await load("10/12/2026,Sale,,50.00", "10/12/2026,Other,,70.00");
    expect((await lines()).map((l) => l.match)).toEqual([{ journals: ["JE-IN-2627-000001"], by: "system", at: ctx.at }, undefined]);
    expect(await journals()).toHaveLength(1);
    await postJournals([journal("B", 7000)], ctx);
    expect(await runAutoMatch(ID, auditor)).toMatchObject({ ok: false });
    expect(await runAutoMatch(ID, ctx)).toEqual({ ok: true, matched: 1 });
  });

  it("posts the remainder once on a double click, and undo reverses it so the next key is new", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await only();
    const input = { journals: [], account: "6500" };
    const both = await Promise.all([matchLine(ID, id, input, ctx), matchLine(ID, id, input, ctx)]);
    expect(both.map((r) => r.ok)).toEqual([true, false]);
    const [posted] = await journals();
    expect(await journals()).toHaveLength(1);
    expect((await only()).match).toEqual({ journals: [posted!.number], by: "usr-farah", at: ctx.at, posted: posted!.number });

    expect(await undoMatch(ID, id, auditor)).toMatchObject({ ok: false });
    expect(await undoMatch(ID, id, ctx)).toEqual({ ok: true });
    expect((await only()).match).toBeUndefined();
    expect((await journals()).map((j) => j.reversalOf)).toEqual([undefined, posted!.number]);

    expect(await matchLine(ID, id, input, ctx)).toEqual({ ok: true });
    expect((await journals()).map((j) => (j.source === "manual" ? "manual" : j.source.key))).toEqual([`bank-line:${id}:0`, "manual", `bank-line:${id}:1`]);
    expect(await removeImport(ID, (await only()).importId, ctx)).toMatchObject({ ok: false });
  });

  it("leaves the line as it was when a lock refuses the journal", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await only();
    await matchLine(ID, id, { journals: [], account: "6500" }, ctx);
    await lockRepo.createWithId("co-in:money", { companyId: "co-in", module: "money", through: "2026-12-15", history: [] });
    const before = (await only()).match;
    expect(await undoMatch(ID, id, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("locked") });
    expect((await only()).match).toEqual(before);

    await lineRepo.update(id, { match: undefined });
    expect(await matchLine(ID, id, { journals: [], account: "6500" }, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("locked") });
    expect((await only()).match).toBeUndefined();
    expect(await journals()).toHaveLength(1);
  });
});

describe("BankDetail tabs", () => {
  it("accepts an equal suggestion, shows who matched and undoes it", async () => {
    await load("10/12/2026,Sale,,50.00");
    await postJournals([journal("A", 5000)], ctx);
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Statement lines" });
    openTab("Needs you");
    fireEvent.click(await screen.findByRole("button", { name: /^Accept Sale/ }));
    await waitFor(async () => expect((await only()).match?.by).toBe("usr-farah"));
    openTab("Matched");
    const table = await screen.findByRole("table", { name: "Matched" });
    expect(within(table).getByText("Farah Khan")).toBeTruthy();
    fireEvent.click(within(table).getByRole("button", { name: /^Undo Sale/ }));
    await waitFor(async () => expect((await only()).match).toBeUndefined());
    openTab("Not at the bank yet");
    const waiting = await screen.findByRole("table", { name: "Not at the bank yet" });
    expect(within(waiting).getByText("Sale A")).toBeTruthy();
  });

  it("asks for an account only for what the ticked entries leave, and posts it", async () => {
    await load("10/12/2026,Sale less charge,,45.00");
    await postJournals([journal("A", 5000)], ctx);
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    await screen.findByRole("table", { name: "Statement lines" });
    openTab("Needs you");
    fireEvent.click(await screen.findByRole("button", { name: /^Accept Sale/ }));
    const dialog = await screen.findByRole("dialog");
    const box = within(dialog).getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(within(dialog).getByLabelText("Account for what is left")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Choose an account for the remainder.");
    fireEvent.click(box);
    expect(within(dialog).getByText("Left to post: \u20b945.00")).toBeTruthy();
    expect((await only()).match).toBeUndefined();
  });
});
