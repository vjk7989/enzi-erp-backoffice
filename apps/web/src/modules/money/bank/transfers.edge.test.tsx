// E23.6 edges: bank transfers, and expenses paid from their own company's account (spec e23-bank-reconciliation §4, story E23.6; ADR-075).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";
import { AreaGuard } from "@/src/shell/area-guard";

import { reverseJournal, sourceKey, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { recordExpense } from "../expenses/data";
import { journalRepo, lockRepo, periodRepo, postJournals } from "../data";
import { loadIntercompany } from "../intercompany/data";
import { saveBankAccount, type BankValues } from "./data";
import { recordTransfer, reverseTransfer, transfersFrom } from "./transfers";
import { TransfersPage } from "./transfers-page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank/transfers" }));
vi.mock("@enzi/ui", async (importOriginal) => ({ ...(await importOriginal<typeof import("@enzi/ui")>()), toast: vi.fn() }));

const AT = "2026-12-22T06:00:00.000Z";
const ALL = { pageSize: 10_000 } as const;
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const across = { date: "2026-12-10", fromId: "bank-sg-main", toId: "bank-in-main", amount: 1000, received: 63000 };
const journals = async () => (await journalRepo.list(ALL)).items;
const transferJournals = async () => (await journals()).filter((j) => j.source !== "manual" && j.source.type === "bank-transfer");
const balances = async () => (await loadIntercompany()).balances.map((b) => b.amount);
const lock = (companyId: string, through: string) => lockRepo.createWithId(`${companyId}:money`, { companyId, module: "money", through, history: [] });
const account = async (over: Partial<BankValues>) => {
  const made = await saveBankAccount({ name: "Savings", companyId: "co-in", kind: "bank", last4: "", startOn: "2026-11-01", ...over }, FARAH);
  if (!made.ok) throw new Error(made.error);
  return made.account;
};
const errorOf = (r: { ok: boolean; error?: string }) => (r.ok ? "" : r.error);

beforeAll(() => {
  // Radix Select uses pointer capture and scrollIntoView, which jsdom lacks.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(AT), shouldAdvanceTime: true });
  localStorage.clear();
  resetAll();
});
afterEach(() => vi.useRealTimers());

describe("recordTransfer: numbering and concurrency (AC 1)", () => {
  it("numbers the next transfer TRF-000010 after an existing TRF-000009", async () => {
    const old: NewJournal = {
      companyId: "co-in",
      date: "2026-12-05",
      source: { type: "bank-transfer", id: "TRF-000009", key: sourceKey("bank-transfer", "TRF-000009") },
      memo: "TRF-000009 old",
      lines: [
        { account: "1100", debit: 500, credit: 0 },
        { account: "3000", debit: 0, credit: 500 },
      ],
      by: "usr-farah",
      at: AT,
    };
    const seeded = await postJournals([old], FARAH);
    expect(seeded.ok).toBe(true);
    expect(await recordTransfer(across, FARAH)).toEqual({ ok: true, id: "TRF-000010" });
  });

  it("two calls at once are two transfers with distinct numbers, each posted exactly once", async () => {
    const [a, b] = await Promise.all([recordTransfer(across, FARAH), recordTransfer(across, FARAH)]);
    expect([a, b]).toEqual([
      { ok: true, id: "TRF-000001" },
      { ok: true, id: "TRF-000002" },
    ]);
    const all = await transferJournals();
    expect(all).toHaveLength(4);
    expect(new Set(all.map((j) => (j.source as { key: string }).key)).size).toBe(4);
  });
});

describe("recordTransfer: all or nothing across companies (AC 2, 5)", () => {
  it("IN month closed while SG is open: neither leg is saved and the posting sentence comes back", async () => {
    const dec = (await periodRepo.list(ALL)).items.find((p) => p.companyId === "co-in" && p.start === "2026-12-01")!;
    await periodRepo.update(dec.id, { status: "closed" });
    const res = await recordTransfer(across, FARAH);
    expect(errorOf(res)).toBe(`${dec.id} is closed; nothing can be posted on 2026-12-10.`);
    expect(await transferJournals()).toHaveLength(0);
  });

  it("a money lock on co-in only refuses SG to IN (no SG leg saved) but leaves an SG-only transfer allowed", async () => {
    await lock("co-in", "2026-12-15");
    const res = await recordTransfer(across, FARAH);
    expect(errorOf(res)).toMatch(/^Money is locked to 2026-12-15 for .+; nothing can be posted on 2026-12-10\.$/);
    expect(await transferJournals()).toHaveLength(0);
    const petty = await account({ name: "SG petty cash", companyId: "co-sg", kind: "cash" });
    expect(await recordTransfer({ date: "2026-12-10", fromId: "bank-sg-main", toId: petty.id, amount: 50 }, FARAH)).toEqual({ ok: true, id: "TRF-000001" });
  });

  it("a lock through the day before the transfer allows it; a lock through the transfer's own day refuses it", async () => {
    await lock("co-sg", "2026-12-09");
    expect((await recordTransfer(across, FARAH)).ok).toBe(true);
    await lockRepo.update("co-sg:money", { through: "2026-12-10" });
    expect(errorOf(await recordTransfer(across, FARAH))).toMatch(/Money is locked to 2026-12-10/);
    expect(await transferJournals()).toHaveLength(2);
  });
});

describe("Intercompany balances (AC 3)", () => {
  it("move by exactly the edited received amount, not the day rate", async () => {
    const before = await balances();
    expect((await recordTransfer({ ...across, amount: 100, received: 6123.45 }, FARAH)).ok).toBe(true);
    const after = await balances();
    expect([after[0]! - before[0]!, after[1]! - before[1]!]).toEqual([10_000, 612_345]);
  });
});

describe("reverseTransfer (AC 4)", () => {
  it("partly reversed from Journals: status reads 'Partly reversed', Reverse posts only the remaining leg", async () => {
    await recordTransfer(across, FARAH);
    const all = await journals();
    const inLeg = all.find((j) => j.companyId === "co-in")!;
    const made = reverseJournal(inLeg, inLeg.date, "usr-farah", "Wrong amount", all, AT);
    if (!made.ok) throw new Error(made.error);
    expect((await postJournals([made.patch.journal], FARAH)).ok).toBe(true);
    expect(transfersFrom(await journals())[0]!.status).toBe("Partly reversed");

    expect(await reverseTransfer("TRF-000001", FARAH)).toEqual({ ok: true, id: "TRF-000001" });
    const after = await journals();
    expect(after).toHaveLength(4);
    expect(after.filter((j) => j.reversalOf === inLeg.number)).toHaveLength(1);
    expect(transfersFrom(after)[0]!.status).toBe("Reversed");
  });

  it("refuses a reverse when the transfer's month has since closed, and saves no mirror", async () => {
    await recordTransfer(across, FARAH);
    const dec = (await periodRepo.list(ALL)).items.find((p) => p.companyId === "co-sg" && p.start === "2026-12-01")!;
    await periodRepo.update(dec.id, { status: "closed" });
    expect(errorOf(await reverseTransfer("TRF-000001", FARAH))).toBe(`${dec.id} is closed; nothing can be posted on 2026-12-10.`);
    expect(await journals()).toHaveLength(2);
    expect(transfersFrom(await journals())[0]!.status).toBe("Posted");
  });

  it("refuses an unknown transfer number and a store user, saving nothing", async () => {
    expect((await reverseTransfer("TRF-000404", FARAH)).ok).toBe(false);
    const priya: Ctx = { user: { id: "usr-priya", name: "Priya Nair", role: "store" }, at: AT };
    expect(errorOf(await recordTransfer(across, priya))).toBe("Only finance or the founder can record a transfer.");
    await recordTransfer(across, FARAH);
    expect(errorOf(await reverseTransfer("TRF-000001", priya))).toBe("Only finance or the founder can reverse a transfer.");
    expect(await journals()).toHaveLength(2);
  });
});

describe("expenses pay from their own company's account (AC 6)", () => {
  const expense = (paidFrom: string) => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio", paidFrom, lines: [{ account: "6410", what: "Shoot", amount: 10, gstPct: 0 }] });

  it("recordExpense refuses another company's linked 1150 and accepts the paying company's own linked account", async () => {
    const sg = await account({ companyId: "co-sg" });
    const own = await account({ companyId: "co-in", name: "IN savings" });
    expect(sg.ledgerCode).toBe("1150");
    expect(await recordExpense(expense(sg.ledgerCode), FARAH)).toEqual({ ok: false, error: "Choose the account it was paid from." });
    expect(await journals()).toHaveLength(0);
    expect((await recordExpense(expense(own.ledgerCode), FARAH)).ok).toBe(true);
  });

  it("an unlinked cash account and the shared 1100 still work", async () => {
    await accountRepo.create({ code: "1150", name: "Founder cash", type: "asset", subType: "cash", status: "active" });
    expect((await recordExpense(expense("1150"), FARAH)).ok).toBe(true);
    expect((await recordExpense(expense("1100"), FARAH)).ok).toBe(true);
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
  const numbers = () => screen.getAllByText(/^TRF-\d{6}$/).map((el) => el.textContent);

  it("posts the received amount the user edited, exactly, on a triple click of Post", async () => {
    show("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "New transfer" }));
    await pick("From", "Singapore main account (SG)");
    await pick("To", "India main account (IN)");
    fireEvent.change(screen.getByLabelText("Amount sent (SGD)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Amount received (INR)"), { target: { value: "6200.50" } });
    const submit = screen.getByRole("button", { name: "Post transfer" });
    fireEvent.click(submit);
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(await screen.findByText("TRF-000001")).toBeInTheDocument();
    const posted = await transferJournals();
    expect(posted).toHaveLength(2);
    expect(posted.find((j) => j.companyId === "co-in")!.lines[0]).toEqual({ account: "1100", debit: 620_050, credit: 0 });
    expect(posted.find((j) => j.companyId === "co-sg")!.lines[1]).toEqual({ account: "1100", debit: 0, credit: 10_000 });
  });

  it("shows the money-lock sentence in the dialog and saves neither leg", async () => {
    await lock("co-in", "2026-12-31");
    show("usr-farah");
    fireEvent.click(await screen.findByRole("button", { name: "New transfer" }));
    await pick("From", "Singapore main account (SG)");
    await pick("To", "India main account (IN)");
    fireEvent.change(screen.getByLabelText("Amount sent (SGD)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Post transfer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Money is locked to 2026-12-31/);
    expect(await transferJournals()).toHaveLength(0);
  });

  it("lists transfers newest number first, and a reversed one loses its Reverse button", async () => {
    for (const date of ["2026-12-12", "2026-12-01", "2026-12-08"]) expect((await recordTransfer({ ...across, date }, FARAH)).ok).toBe(true);
    show("usr-farah");
    await screen.findByText("TRF-000003");
    expect(numbers()).toEqual(["TRF-000003", "TRF-000002", "TRF-000001"]);

    fireEvent.click(screen.getByRole("button", { name: "Reverse TRF-000002" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reverse transfer" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reverse TRF-000002" })).toBeNull());
    const row = screen.getByText("TRF-000002").closest("tr")!;
    expect(within(row).getByText("Reversed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reverse TRF-000001" })).toBeInTheDocument();
    expect(await journals()).toHaveLength(8);
  });

  it("an auditor sees the transfers but no New transfer and no Reverse", async () => {
    await recordTransfer(across, FARAH);
    show("usr-anil");
    expect(await screen.findByText("TRF-000001")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New transfer" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Reverse/ })).toBeNull();
  });

  it("a store user opening /money/bank/transfers gets the access page", async () => {
    localStorage.setItem(SESSION_KEY, "usr-priya");
    render(
      <AreaGuard>
        <TransfersPage />
      </AreaGuard>,
      { wrapper: AppProviders },
    );
    expect(await screen.findByText("You don't have access to Money.")).toBeInTheDocument();
    expect(screen.queryByText("Transfers")).toBeNull();
  });
});
