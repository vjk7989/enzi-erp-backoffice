import { describe, expect, it } from "vitest";

import { chartFrom, type Account } from "./chart";
import type { Journal } from "./journal";
import { openingAccounts, openingCount, openingDraft, openingJournal, type OpeningRow } from "./opening";

const rec = (o: Partial<Account> & { id: string; code: string }): Account => ({
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  name: "Thing",
  type: "asset",
  subType: "current-asset",
  status: "active",
  ...o,
});
const chart = chartFrom([
  rec({ id: "h", code: "6300", name: "Store running costs", type: "expense", subType: "operating-expense" }),
  rec({ id: "c", code: "6310", name: "Store power", type: "expense", subType: "operating-expense", parentId: "h" }),
  rec({ id: "o", code: "1500", name: "Old deposit", status: "retired" }),
]);
const row = (account: string, debit = "", credit = ""): OpeningRow => ({ account, debit, credit });
const base = { companyId: "co-in", currency: "INR", date: "2026-11-01", n: 1 };
const draft = (rows: OpeningRow[], o: Partial<typeof base> = {}) => openingDraft({ ...base, ...o, rows }, chart);

describe("openingAccounts", () => {
  it("lists active balance-sheet accounts in code order, no headings, retired, income or expense", () => {
    const list = openingAccounts(chart);
    const codes = list.map((c) => c.code);
    expect(codes).toEqual([...codes].sort());
    expect(codes).not.toContain("1500");
    expect(codes).not.toContain("4000");
    expect(codes).not.toContain("6300");
    expect(list.every((c) => ["asset", "liability", "equity"].includes(c.type))).toBe(true);
    expect(codes).toContain("3100");
  });
  it("drops a heading even when it is a balance-sheet account", () => {
    const c = chartFrom([rec({ id: "h", code: "1600", name: "Deposits" }), rec({ id: "k", code: "1610", name: "Rent deposit", parentId: "h" })]);
    const codes = openingAccounts(c).map((x) => x.code);
    expect(codes).not.toContain("1600");
    expect(codes).toContain("1610");
  });
});

describe("openingDraft", () => {
  const example = [row("1100", "800000"), row("1300", "450000"), row("2000", "", "300000"), row("3000", "", "1000000")];
  it("refuses an unbalanced entry with both totals and the difference", () => {
    expect(draft(example)).toEqual({
      problems: ["Debits \u20b912,50,000.00 and credits \u20b913,00,000.00 differ by \u20b950,000.00. Opening balances must balance."],
    });
  });
  it("posts the balanced example as one dated journal with 5 lines", () => {
    const out = draft([...example, row("3100", "50000")]);
    if (!("draft" in out)) throw new Error("expected a draft");
    expect(out.draft.date).toBe("2026-11-01");
    expect(out.draft.memo).toBe("Opening balances");
    expect(out.draft.source).toEqual({ type: "opening-balance", id: "co-in", key: "opening-balance:co-in:1" });
    expect(out.draft.lines.map((l) => l.account)).toEqual(["1100", "1300", "2000", "3000", "3100"]);
    expect(out.draft.lines[0]).toEqual({ account: "1100", debit: 80000000, credit: 0 });
    expect(out.draft.lines[3]).toEqual({ account: "3000", debit: 0, credit: 100000000 });
  });
  it("sorts rows by code and uses n in the key", () => {
    const out = draft([row("3000", "", "100.50"), row("1100", "100.5")], { n: 2 });
    if (!("draft" in out)) throw new Error("expected a draft");
    expect(out.draft.lines.map((l) => l.account)).toEqual(["1100", "3000"]);
    expect(out.draft.lines[0]!.debit).toBe(10050);
    expect(out.draft.source).toMatchObject({ key: "opening-balance:co-in:2" });
  });
  it("uses S$ for SGD", () => {
    expect(draft([row("1100", "1200")], { currency: "SGD" })).toEqual({
      problems: ["Debits S$1,200.00 and credits S$0.00 differ by S$1,200.00. Opening balances must balance."],
    });
  });
  it("says what the account problem is, in the exact sentences", () => {
    expect(draft([row("4999", "5")])).toEqual({ problems: ["Account 4999 is not in the chart."] });
    expect(draft([row("4000", "5")])).toEqual({
      problems: ["4000 Sales store is an income account; opening balances use asset, liability and equity accounts."],
    });
    expect(draft([row("5000", "5")])).toMatchObject({ problems: [expect.stringContaining("is an expense account; opening balances use")] });
    expect(draft([row("6300", "5")])).toEqual({ problems: ["6300 Store running costs is a heading; enter its accounts."] });
    expect(draft([row("1500", "5")])).toEqual({ problems: ["1500 Old deposit is retired."] });
  });
  it("refuses bad text and both sides", () => {
    expect(draft([row("1100", "12a")])).toEqual({ problems: ["1100 Bank: enter an amount like 50000 or 50000.50."] });
    expect(draft([row("1100", "1.234")])).toEqual({ problems: ["1100 Bank: enter an amount like 50000 or 50000.50."] });
    expect(draft([row("1100", "-5")])).toEqual({ problems: ["1100 Bank: enter an amount like 50000 or 50000.50."] });
    expect(draft([row("1100", "100", "100")])).toEqual({ problems: ["1100 Bank: enter a debit or a credit, not both."] });
  });
  it("lists every bad row in code order and skips the balance check", () => {
    expect(draft([row("2000", "", "1.234"), row("1100", "12a"), row("3000", "", "5")])).toEqual({
      problems: ["1100 Bank: enter an amount like 50000 or 50000.50.", "2000 Trade payables: enter an amount like 50000 or 50000.50."],
    });
  });
  it("trims input and ignores blank and zero rows", () => {
    expect(draft([])).toEqual({ problems: ["Enter at least one opening balance."] });
    expect(draft([row("1100", "  "), row("2000", "0", "0.00")])).toEqual({ problems: ["Enter at least one opening balance."] });
    const out = draft([row(" 1100 ", " 10 "), row("3000", "", " 10 "), row("2000")]);
    if (!("draft" in out)) throw new Error("expected a draft");
    expect(out.draft.lines).toHaveLength(2);
  });
});

const jn = (number: string, o: Partial<Journal>): Journal => ({
  number,
  companyId: "co-in",
  date: "2026-11-01",
  periodId: "p",
  source: { type: "opening-balance", id: "co-in", key: `opening-balance:co-in:${number}` },
  memo: "Opening balances",
  lines: [],
  by: "u",
  at: "2026-11-01",
  ...o,
});

describe("openingJournal and openingCount", () => {
  const first = jn("JE-IN-1", {});
  const reversal = jn("JE-IN-2", { source: "manual", reversalOf: "JE-IN-1" });
  const second = jn("JE-IN-3", {});
  it("finds the unreversed opening journal of the book only", () => {
    expect(openingJournal([first], "co-in")).toBe(first);
    expect(openingJournal([first], "co-sg")).toBeUndefined();
    expect(openingJournal([first, reversal], "co-in")).toBeUndefined();
    expect(openingJournal([first, reversal, second], "co-in")).toBe(second);
    expect(openingJournal([jn("X", { source: "manual" })], "co-in")).toBeUndefined();
  });
  it("counts reversed ones too", () => {
    expect(openingCount([], "co-in")).toBe(0);
    expect(openingCount([first, reversal], "co-in")).toBe(1);
    expect(openingCount([first, reversal, second], "co-in")).toBe(2);
    expect(openingCount([first], "co-sg")).toBe(0);
  });
});
