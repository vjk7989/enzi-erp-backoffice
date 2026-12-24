import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";

import { accountRepo } from "../chart/data";
import { journalRepo } from "../data";
import type { saveBankAccount } from "./data";
import { BankDetail } from "./detail";
import { importStatement, lineRepo } from "./lines";
import { deleteRule, ruleRepo, saveRule } from "./rules";
import { RulesPage } from "./rules-page";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank/view" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: toasts }));

const ID = "bank-in-main";
const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: "2026-12-22T04:30:00.000Z" } as Parameters<typeof saveBankAccount>[1];
const auditor = { ...ctx, user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" } } as typeof ctx;
const rule = { accountId: ID, text: "BANK CHARGES", direction: "out" as const, ledgerCode: "6500" };
const SENTENCE = "Money out containing 'BANK CHARGES' \u2192 6500 Bank charges";
const load = (...rows: string[]) => importStatement(ID, ["Date,Description,Reference,Amount", ...rows, ""].join("\n"), DEFAULT_MAPPING, ctx);
const rules = async () => (await ruleRepo.list({})).items;
const lines = async () => (await lineRepo.list({ pageSize: 100 })).items;
const journals = async () => (await journalRepo.list({ pageSize: 100 })).items;
const openNeeds = async () => {
  render(<BankDetail id={ID} />, { wrapper: AppProviders });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Needs you" }), { button: 0 });
};

beforeEach(() => {
  // Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.scrollIntoView ??= () => {};
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-22T10:00:00"));
  resetAll();
  vi.clearAllMocks();
  localStorage.setItem(SESSION_KEY, "usr-farah");
});
afterEach(() => vi.useRealTimers());

describe("rules data", () => {
  it("needs money.post, 3 characters and an allowed account", async () => {
    expect(await saveRule(rule, auditor)).toMatchObject({ ok: false });
    expect(await saveRule({ ...rule, text: " ab " }, ctx)).toEqual({ ok: false, error: "Use at least 3 characters." });
    expect(await saveRule({ ...rule, ledgerCode: "2000" }, ctx)).toMatchObject({ ok: false });
    expect(await saveRule(rule, ctx)).toEqual({ ok: true });
    const [saved] = await rules();
    expect(await saveRule({ ...rule, text: "CHARGES" }, ctx, saved!.id)).toEqual({ ok: true });
    expect((await rules()).map((r) => r.text)).toEqual(["CHARGES"]);
    expect(await deleteRule(saved!.id, auditor)).toMatchObject({ ok: false });
    expect(await deleteRule(saved!.id, ctx)).toEqual({ ok: true });
    expect(await rules()).toEqual([]);
  });
});

describe("rules on screen", () => {
  it("saves a rule from the dialog, then suggests it and posts only on Accept", async () => {
    await load("10/12/2026,BANK CHARGES DEC,,-250.00");
    await openNeeds();
    fireEvent.click(await screen.findByRole("button", { name: /^Match BANK CHARGES DEC/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account for what is left" }));
    fireEvent.click(await screen.findByRole("option", { name: "6500 \u00b7 Bank charges" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Do this every time" }));
    fireEvent.change(within(dialog).getByLabelText("Description contains"), { target: { value: "ab" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Use at least 3 characters.");
    expect(await journals()).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText("Description contains"), { target: { value: "BANK CHARGES" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    await waitFor(async () => expect((await rules())[0]).toMatchObject(rule));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await load("12/12/2026,Bank charges again,,-99.00");
    expect(await journals()).toHaveLength(1);
  });

  it("shows the rule as the suggestion and Accept posts it", async () => {
    await saveRule(rule, ctx);
    await load("10/12/2026,Bank charges again,,-99.00");
    await openNeeds();
    expect(await screen.findByText(SENTENCE)).toBeTruthy();
    expect(await journals()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /^Accept Bank charges again/ }));
    await waitFor(async () => expect((await lines())[0]!.match?.posted).toBeTruthy());
    expect((await journals())[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["6500", 9900, 0],
      ["1100", 0, 9900],
    ]);
  });

  it("skips a rule to a retired account and marks it", async () => {
    await saveRule(rule, ctx);
    const account = (await accountRepo.list({ pageSize: 10_000 })).items.find((a) => a.code === "6500")!;
    await accountRepo.update(account.id, { status: "retired" });
    await load("10/12/2026,BANK CHARGES,,-99.00");
    render(<RulesPage />, { wrapper: AppProviders });
    expect(await screen.findByText("Account closed")).toBeTruthy();
    expect(screen.getByText(SENTENCE)).toBeTruthy();
  });

  it("does not suggest a skipped rule, and deletes a rule", async () => {
    await saveRule(rule, ctx);
    const account = (await accountRepo.list({ pageSize: 10_000 })).items.find((a) => a.code === "6500")!;
    await accountRepo.update(account.id, { status: "retired" });
    await load("10/12/2026,BANK CHARGES,,-99.00");
    await openNeeds();
    expect(await screen.findByRole("button", { name: /^Match BANK CHARGES/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
    render(<RulesPage />, { wrapper: AppProviders });
    fireEvent.click(await screen.findByRole("button", { name: `Delete rule ${SENTENCE}` }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete rule" }));
    await waitFor(async () => expect(await rules()).toEqual([]));
  });
});
