import { describe, expect, it } from "vitest";

import { chartFrom, type Account } from "./chart";
import { openingAccounts, openingDraft, type OpeningRow } from "./opening";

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
  rec({ id: "bh", code: "1600", name: "Deposits" }),
  rec({ id: "bc", code: "1610", name: "Rent deposit", parentId: "bh" }),
]);
const row = (account: string, debit = "", credit = ""): OpeningRow => ({ account, debit, credit });
const base = { companyId: "co-in", currency: "INR", date: "2026-11-01", n: 1 };
const draft = (rows: OpeningRow[], o: Partial<typeof base> = {}) => openingDraft({ ...base, ...o, rows }, chart);
const BAD = "1100 Bank: enter an amount like 50000 or 50000.50.";
const linesOf = (out: ReturnType<typeof draft>) => {
  if (!("draft" in out)) throw new Error(`expected a draft, got ${JSON.stringify(out)}`);
  return out.draft.lines;
};

describe("openingDraft amount text (R1.2)", () => {
  it.each(["1,000", "-5", "1.234", "1e3", ".5", "5.", "+5", "1 000", "abc", "0x10"])("refuses %j as a debit", (text) => {
    expect(draft([row("1100", text), row("3000", "", "5")])).toEqual({ problems: [BAD] });
  });

  it("refuses bad text on the credit side as well", () => {
    expect(draft([row("1100", "", "1,000")])).toEqual({ problems: [BAD] });
  });

  it("accepts the smallest and two-decimal amounts, leading zeros and surrounding spaces", () => {
    const lines = linesOf(draft([row("1100", "0.01"), row("1300", " 007 "), row("1400", "1.5\t"), row("3000", "", "\u00a08.51 ")]));
    expect(lines).toEqual([
      { account: "1100", debit: 1, credit: 0 },
      { account: "1300", debit: 700, credit: 0 },
      { account: "1400", debit: 150, credit: 0 },
      { account: "3000", debit: 0, credit: 851 },
    ]);
  });

  it("treats a zero on the other side as blank, so 0 / 100 is a credit, not 'both'", () => {
    const lines = linesOf(draft([row("1100", "100", "0"), row("3000", "0.00", "100")]));
    expect(lines).toEqual([
      { account: "1100", debit: 10000, credit: 0 },
      { account: "3000", debit: 0, credit: 10000 },
    ]);
  });

  it("says 'not both' for the smallest amounts on both sides", () => {
    expect(draft([row("1100", "0.01", "0.01")])).toEqual({ problems: ["1100 Bank: enter a debit or a credit, not both."] });
  });

  it("refuses a too-large amount with the amount sentence instead of throwing", () => {
    expect(() => draft([row("1100", "99999999999999999999")])).not.toThrow();
    expect(draft([row("1100", "99999999999999999999")])).toEqual({ problems: [BAD] });
  });
});

describe("openingDraft accounts and ordering (R1.1, R1.3, R1.4)", () => {
  it("lists every bad row in code order: unknown, heading, retired, income, expense, amount, both", () => {
    const out = draft([
      row("6300", "5"),
      row("4999", "5"),
      row("1500", "5"),
      row("4000", "5"),
      row("5000", "5"),
      row("2000", "", "12a"),
      row("1100", "1", "1"),
      row("3000", "", "5"),
    ]);
    expect(out).toEqual({
      problems: [
        "1100 Bank: enter a debit or a credit, not both.",
        "1500 Old deposit is retired.",
        "2000 Trade payables: enter an amount like 50000 or 50000.50.",
        "4000 Sales store is an income account; opening balances use asset, liability and equity accounts.",
        "Account 4999 is not in the chart.",
        "5000 COGS is an expense account; opening balances use asset, liability and equity accounts.",
        "6300 Store running costs is a heading; enter its accounts.",
      ],
    });
  });

  it("refuses a balance-sheet heading but takes its child account", () => {
    expect(draft([row("1600", "5"), row("3000", "", "5")])).toEqual({ problems: ["1600 Deposits is a heading; enter its accounts."] });
    expect(linesOf(draft([row("1610", "5"), row("3000", "", "5")])).map((l) => l.account)).toEqual(["1610", "3000"]);
  });

  it("ignores a blank row even when its account is unknown or retired", () => {
    expect(draft([row("4999"), row("1500", " ", "  ")])).toEqual({ problems: ["Enter at least one opening balance."] });
  });

  it("checks a zero-amount row's account (text was entered) but adds no line for it", () => {
    expect(draft([row("4999", "0")])).toEqual({ problems: ["Account 4999 is not in the chart."] });
    expect(linesOf(draft([row("1100", "5"), row("1300", "0"), row("3000", "", "5")])).map((l) => l.account)).toEqual(["1100", "3000"]);
  });

  it("skips the balance check while any row is bad", () => {
    const out = draft([row("1100", "100"), row("2000", "", "1.234")]);
    expect(out).toEqual({ problems: ["2000 Trade payables: enter an amount like 50000 or 50000.50."] });
  });

  it("puts n in the source key and leaves by and at to the caller", () => {
    const a = draft([row("1100", "5"), row("3000", "", "5")], { n: 1 });
    const b = draft([row("1100", "5"), row("3000", "", "5")], { n: 3 });
    if (!("draft" in a) || !("draft" in b)) throw new Error("expected drafts");
    expect(a.draft.source).toEqual({ type: "opening-balance", id: "co-in", key: "opening-balance:co-in:1" });
    expect(b.draft.source).toEqual({ type: "opening-balance", id: "co-in", key: "opening-balance:co-in:3" });
    expect(b.draft).not.toHaveProperty("by");
    expect(b.draft).not.toHaveProperty("at");
  });
});

describe("openingDraft balance (R1.5) in SGD", () => {
  it("names both totals and the difference with S$ and en-SG grouping", () => {
    const out = draft([row("1100", "1234567.89"), row("2000", "", "1000000"), row("3000", "", "4567.89")], { currency: "SGD", companyId: "co-sg" });
    expect(out).toEqual({
      problems: ["Debits S$1,234,567.89 and credits S$1,004,567.89 differ by S$230,000.00. Opening balances must balance."],
    });
  });

  it("reports the difference as positive when credits are larger", () => {
    expect(draft([row("1100", "10"), row("3000", "", "10.01")], { currency: "SGD" })).toEqual({
      problems: ["Debits S$10.00 and credits S$10.01 differ by S$0.01. Opening balances must balance."],
    });
  });
});

describe("openingAccounts", () => {
  it("still lists the system balance-sheet accounts, sorted, without the retired or heading ones", () => {
    const codes = openingAccounts(chart).map((c) => c.code);
    expect(codes).toEqual([...codes].sort());
    expect(codes).not.toContain("1600");
    expect(codes).toContain("1610");
    expect(codes).not.toContain("1500");
    expect(openingAccounts([])).toEqual([]);
  });
});
