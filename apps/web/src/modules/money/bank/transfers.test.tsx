import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { recordExpense } from "../expenses/data";
import { journalRepo, lockRepo, periodRepo } from "../data";
import { loadIntercompany } from "../intercompany/data";
import { saveBankAccount } from "./data";
import { recordTransfer, reverseTransfer, transfersFrom } from "./transfers";
import { TransfersPage } from "./transfers-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank/transfers" }));
vi.mock("@enzi/ui", async (importOriginal) => ({ ...(await importOriginal<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-22T06:00:00.000Z";
const ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT } as Parameters<typeof recordTransfer>[1];
const across = { date: "2026-12-10", fromId: "bank-sg-main", toId: "bank-in-main", amount: 1000, received: 63000 };
const journals = async () => (await journalRepo.list({ pageSize: 100 })).items;
const balances = async () => (await loadIntercompany()).balances.map((b) => b.amount);

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(AT), shouldAdvanceTime: true });
  localStorage.clear();
  resetAll();
});
afterEach(() => vi.useRealTimers());

describe("recordTransfer and reverseTransfer", () => {
  it("posts both legs once each, moves 1250/2500, and reverses them together", async () => {
    const before = await balances();
    expect(await recordTransfer(across, ctx)).toEqual({ ok: true, id: "TRF-000001" });
    const moved = await balances();
    expect([moved[0]! - before[0]!, moved[1]! - before[1]!]).toEqual([100_000, 6_300_000]);
    expect(await reverseTransfer("TRF-000001", ctx)).toEqual({ ok: true, id: "TRF-000001" });
    expect(await balances()).toEqual(before);
    expect(transfersFrom(await journals())[0]).toMatchObject({ status: "Reversed", from: { companyId: "co-sg", account: "1100" }, to: { companyId: "co-in", account: "1100" } });
    expect(await reverseTransfer("TRF-000001", ctx)).toEqual({ ok: false, error: "TRF-000001 is already reversed." });
    expect(await journals()).toHaveLength(4);
  });

  it("saves neither leg when a period is closed or the money lock covers the date", async () => {
    await lockRepo.createWithId("co-in:money", { companyId: "co-in", module: "money", through: "2026-11-30", history: [] });
    const locked = await recordTransfer({ ...across, date: "2026-11-20" }, ctx);
    expect(locked.ok ? "" : locked.error).toMatch(/Money is locked to 2026-11-30/);
    const dec = (await periodRepo.list({ pageSize: 100 })).items.find((p) => p.companyId === "co-in" && p.start === "2026-12-01")!;
    await periodRepo.update(dec.id, { status: "closed" });
    expect((await recordTransfer(across, ctx)).ok).toBe(false);
    expect(await journals()).toHaveLength(0);
  });

  it("refuses an expense paid from another company's bank account", async () => {
    const made = await saveBankAccount({ name: "Savings", companyId: "co-sg", kind: "bank", last4: "", startOn: "2026-11-01" }, ctx);
    if (!made.ok) throw new Error(made.error);
    const res = await recordExpense({ companyId: "co-in", date: "2026-12-10", payee: "Studio", paidFrom: made.account.ledgerCode, lines: [{ account: "6410", what: "Shoot", amount: 10, gstPct: 0 }] }, ctx);
    expect(res).toEqual({ ok: false, error: "Choose the account it was paid from." });
  });
});

describe("TransfersPage", () => {
  const show = (user: string) => {
    localStorage.setItem(SESSION_KEY, user);
    return render(<TransfersPage />, { wrapper: AppProviders });
  };
  const pick = async (label: string, option: string) => {
    fireEvent.click(await screen.findByRole("combobox", { name: label }));
    fireEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("fills the received amount at the day rate and posts once on a double click", async () => {
    show("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "New transfer" }));
    await pick("From", "Singapore main account (SG)");
    await pick("To", "India main account (IN)");
    fireEvent.change(screen.getByLabelText("Amount sent (SGD)"), { target: { value: "100" } });
    expect(Number((screen.getByLabelText("Amount received (INR)") as HTMLInputElement).value)).toBeGreaterThan(100);
    const submit = screen.getByRole("button", { name: "Post transfer" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(await screen.findByText("TRF-000001")).toBeInTheDocument();
    expect(await journals()).toHaveLength(2);
  });

  it("shows no New transfer button to an auditor", async () => {
    show("usr-anil");
    expect(await screen.findByText("No transfers yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New transfer" })).toBeNull();
  });
});
