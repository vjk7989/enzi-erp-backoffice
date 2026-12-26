// E23.8 edges: bank match and "Needs you" (spec e23-bank-reconciliation R4-R7, story E23.8; ADR-225).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { amountText } from "@enzi/domain/finance/chart";
import { reverseJournal, sourceKey, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { journalRepo, lockRepo, periodRepo, postJournals } from "../data";
import { BankDetail } from "./detail";
import { importStatement, lineRepo } from "./lines";
import { matchLine, runAutoMatch, undoMatch } from "./match";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank/view" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: toasts }));

const ID = "bank-in-main";
const ALL = { pageSize: 10_000 } as const;
const AT = "2026-12-22T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const ANIL: Ctx = { user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" }, at: AT };

/** A journal moving the bank (1100) by `minor`, signed: + in, - out. */
const entry = (type: string, id: string, minor: number, date = "2026-12-10"): NewJournal => {
  const amount = Math.abs(minor);
  const bank = { account: "1100", debit: minor > 0 ? amount : 0, credit: minor > 0 ? 0 : amount };
  const other = { account: minor > 0 ? "3000" : "6500", debit: bank.credit, credit: bank.debit };
  return {
    companyId: "co-in",
    date,
    source: { type, id, key: sourceKey(type, id) },
    memo: `${type} ${id}`,
    lines: minor > 0 ? [bank, other] : [other, bank],
    by: "usr-farah",
    at: AT,
  };
};
const csv = (...rows: string[]) => ["Date,Description,Reference,Amount", ...rows, ""].join("\n");
const load = (...rows: string[]) => importStatement(ID, csv(...rows), DEFAULT_MAPPING, FARAH);
const lines = async () => (await lineRepo.list(ALL)).items;
const lineBy = async (description: string) => (await lines()).find((l) => l.description === description)!;
const journals = async () => (await journalRepo.list(ALL)).items;
const keyOf = (j: Journal) => (j.source === "manual" ? "manual" : j.source.key);
const postedNumbers = async () => (await journals()).map((j) => j.number).sort();
const closeDecember = async () => {
  for (const p of (await periodRepo.list(ALL)).items) if (p.companyId === "co-in" && p.start === "2026-12-01") await periodRepo.update(p.id, { status: "closed" });
};
const lockMoney = () => lockRepo.createWithId("co-in:money", { companyId: "co-in", module: "money", through: "2026-12-15", history: [] });

const as = (userId: string) => localStorage.setItem(SESSION_KEY, userId);
const show = async () => {
  render(<BankDetail id={ID} />, { wrapper: AppProviders });
  await screen.findByRole("table", { name: "Statement lines" });
};
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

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
  vi.clearAllMocks();
  as("usr-farah");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("auto-match (AC 1)", () => {
  it("an import matches the STL-000001 payout group to 14,348.20 and a referenced deposit, posting nothing", async () => {
    for (const [i, minor] of [497769, 546589, 390462].entries()) await postJournals([entry("settlement", `STL-000001-${i}`, minor)], FARAH);
    await postJournals([entry("deposit", "DEP-0001", 500000, "2026-12-12")], FARAH);
    const before = await postedNumbers();

    expect(await load("13/12/2026,GATEWAY PAYOUT,,14348.20", "12/12/2026,CASH DEPOSIT DEP-0001,,5000.00")).toMatchObject({ ok: true, added: 2 });

    expect(await postedNumbers()).toEqual(before);
    const payout = (await lineBy("GATEWAY PAYOUT")).match;
    expect(payout).toMatchObject({ by: "system", at: AT });
    expect(payout?.journals).toHaveLength(3);
    expect(payout?.posted).toBeUndefined();
    expect((await lineBy("CASH DEPOSIT DEP-0001")).match).toMatchObject({ journals: [before[3]], by: "system" });
  });

  it('"Match again" is idempotent: a second run matches 0 and changes nothing', async () => {
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    await load("10/12/2026,CASH DEPOSIT DEP-0001,,5000.00");
    const once = await lines();
    expect(await runAutoMatch(ID, FARAH)).toEqual({ ok: true, matched: 0 });
    expect(await lines()).toEqual(once);
    expect(await journals()).toHaveLength(1);
  });

  it('the Matched tab says "Matched by the system" with Undo, and undoing an auto-match posts nothing even in a closed month', async () => {
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    await load("10/12/2026,CASH DEPOSIT DEP-0001,,5000.00");
    await closeDecember();
    await show();
    openTab("Matched");
    const table = await screen.findByRole("table", { name: "Matched" });
    expect(within(table).getByText("Matched by the system")).toBeTruthy();
    fireEvent.click(within(table).getByRole("button", { name: /^Undo CASH DEPOSIT/ }));
    await waitFor(async () => expect((await lineBy("CASH DEPOSIT DEP-0001")).match).toBeUndefined());
    expect(await journals()).toHaveLength(1);
  });
});

describe("Needs you and Accept (AC 2)", () => {
  it("Accept on a sure group proposal matches all three entries and posts nothing", async () => {
    await load("13/12/2026,GATEWAY PAYOUT,,14348.20");
    for (const [i, minor] of [497769, 546589, 390462].entries()) await postJournals([entry("settlement", `STL-000001-${i}`, minor)], FARAH);
    await show();
    openTab("Needs you");
    const accept = await screen.findByRole("button", { name: /^Accept GATEWAY PAYOUT/ });
    fireEvent.click(accept);
    await waitFor(async () => expect((await lineBy("GATEWAY PAYOUT")).match?.journals).toHaveLength(3));
    expect((await lineBy("GATEWAY PAYOUT")).match).toMatchObject({ by: "usr-farah" });
    expect((await lineBy("GATEWAY PAYOUT")).match?.posted).toBeUndefined();
    expect(await journals()).toHaveLength(3);
  });

  it("a line with no entry at all offers Match but no Accept", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    await show();
    openTab("Needs you");
    const table = await screen.findByRole("table", { name: "Needs you" });
    expect(within(table).getByText("None")).toBeTruthy();
    expect(within(table).queryByRole("button", { name: /^Accept/ })).toBeNull();
    expect(within(table).getByRole("button", { name: /^Match BANK CHARGES/ })).toBeTruthy();
  });
});

describe("dialog and posting (AC 3, AC 4)", () => {
  it("categorises BANK CHARGES -250 to 6500 through the dialog: Dr 6500 / Cr 1100, key :0", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    await show();
    openTab("Needs you");
    fireEvent.click(await screen.findByRole("button", { name: /^Match BANK CHARGES/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("No entries are waiting. Choose an account for the whole line.")).toBeTruthy();
    expect(within(dialog).getByText(`Left to post: ${amountText(-25000, "INR")}`)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account for what is left" }));
    fireEvent.click(await screen.findByRole("option", { name: /^6500 / }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    await waitFor(async () => expect((await lineBy("BANK CHARGES")).match?.posted).toBeTruthy());

    const [j] = await journals();
    expect(keyOf(j!)).toBe(`bank-line:${id}:0`);
    expect(j!.date).toBe("2026-12-10");
    expect(j!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["6500", 25000, 0],
      ["1100", 0, 25000],
    ]);
  });

  it("undo reverses the categorised journal on its own date, and categorising again uses key :1", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    expect(await matchLine(ID, id, { journals: [], account: "6500" }, FARAH)).toEqual({ ok: true });
    const first = (await journals())[0]!;
    expect(await undoMatch(ID, id, FARAH)).toEqual({ ok: true });
    const reversal = (await journals()).find((j) => j.reversalOf === first.number)!;
    expect(reversal.date).toBe(first.date);
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();

    expect(await matchLine(ID, id, { journals: [], account: "6500" }, FARAH)).toEqual({ ok: true });
    expect((await journals()).map(keyOf).filter((k) => k !== "manual").sort()).toEqual([`bank-line:${id}:0`, `bank-line:${id}:1`]);
  });

  it("one entry plus a remainder, bank took more: 5,000 entry, 4,975 line posts Dr 6500 25 / Cr 1100 25", async () => {
    await load("10/12/2026,GATEWAY NET,,4975.00");
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    const dep = (await journals())[0]!.number;
    const { id } = await lineBy("GATEWAY NET");
    expect(await matchLine(ID, id, { journals: [dep], account: "6500" }, FARAH)).toEqual({ ok: true });
    const posted = (await journals()).find((j) => keyOf(j) === `bank-line:${id}:0`)!;
    expect(posted.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["6500", 2500, 0],
      ["1100", 0, 2500],
    ]);
    expect((await lineBy("GATEWAY NET")).match).toEqual({ journals: [dep, posted.number], by: "usr-farah", at: AT, posted: posted.number });
  });

  it("one entry plus a remainder, bank gave more: 5,000 entry, 5,010 line posts Dr 1100 10 / Cr 4900 10", async () => {
    await load("10/12/2026,FX CREDIT,,5010.00");
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    const dep = (await journals())[0]!.number;
    const { id } = await lineBy("FX CREDIT");
    expect(await matchLine(ID, id, { journals: [dep], account: "4900" }, FARAH)).toEqual({ ok: true });
    const posted = (await journals()).find((j) => keyOf(j) === `bank-line:${id}:0`)!;
    expect(posted.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["1100", 1000, 0],
      ["4900", 0, 1000],
    ]);
  });

  it("a remainder to the control account 2000 is refused and nothing is posted", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    expect(await matchLine(ID, id, { journals: [], account: "2000" }, FARAH)).toEqual({ ok: false, error: "A bank line cannot be posted to account 2000." });
    expect(await journals()).toHaveLength(0);
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();
  });

  it("a closed month refuses the journal: the dialog shows why and the line stays open with no journal", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    await closeDecember();
    await show();
    openTab("Needs you");
    fireEvent.click(await screen.findByRole("button", { name: /^Match BANK CHARGES/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account for what is left" }));
    fireEvent.click(await screen.findByRole("option", { name: /^6500 / }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/closed/i);
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();
    expect(await journals()).toHaveLength(0);
  });

  it("a money lock on the company refuses the same way", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    await lockMoney();
    const { id } = await lineBy("BANK CHARGES");
    expect(await matchLine(ID, id, { journals: [], account: "6500" }, FARAH)).toMatchObject({ ok: false, error: expect.stringContaining("locked") });
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();
    expect(await journals()).toHaveLength(0);
  });

  it("a double click on Post and match creates one journal", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    await show();
    openTab("Needs you");
    fireEvent.click(await screen.findByRole("button", { name: /^Match BANK CHARGES/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account for what is left" }));
    fireEvent.click(await screen.findByRole("option", { name: /^6500 / }));
    const post = within(dialog).getByRole("button", { name: "Post and match" });
    fireEvent.click(post);
    fireEvent.click(post);
    await waitFor(async () => expect((await lineBy("BANK CHARGES")).match?.posted).toBeTruthy());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await journals()).toHaveLength(1);
  });

  it("a journal already matched on another line is not offered, and a direct call naming it is refused", async () => {
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    await load("10/12/2026,CASH DEPOSIT DEP-0001,,5000.00", "10/12/2026,OTHER IN,,5000.00");
    const used = (await journals())[0]!.number;
    expect((await lineBy("CASH DEPOSIT DEP-0001")).match?.journals).toEqual([used]);
    const other = await lineBy("OTHER IN");
    expect(await matchLine(ID, other.id, { journals: [used] }, FARAH)).toEqual({ ok: false, error: `${used} is already matched on this account.` });

    await show();
    openTab("Needs you");
    fireEvent.click(await screen.findByRole("button", { name: /^Match OTHER IN/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryAllByRole("checkbox")).toHaveLength(0);
    expect(within(dialog).queryByText(/deposit DEP-0001/)).toBeNull();
  });
});

describe("undo (AC 5)", () => {
  it("undo in a closed month of a match that posted is refused and the match stays", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    await matchLine(ID, id, { journals: [], account: "6500" }, FARAH);
    const before = (await lineBy("BANK CHARGES")).match;
    await closeDecember();
    expect(await undoMatch(ID, id, FARAH)).toMatchObject({ ok: false, error: expect.stringMatching(/closed/i) });
    expect((await lineBy("BANK CHARGES")).match).toEqual(before);
    expect(await journals()).toHaveLength(1);
  });

  it("undo of a match whose posted journal was already reversed by hand only clears the match", async () => {
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    await matchLine(ID, id, { journals: [], account: "6500" }, FARAH);
    const all = await journals();
    const made = reverseJournal(all[0]!, "2026-12-10", "usr-farah", "Wrong account", all, AT);
    if (!made.ok) throw new Error(made.error);
    expect((await postJournals([made.patch.journal], FARAH)).ok).toBe(true);

    expect(await undoMatch(ID, id, FARAH)).toEqual({ ok: true });
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();
    expect(await journals()).toHaveLength(2);
  });
});

describe("Not at the bank yet (AC 6)", () => {
  it("lists only unmatched entries, and its total equals their sum", async () => {
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    await load("10/12/2026,CASH DEPOSIT DEP-0001,,5000.00");
    await postJournals([entry("deposit", "DEP-0002", 300000, "2026-12-15")], FARAH);
    await postJournals([entry("expense", "EXP-0001", -120050, "2026-12-16")], FARAH);
    await show();
    openTab("Not at the bank yet");
    const table = await screen.findByRole("table", { name: "Not at the bank yet" });
    expect(within(table).queryByText("deposit DEP-0001")).toBeNull();
    expect(within(table).getByText("deposit DEP-0002")).toBeTruthy();
    expect(within(table).getByText("expense EXP-0001")).toBeTruthy();
    expect(screen.getByText(amountText(300000 - 120050, "INR"))).toBeTruthy();
  });
});

describe("rights", () => {
  it("an auditor sees no Match again, Accept, Match or Undo, and direct calls are refused", async () => {
    await postJournals([entry("deposit", "DEP-0001", 500000)], FARAH);
    await load("10/12/2026,CASH DEPOSIT DEP-0001,,5000.00", "10/12/2026,BANK CHARGES,,-250.00");
    await postJournals([entry("deposit", "DEP-0002", -25000)], FARAH);
    as("usr-anil");
    await show();
    expect(screen.queryByRole("button", { name: "Match again" })).toBeNull();
    openTab("Needs you");
    const needs = await screen.findByRole("table", { name: "Needs you" });
    expect(within(needs).getByText("BANK CHARGES")).toBeTruthy();
    expect(within(needs).queryByRole("button", { name: /^(Accept|Match) / })).toBeNull();
    openTab("Matched");
    const matched = await screen.findByRole("table", { name: "Matched" });
    expect(within(matched).queryByRole("button", { name: /^Undo/ })).toBeNull();

    const charges = await lineBy("BANK CHARGES");
    const deposit = await lineBy("CASH DEPOSIT DEP-0001");
    expect(await matchLine(ID, charges.id, { journals: [], account: "6500" }, ANIL)).toEqual({ ok: false, error: "Only finance or the founder can match statement lines." });
    expect(await undoMatch(ID, deposit.id, ANIL)).toMatchObject({ ok: false });
    expect(await runAutoMatch(ID, ANIL)).toMatchObject({ ok: false });
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();
    expect((await lineBy("CASH DEPOSIT DEP-0001")).match).toBeDefined();
    expect(await journals()).toHaveLength(2);
  });
});

describe("Accept with a double Enter (E38.3)", () => {
  /** Enter on whatever holds the focus, as a browser does it: a focused button is clicked, the page body is not. */
  const enter = () => {
    const el = document.activeElement;
    if (el instanceof HTMLButtonElement && !el.disabled) fireEvent.click(el);
  };
  const acceptOf = (name: string) => screen.findByRole("button", { name: new RegExp(`^Accept ${name}`) });

  it.each(["at once", "after the line has left"])("the second Enter %s accepts no other line", async (when) => {
    await load("10/12/2026,FIRST DEPOSIT,,5000.00", "11/12/2026,SECOND DEPOSIT,,7000.00", "12/12/2026,THIRD DEPOSIT,,9000.00");
    await postJournals([entry("deposit", "D1", 500000, "2026-12-10"), entry("deposit", "D2", 700000, "2026-12-11"), entry("deposit", "D3", 900000, "2026-12-12")], FARAH);
    await show();
    openTab("Needs you");
    const first = await acceptOf("FIRST DEPOSIT");
    await acceptOf("SECOND DEPOSIT");
    first.focus();
    enter();
    if (when === "after the line has left") await waitFor(() => expect(first).not.toBeInTheDocument());
    enter();
    await waitFor(() => expect(first).not.toBeInTheDocument());
    enter();
    await new Promise((r) => setTimeout(r, 100));

    expect((await lineBy("FIRST DEPOSIT")).match?.journals).toHaveLength(1);
    expect((await lineBy("SECOND DEPOSIT")).match).toBeUndefined();
    expect((await lineBy("THIRD DEPOSIT")).match).toBeUndefined();
    expect(await journals()).toHaveLength(3);
    expect(toasts).toHaveBeenCalledTimes(1);
  });
});
