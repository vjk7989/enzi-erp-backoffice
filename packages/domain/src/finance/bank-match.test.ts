import { describe, expect, it } from "vitest";

import { autoMatch, bankEntries, lineMatch, remainderDraft, BankLineSchema, type BankEntry, type BankLine } from "./bank-match";
import { STARTER_CHART, type Book } from "./books";
import { reverseJournal, validateJournal, type Journal } from "./journal";

const account = { companyId: "co-in", ledgerCode: "1100", startOn: "2026-11-01" };
const line = (id: string, date: string, amountMinor: number, description = "x", reference?: string): BankLine =>
  BankLineSchema.parse({ id, createdAt: "t", updatedAt: "t", accountId: "a", importId: "i", line: 2, date, description, reference, amountMinor });
const entry = (journal: string, date: string, amountMinor: number, type = "expense", id = journal): BankEntry => ({ journal, date, amountMinor, source: { type, id }, memo: "" });
const journal = (number: string, date: string, net: number, type = "expense"): Journal => ({
  number,
  companyId: "co-in",
  date,
  periodId: "p",
  source: { type, id: number, key: `${type}:${number}` },
  memo: number,
  lines: [
    { account: "1100", debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 },
    { account: "6500", debit: net < 0 ? -net : 0, credit: net > 0 ? net : 0 },
  ],
  by: "u",
  at: "t",
});
const reversal = (of: Journal, number: string): Journal => {
  const made = reverseJournal(of, of.date, "u", "wrong", []);
  if (!made.ok) throw new Error(made.error);
  return { ...made.patch.journal, number, periodId: "p" };
};
// 6500 is seeded on top of the starter chart.
const chart = [...STARTER_CHART, { ...STARTER_CHART.find((a) => a.code === "6100")!, code: "6500", name: "Bank charges" }];
const chosen = (lines: BankLine[], entries: BankEntry[]) => autoMatch(lines, entries).matches.map((m) => [m.lineId, m.journals]);

describe("bankEntries", () => {
  it("leaves out early, opening and unmatched reversed journals", () => {
    const opening = journal("O", "2026-11-01", 500, "opening-balance");
    const reversed = journal("R", "2026-11-02", 700);
    const all = [journal("E", "2026-10-31", 100), journal("K", "2026-11-03", -250), opening, reversal(opening, "OX"), reversed, reversal(reversed, "RX")];
    expect(bankEntries(account, all, new Set()).map((e) => [e.journal, e.amountMinor])).toEqual([["K", -250]]);
    expect(bankEntries(account, all, new Set(["R"])).map((e) => [e.journal, e.amountMinor])).toEqual([["K", -250], ["R", 700], ["RX", -700]]);
  });
});

describe("autoMatch", () => {
  it("matches to day 3 and not day 4, and leaves equal candidates open", () => {
    expect(chosen([line("l", "2026-12-04", 5)], [entry("A", "2026-12-01", 5)])).toEqual([["l", ["A"]]]);
    expect(chosen([line("l", "2026-12-05", 5)], [entry("A", "2026-12-01", 5)])).toEqual([]);
    expect(chosen([line("l", "2026-12-01", 5)], [entry("A", "2026-12-01", 5), entry("B", "2026-12-01", 5)])).toEqual([]);
    expect(chosen([line("l", "2026-12-01", 5), line("m", "2026-12-01", 5)], [entry("A", "2026-12-01", 5)])).toEqual([]);
  });

  it("uses a source id only as a whole token", () => {
    const entries = [entry("A", "2026-12-01", -5, "payment", "PMT-SG-0001"), entry("B", "2026-12-01", -5)];
    expect(chosen([line("l", "2026-12-01", -5, "NEFT PMT-SG-00010")], entries)).toEqual([]);
    expect(chosen([line("l", "2026-12-01", -5, "NEFT", "pmt-sg-0001-1")], entries)).toEqual([["l", ["A"]]]);
  });

  it("groups one payout date's settlements, or one run's payments", () => {
    const payout = [497769, 546589, 390462].map((n, i) => entry(`S${i}`, "2026-12-10", n, "settlement"));
    expect(chosen([line("l", "2026-12-11", 1434820)], payout)).toEqual([["l", ["S0", "S1", "S2"]]]);
    const run = [entry("P1", "2026-12-10", -100, "payment", "PMT-SG-0001"), entry("P2", "2026-12-10", -200, "payment", "PMT-SG-0001")];
    expect(chosen([line("l", "2026-12-10", -300)], run)).toEqual([["l", ["P1", "P2"]]]);
  });

  it("skips taken journals and suggests by gap then days", () => {
    const taken = { ...line("t", "2026-12-01", 5), match: { journals: ["A"], by: "u", at: "t" } };
    const entries = [entry("A", "2026-12-01", 100), entry("B", "2026-12-09", 90), entry("C", "2026-12-02", 90), entry("D", "2026-12-01", 99)];
    const result = autoMatch([taken, line("l", "2026-12-01", 100)], entries);
    expect(result.matches).toEqual([]);
    expect(result.open).toHaveLength(1);
    expect(result.open[0].suggestions.map((e) => e.journal)).toEqual(["D", "C", "B"]);
  });
});

describe("lineMatch", () => {
  const entries = [entry("A", "2026-12-01", 100)];
  const check = (amountMinor: number, picked: string[], used: string[] = [], account?: string | null) =>
    lineMatch({ amountMinor }, entries, picked, new Set(used), account === undefined ? undefined : { account: account ?? undefined, chart });

  it("needs the sum to be the line, or an allowed remainder account", () => {
    expect(check(100, ["A"])).toEqual({ ok: true, gap: 0 });
    expect(check(75, ["A"], [], "6500")).toEqual({ ok: true, gap: -25 });
    expect(check(-25, [], [], "6500")).toEqual({ ok: true, gap: -25 });
    expect(check(75, ["A"])).toMatchObject({ ok: false });
    expect(check(75, ["A"], [], null)).toMatchObject({ error: "Choose an account for the remainder." });
    expect(check(75, ["A"], [], "2000")).toMatchObject({ ok: false });
    expect(check(100, ["A"], ["A"])).toMatchObject({ error: "A is already matched on this account." });
    expect(check(200, ["A", "A"])).toMatchObject({ ok: false });
    expect(check(100, ["Z"])).toMatchObject({ ok: false });
  });
});

describe("remainderDraft", () => {
  const book: Book = { companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [] };
  const by = { by: "u", at: "t", storeId: "store-1" };
  const l = line("bl-1", "2026-12-05", -25000, "BANK CHARGES");
  const code = (c: string) => chart.find((a) => a.code === c)!;

  it("posts money out and money in, keyed by step, and passes validation", () => {
    const out = remainderDraft(l, account, -25000, code("6500"), 0, by);
    expect(out.source).toEqual({ type: "bank-line", id: "bl-1", key: "bank-line:bl-1:0" });
    expect(out.date).toBe("2026-12-05");
    expect(out.lines).toEqual([
      { account: "6500", debit: 25000, credit: 0, locationId: "store-1" },
      { account: "1100", debit: 0, credit: 25000 },
    ]);
    const into = remainderDraft(l, account, 40, code("4900"), 1, by);
    expect(into.lines).toEqual([
      { account: "1100", debit: 40, credit: 0 },
      { account: "4900", debit: 0, credit: 40, locationId: "store-1" },
    ]);
    for (const j of [out, into]) expect(validateJournal(j, book, chart)).toBeUndefined();
  });

  it("drops the store outside India income and expense", () => {
    expect(remainderDraft(l, account, -1, code("2170"), 0, by).lines[0].locationId).toBeUndefined();
    expect(remainderDraft(l, { ...account, companyId: "co-sg" }, -1, code("6500"), 0, by).lines[0].locationId).toBeUndefined();
  });
});
