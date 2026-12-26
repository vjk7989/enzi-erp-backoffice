// E35.1 edges: cash movements in posting, day close, deposits and the Store P&L. Expected amounts are worked out by hand.
import { fireEvent, render, screen } from "@testing-library/react";

import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { trialBalance, type Journal } from "@enzi/domain/finance/journal";
import { storePnl } from "@enzi/domain/finance/statements";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import type { CashMove } from "@enzi/domain/sales/till";

import { sessionRepo } from "../../selling/till/data";
import { journalRepo, postJournals } from "../data";
import { loadPostingData, pendingPostings } from "../posting";
import { dayClose, depositRepo, recordDeposit } from "./data";
import { DayClose } from "./day-close";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/money/store-money"), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const finance: Ctx = { user: { id: "usr-farah", name: "Farah", role: "finance" }, at: "2026-12-14T10:00:00.000Z" };
const ALL = { pageSize: 10_000 };
const ON = "2026-12-14";
const KHAN = "loc-store-khan";
const RANGE = { companyId: "co-in", from: "2026-11-01", to: "2026-12-31" };

const journals = async (): Promise<Journal[]> => (await journalRepo.list(ALL)).items;
const deposits = async () => (await depositRepo.list(ALL)).items;
const cash = (n: number) => ({ cash: n, card: 0, upi: 0, "store-credit": 0, points: 0 });
const move = (reason: CashMove["reason"], amount: number): CashMove => ({ at: "2026-12-03T06:00:00.000Z", by: "Sujith", reason, amount, note: "n" });
const amounts = (d: { lines: readonly { account: string; debit: number; credit: number }[] }) => d.lines.map((l) => `${l.account}:${(l.debit - l.credit) / 100}`);
const drafts = async () => pendingPostings(await loadPostingData()).drafts.filter((d) => d.source.type === "till-close");
const balance = async (code: string) => trialBalance(await journals(), RANGE).find((r) => r.code === code)?.closing ?? 0;
const rowOf = async (id: string) => dayClose((await sessionRepo.list(ALL)).items, await journals(), await deposits()).find((r) => r.session.id === id)!;

/** Posts the till close of the sessions through the posting run's own drafts (store tag included). */
async function post(...ids: string[]) {
  const res = await postJournals((await drafts()).filter((d) => ids.includes(d.source.id)).map((d) => ({ ...d, by: "posting", at: finance.at })), finance);
  if (!res.ok) throw new Error(res.refusals.map((r) => r.error).join(" "));
  expect(res.posted).toHaveLength(ids.length);
}
/** ses-seed-06 at Khan Market: float 2,000, no sales, change in 1,000, expense 800; 2,200 counted. */
const negative = () => sessionRepo.update("ses-seed-06", { counted: cash(2200), expected: cash(2200), cashMoves: [move("change", 1000), move("expense", 800)] });

beforeEach(() => localStorage.clear());

describe("sessions stored before this story (AC 2)", () => {
  it("every seeded session posts what it posted before: takings above the float of 2,000, 1110 against 1120", async () => {
    const above: Record<string, number> = { "ses-seed-01": 3799, "ses-seed-02": 4499, "ses-seed-03": 4499, "ses-seed-04": 21795, "ses-seed-05": 10397, "ses-seed-06": 14596, "ses-seed-08": 8998, "ses-seed-09": 19095, "ses-seed-11": 8298, "ses-seed-12": 2799 };
    const got = Object.fromEntries((await drafts()).map((d) => [d.source.id, amounts(d)]));
    expect(got).toEqual(Object.fromEntries(Object.entries(above).map(([id, n]) => [id, [`1110:${n}`, `1120:${-n}`]])));
    for (const [id, n] of Object.entries(above)) expect((await rowOf(id)).cash, id).toBe(n * 100);
  });
});

describe("a session with less than nothing for the bank (AC 4)", () => {
  it("posts Dr 6210 800 / Cr 1110 800, is in transit with -800, and cannot be deposited alone", async () => {
    await negative();
    expect(amounts((await drafts()).find((d) => d.source.id === "ses-seed-06")!)).toEqual(["6210:800", "1110:-800"]);
    await post("ses-seed-06");
    expect(await rowOf("ses-seed-06")).toMatchObject({ posted: true, inTransit: true, cash: -80000 });
    expect(await recordDeposit({ sessionIds: ["ses-seed-06"], on: ON }, finance)).toEqual({ ok: false, error: "There is no cash above the float to deposit." });
    expect(await deposits()).toHaveLength(0);
    expect(await journals()).toHaveLength(1);
  });

  it("goes to the bank with another session: 10,397 - 800 = 9,597, and 1110 and 1120 end at zero", async () => {
    await negative();
    const sales = { companyId: "co-in", date: "2026-11-29", source: "manual" as const, memo: "Cash sales of ses-seed-05", by: "t", at: ON, lines: [{ account: "1120", debit: 1039700, credit: 0 }, { account: "4000", debit: 0, credit: 1039700 }] };
    expect(await postJournals([sales], finance)).toMatchObject({ ok: true });
    await post("ses-seed-05", "ses-seed-06");
    expect(await balance("1110")).toBe(959700);
    expect(await recordDeposit({ sessionIds: ["ses-seed-06", "ses-seed-05"], on: ON }, finance)).toMatchObject({ ok: true, deposit: { amount: 9597, storeId: KHAN } });
    expect([await balance("1100"), await balance("1110"), await balance("1120"), await balance("6210")]).toEqual([959700, 0, 0, 80000]);
    for (const id of ["ses-seed-05", "ses-seed-06"]) expect(await rowOf(id)).toMatchObject({ inTransit: false, deposit: "DEP-000001" });
  });

  it("the day close page lets finance pick it, and says why it cannot go alone", async () => {
    await negative();
    await post("ses-seed-06");
    localStorage.setItem(SESSION_KEY, "usr-farah");
    render(<AppProviders><DayClose /></AppProviders>);
    const box = await screen.findByRole("checkbox", { name: "Select ses-seed-06" });
    expect(box).toBeEnabled();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Record bank deposit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("There is no cash above the float to deposit.");
    expect(await deposits()).toHaveLength(0);
  });
});

it("6210 carries the session's store and lands in that store's column of the Store P&L (AC 6)", async () => {
  // Khan Market: takings 10,397; 350.75 spent, 50.25 came back = 300.50; expected 2,000 + 10,397 - 300.50 = 12,096.50, counted 0.50 short.
  await sessionRepo.update("ses-seed-05", { expected: cash(12096.5), counted: cash(12096), cashMoves: [move("expense", 350.75), move("expense-returned", 50.25)] });
  await post("ses-seed-05");
  const [j] = await journals();
  expect(j!.lines).toEqual([
    { account: "1110", debit: 1009600, credit: 0 },
    { account: "6210", debit: 30050, credit: 0, locationId: KHAN },
    { account: "6200", debit: 50, credit: 0, locationId: KHAN },
    { account: "1120", debit: 0, credit: 1039700 },
  ]);
  const cols = Object.fromEntries(storePnl(await journals(), RANGE, ["loc-store-bandra", KHAN]).map((c) => [c.key, c.pnl.expenses]));
  expect(cols).toEqual({ "loc-store-bandra": 0, [KHAN]: 30100, none: 0, total: 30100 });
});
