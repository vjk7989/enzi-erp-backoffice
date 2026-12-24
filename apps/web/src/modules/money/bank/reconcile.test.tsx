import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { sourceKey, type NewJournal } from "@enzi/domain/finance/journal";

import { periodRepo, postJournals } from "../data";
import type { saveBankAccount } from "./data";
import { BankDetail } from "./detail";
import { importStatement, lineRepo, removeImport } from "./lines";
import { matchLine, undoMatch } from "./match";
import { finishReconciliation, reconRepo, undoReconciliation } from "./reconcile";
import { ReconcilePage } from "./reconcile-page";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/money/bank/view" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const ID = "bank-in-main";
const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" } as Parameters<typeof saveBankAccount>[1];
const auditor = { ...ctx, user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" } } as typeof ctx;
const journal = (id: string, date: string, minor: number, type = "bank-test", contra = "3000"): NewJournal => ({
  companyId: "co-in",
  date,
  source: { type, id, key: sourceKey(type, id) },
  memo: id,
  lines: [
    { account: "1100", debit: minor, credit: 0 },
    { account: contra, debit: 0, credit: minor },
  ],
  by: "usr-farah",
  at: ctx.at,
});
const stored = async () => (await lineRepo.list({ pageSize: 100 })).items;
const END = "2026-12-20";
const CLOSING = 81409820;

/** The §3 worked example: opening, one payout of three settlements, a bank charge and a deposit still out. */
async function workedExample() {
  const posted = await postJournals(
    [
      journal("open", "2026-11-01", 80000000, "opening-balance"),
      journal("S1", "2026-12-10", 497769, "settlement"),
      journal("S2", "2026-12-10", 546589, "settlement"),
      journal("S3", "2026-12-10", 390462, "settlement"),
      journal("DEP", "2026-12-15", 500000),
    ],
    ctx,
  );
  expect(posted.ok).toBe(true);
  const csv = "Date,Description,Reference,Amount\n10/12/2026,Payout,,14348.20\n11/12/2026,BANK CHARGES,,-250.00\n";
  await importStatement(ID, csv, DEFAULT_MAPPING, ctx);
}
const charge = async () => (await stored()).find((l) => l.description === "BANK CHARGES")!;
const categorise = async () => expect(await matchLine(ID, (await charge()).id, { journals: [], account: "6500" }, ctx)).toEqual({ ok: true });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00"));
  resetAll();
  vi.clearAllMocks();
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("finish and undo", () => {
  it("finishes only at zero, locks the range, and undoes while the month is open", async () => {
    await workedExample();
    const statement = { endDate: END, closingMinor: CLOSING };
    expect(await finishReconciliation(ID, statement, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("not matched") });
    await categorise();
    expect(await finishReconciliation(ID, statement, auditor)).toMatchObject({ ok: false });
    expect(await finishReconciliation(ID, statement, ctx)).toEqual({ ok: true });
    const [rec] = (await reconRepo.list({})).items;
    expect(rec).toMatchObject({ status: "finished", finishedBy: "usr-farah", finishedAt: ctx.at });

    const line = await charge();
    expect(await undoMatch(ID, line.id, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("reconciled") });
    expect(await removeImport(ID, line.importId, ctx)).toMatchObject({ ok: false, error: expect.stringContaining(END) });
    const late = "Date,Description,Reference,Amount\n20/12/2026,Late,,1.00\n";
    expect(await importStatement(ID, late, DEFAULT_MAPPING, ctx)).toMatchObject({ ok: false, error: expect.stringContaining("reconciled") });
    expect(await stored()).toHaveLength(2);

    const december = (await periodRepo.list({ pageSize: 1000 })).items.find((p) => p.companyId === "co-in" && p.start === "2026-12-01")!;
    await periodRepo.update(december.id, { status: "closed" });
    expect(await undoReconciliation(rec!.id, ctx)).toEqual({ ok: false, error: `The month holding ${END} is closed.` });
    await periodRepo.update(december.id, { status: "open" });
    expect(await undoReconciliation(rec!.id, ctx)).toEqual({ ok: true });
    expect((await reconRepo.list({})).items).toMatchObject([{ status: "undone", undoneBy: "usr-farah", undoneAt: ctx.at }]);
    expect(await undoMatch(ID, line.id, ctx)).toEqual({ ok: true });
  });
});

describe("pages", () => {
  it("shows the live difference and the reasons, then finishes at zero", async () => {
    await workedExample();
    await categorise();
    render(<ReconcilePage id={ID} />, { wrapper: AppProviders });
    const finish = (await screen.findByRole("button", { name: "Finish" })) as HTMLButtonElement;
    expect(finish.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Statement end date"), { target: { value: END } });
    fireEvent.change(screen.getByLabelText("Closing balance"), { target: { value: "8,14,000" } });
    expect(screen.getByText("The difference is -98.20; it must be 0.")).toBeTruthy();
    expect(finish.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Closing balance"), { target: { value: "8,14,098.20" } });
    expect(screen.getByText("\u20b98,19,098.20")).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Entries not at the bank yet" })).getByText("DEP")).toBeTruthy();
    expect(finish.disabled).toBe(false);
    fireEvent.click(finish);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(`/money/bank/view?id=${ID}`));
  });

  it("shows the reconciled date and undoes the latest from the account page", async () => {
    await workedExample();
    await categorise();
    await finishReconciliation(ID, { endDate: END, closingMinor: CLOSING }, ctx);
    render(<BankDetail id={ID} />, { wrapper: AppProviders });
    const table = await screen.findByRole("table", { name: "Past reconciliations" });
    expect(screen.getByText(END, { selector: "dd, div, span, p" })).toBeTruthy();
    fireEvent.click(within(table).getByRole("button", { name: `Undo reconciliation to ${END}` }));
    fireEvent.click(await screen.findByRole("button", { name: "Undo reconciliation" }));
    expect(await screen.findByText("Never")).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "Past reconciliations" })).getByText("Undone")).toBeTruthy();
  });
});
