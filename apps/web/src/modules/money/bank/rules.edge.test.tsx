// E23.9 edges: bank rules (spec e23-bank-reconciliation R8, story E23.9; ADR-075).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { resetAll } from "@/src/data/local-store";
import { AppProviders } from "@/src/data/providers";
import { SESSION_KEY } from "@/src/data/session";

import { DEFAULT_MAPPING } from "@enzi/domain/finance/bank-statement";
import { sourceKey, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { journalRepo, periodRepo, postJournals } from "../data";
import { BankDetail } from "./detail";
import { importStatement, lineRepo } from "./lines";
import { matchLine } from "./match";
import { deleteRule, ruleRepo, saveRule, type RuleInput } from "./rules";
import { RulesPage } from "./rules-page";

const toasts = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/money/bank/view" }));
vi.mock("@enzi/ui", async (orig) => ({ ...(await orig<typeof import("@enzi/ui")>()), toast: toasts }));

const ID = "bank-in-main";
const SG = "bank-sg-main";
const ALL = { pageSize: 10_000 } as const;
const AT = "2026-12-22T04:30:00.000Z";
const FARAH: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const ANIL: Ctx = { user: { id: "usr-anil", name: "Anil Mehta", role: "auditor" }, at: AT };
const RULE: RuleInput = { accountId: ID, text: "BANK CHARGES", direction: "out", ledgerCode: "6500" };
const SENTENCE = "Money out containing 'BANK CHARGES' \u2192 6500 Bank charges";

const csv = (...rows: string[]) => ["Date,Description,Reference,Amount", ...rows, ""].join("\n");
const load = (...rows: string[]) => importStatement(ID, csv(...rows), DEFAULT_MAPPING, FARAH);
const lines = async () => (await lineRepo.list(ALL)).items;
const lineBy = async (description: string) => (await lines()).find((l) => l.description === description)!;
const journals = async () => (await journalRepo.list(ALL)).items;
const rules = async () => (await ruleRepo.list(ALL)).items;
const keyOf = (j: Journal) => (j.source === "manual" ? "manual" : j.source.key);
const retire = async (code: string) => {
  const row = (await accountRepo.list(ALL)).items.find((a) => a.code === code)!;
  await accountRepo.update(row.id, { status: "retired" });
};
const closeDecember = async () => {
  for (const p of (await periodRepo.list(ALL)).items) if (p.companyId === "co-in" && p.start === "2026-12-01") await periodRepo.update(p.id, { status: "closed" });
};
/** A journal moving the bank (1100) out by `minor`. */
const payment = (id: string, minor: number): NewJournal => ({
  companyId: "co-in",
  date: "2026-12-10",
  source: { type: "payment", id, key: sourceKey("payment", id) },
  memo: `payment ${id}`,
  lines: [
    { account: "6500", debit: minor, credit: 0 },
    { account: "1100", debit: 0, credit: minor },
  ],
  by: "usr-farah",
  at: AT,
});

const as = (userId: string) => localStorage.setItem(SESSION_KEY, userId);
const needsYou = async () => {
  const view = render(<BankDetail id={ID} />, { wrapper: AppProviders });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Needs you" }), { button: 0 });
  const table = await screen.findByRole("table", { name: "Needs you" });
  return { view, table };
};
const rulesPage = async () => {
  const view = render(<RulesPage />, { wrapper: AppProviders });
  await screen.findByRole("table");
  return view;
};
const rowOf = (text: string) => screen.getByText(text).closest("tr")!;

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

describe("saving a rule from the dialog (AC 1, AC 4)", () => {
  it("the checkbox appears only once an account is chosen, saves trimmed text, and the rules page shows the sentence", async () => {
    await load("10/12/2026,BANK CHARGES DEC,,-250.00");
    const { view } = await needsYou();
    fireEvent.click(await screen.findByRole("button", { name: /^Match BANK CHARGES DEC/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("checkbox", { name: "Do this every time" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account for what is left" }));
    fireEvent.click(await screen.findByRole("option", { name: "6500 \u00b7 Bank charges" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Do this every time" }));
    fireEvent.change(within(dialog).getByLabelText("Description contains"), { target: { value: "  bank charges  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    await waitFor(async () => expect(await rules()).toHaveLength(1));
    expect((await rules())[0]).toMatchObject({ accountId: ID, text: "bank charges", direction: "out", ledgerCode: "6500" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    view.unmount();

    await rulesPage();
    expect(screen.getByText("Money out containing 'bank charges' \u2192 6500 Bank charges")).toBeTruthy();
    expect(within(rowOf("Money out containing 'bank charges' \u2192 6500 Bank charges")).getByText("Active")).toBeTruthy();
  });

  it("a rule trimmed to 2 characters is refused in the dialog before anything posts; 3 characters is the floor", async () => {
    await load("10/12/2026,BANK CHARGES DEC,,-250.00");
    await needsYou();
    fireEvent.click(await screen.findByRole("button", { name: /^Match BANK CHARGES DEC/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account for what is left" }));
    fireEvent.click(await screen.findByRole("option", { name: "6500 \u00b7 Bank charges" }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Do this every time" }));
    fireEvent.change(within(dialog).getByLabelText("Description contains"), { target: { value: "  ab  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Post and match" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("Use at least 3 characters.");
    expect(await journals()).toHaveLength(0);
    expect(await rules()).toEqual([]);
    expect((await lineBy("BANK CHARGES DEC")).match).toBeUndefined();

    expect(await saveRule({ ...RULE, text: "ab" }, FARAH)).toEqual({ ok: false, error: "Use at least 3 characters." });
    expect(await saveRule({ ...RULE, text: "abc" }, FARAH)).toEqual({ ok: true });
  });
});

describe("rule suggestions on Needs you (AC 2)", () => {
  it("a second BANK CHARGES line shows the rule as its suggestion and nothing posts before Accept", async () => {
    await load("10/12/2026,BANK CHARGES NOV,,-250.00");
    expect(await matchLine(ID, (await lineBy("BANK CHARGES NOV")).id, { journals: [], account: "6500" }, FARAH)).toEqual({ ok: true });
    expect(await saveRule(RULE, FARAH)).toEqual({ ok: true });
    await load("12/12/2026,bank charges dec,,-99.00");
    expect(await journals()).toHaveLength(1);

    const { table } = await needsYou();
    const row = within(table).getByText(SENTENCE).closest("tr")!;
    expect(within(row).getByRole("button", { name: /^Accept bank charges dec/ })).toBeTruthy();
    expect(await journals()).toHaveLength(1);
    expect((await lineBy("bank charges dec")).match).toBeUndefined();
  });

  it("Accept posts Dr 6500 / Cr 1100 for the whole line with key bank-line:<id>:0", async () => {
    await saveRule(RULE, FARAH);
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    const { table } = await needsYou();
    fireEvent.click(within(table).getByRole("button", { name: /^Accept BANK CHARGES/ }));
    await waitFor(async () => expect((await lineBy("BANK CHARGES")).match?.posted).toBeTruthy());

    const all = await journals();
    expect(all).toHaveLength(1);
    expect(keyOf(all[0]!)).toBe(`bank-line:${id}:0`);
    expect(all[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([
      ["6500", 25000, 0],
      ["1100", 0, 25000],
    ]);
    expect((await lineBy("BANK CHARGES")).match).toMatchObject({ journals: [all[0]!.number], posted: all[0]!.number, by: "usr-farah" });
  });

  it("a money-in line ignores a money-out rule with the same text", async () => {
    await saveRule(RULE, FARAH);
    await load("10/12/2026,BANK CHARGES REVERSAL,,250.00");
    const { table } = await needsYou();
    expect(within(table).queryByText(SENTENCE)).toBeNull();
    expect(within(table).getByText("None")).toBeTruthy();
    expect(within(table).queryByRole("button", { name: /^Accept/ })).toBeNull();
  });

  it("a rule saved on another bank account is ignored", async () => {
    expect(await saveRule({ ...RULE, accountId: SG }, FARAH)).toEqual({ ok: true });
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { table } = await needsYou();
    expect(within(table).queryByText(SENTENCE)).toBeNull();
    expect(within(table).getByText("None")).toBeTruthy();
    expect(within(table).queryByRole("button", { name: /^Accept/ })).toBeNull();
  });

  it("with two rules that both fit, the older one wins even when it was saved second", async () => {
    vi.setSystemTime(new Date("2026-12-22T11:00:00+05:30"));
    await saveRule(RULE, FARAH);
    vi.setSystemTime(new Date("2026-12-22T09:00:00+05:30"));
    await saveRule({ ...RULE, text: "CHARGES", ledgerCode: "6100" }, FARAH);
    vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"));
    await load("10/12/2026,BANK CHARGES DEC,,-250.00");

    const { table } = await needsYou();
    expect(within(table).getByText("Money out containing 'CHARGES' \u2192 6100 Gateway fees")).toBeTruthy();
    expect(within(table).queryByText(SENTENCE)).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: /^Accept BANK CHARGES DEC/ }));
    await waitFor(async () => expect(await journals()).toHaveLength(1));
    expect((await journals())[0]!.lines.map((l) => l.account)).toEqual(["6100", "1100"]);
  });

  it("an entry that sums exactly to the line beats the rule, and Accept posts nothing new", async () => {
    await saveRule(RULE, FARAH);
    await load("10/12/2026,BANK CHARGES,,-250.00");
    await postJournals([payment("PAY-0001", 25000)], FARAH);
    const [paid] = await journals();

    const { table } = await needsYou();
    expect(within(table).queryByText(SENTENCE)).toBeNull();
    fireEvent.click(within(table).getByRole("button", { name: /^Accept BANK CHARGES/ }));
    await waitFor(async () => expect((await lineBy("BANK CHARGES")).match).toBeTruthy());
    expect((await lineBy("BANK CHARGES")).match).toMatchObject({ journals: [paid!.number] });
    expect((await lineBy("BANK CHARGES")).match?.posted).toBeUndefined();
    expect(await journals()).toHaveLength(1);
  });

  it("a closed month on Accept shows why, leaves the line open and posts no journal", async () => {
    await saveRule(RULE, FARAH);
    await load("10/12/2026,BANK CHARGES,,-250.00");
    await closeDecember();
    const { table } = await needsYou();
    fireEvent.click(within(table).getByRole("button", { name: /^Accept BANK CHARGES/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/closed/i);
    expect((await lineBy("BANK CHARGES")).match).toBeUndefined();
    expect(await journals()).toHaveLength(0);
  });
});

describe("closed accounts, editing and deleting (AC 3, AC 5)", () => {
  it("a retired or disallowed account marks the rule Account closed and no suggestion appears", async () => {
    await saveRule(RULE, FARAH);
    await ruleRepo.create({ accountId: ID, text: "PAYABLES", direction: "out", ledgerCode: "2000" });
    await retire("6500");
    await load("10/12/2026,BANK CHARGES,,-250.00", "11/12/2026,PAYABLES SWEEP,,-100.00");

    const page = await rulesPage();
    expect(within(rowOf(SENTENCE)).getByText("Account closed")).toBeTruthy();
    expect(within(rowOf("Money out containing 'PAYABLES' \u2192 2000 Trade payables")).getByText("Account closed")).toBeTruthy();
    page.unmount();

    const { table } = await needsYou();
    expect(within(table).queryByText(SENTENCE)).toBeNull();
    expect(within(table).getAllByText("None")).toHaveLength(2);
    expect(within(table).queryByRole("button", { name: /^Accept/ })).toBeNull();
  });

  it("editing a rule's account changes the rule but not an already posted line or its journal", async () => {
    await saveRule(RULE, FARAH);
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const { id } = await lineBy("BANK CHARGES");
    expect(await matchLine(ID, id, { journals: [], account: "6500" }, FARAH)).toEqual({ ok: true });
    const postedLine = await lineBy("BANK CHARGES");
    const postedJournals = await journals();

    await rulesPage();
    fireEvent.click(screen.getByRole("button", { name: `Edit rule ${SENTENCE}` }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Account" }));
    fireEvent.click(await screen.findByRole("option", { name: "6100 \u00b7 Gateway fees" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save rule" }));
    await waitFor(async () => expect((await rules())[0]!.ledgerCode).toBe("6100"));
    expect(await screen.findByText("Money out containing 'BANK CHARGES' \u2192 6100 Gateway fees")).toBeTruthy();

    expect(await lineBy("BANK CHARGES")).toEqual(postedLine);
    expect(await journals()).toEqual(postedJournals);
  });

  it("deleting a rule removes its suggestion", async () => {
    await saveRule(RULE, FARAH);
    await load("10/12/2026,BANK CHARGES,,-250.00");
    const [saved] = await rules();
    expect(await deleteRule(saved!.id, FARAH)).toEqual({ ok: true });

    const { table } = await needsYou();
    expect(within(table).queryByText(SENTENCE)).toBeNull();
    expect(within(table).getByText("None")).toBeTruthy();
    expect(await journals()).toHaveLength(0);
  });

  it("a store is kept only for a co-in income or expense account", async () => {
    expect(await saveRule({ ...RULE, storeId: "loc-store-1" }, FARAH)).toEqual({ ok: true });
    expect(await saveRule({ ...RULE, text: "FREIGHT", ledgerCode: "2150", storeId: "loc-store-1" }, FARAH)).toEqual({ ok: true });
    expect(await saveRule({ ...RULE, accountId: SG, storeId: "loc-store-1" }, FARAH)).toEqual({ ok: true });
    const byKey = (await rules()).map((r) => [r.accountId, r.ledgerCode, r.storeId]);
    expect(byKey).toEqual(
      expect.arrayContaining([
        [ID, "6500", "loc-store-1"],
        [ID, "2150", undefined],
        [SG, "6500", undefined],
      ]),
    );
  });
});

describe("auditor (read only)", () => {
  it("sees the rules page without Edit or Delete, and direct saveRule / deleteRule are refused", async () => {
    await saveRule(RULE, FARAH);
    const [saved] = await rules();
    as("usr-anil");
    await rulesPage();
    expect(screen.getByText(SENTENCE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Edit rule/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Delete rule/ })).toBeNull();

    const refused = { ok: false, error: "Only finance or the founder can change bank rules." };
    expect(await saveRule({ ...RULE, text: "OTHER" }, ANIL)).toEqual(refused);
    expect(await saveRule({ ...RULE, ledgerCode: "6100" }, ANIL, saved!.id)).toEqual(refused);
    expect(await deleteRule(saved!.id, ANIL)).toEqual(refused);
    expect(await rules()).toEqual([saved]);
  });
});
