import { describe, expect, it } from "vitest";

import { autoMatch, bankEntries, lineMatch, remainderDraft, BankLineSchema, type BankEntry, type BankLine } from "./bank-match";
import { STARTER_CHART, type Book, type ChartAccount } from "./books";
import { reverseJournal, validateJournal, type Journal, type JournalLine } from "./journal";

const account = { companyId: "co-in", ledgerCode: "1100", startOn: "2026-11-01" };
const line = (id: string, date: string, amountMinor: number, description = "NEFT", reference?: string): BankLine =>
  BankLineSchema.parse({ id, createdAt: "t", updatedAt: "t", accountId: "a", importId: "i", line: 2, date, description, reference, amountMinor });
const entry = (journal: string, date: string, amountMinor: number, type = "expense", id = journal): BankEntry => ({ journal, date, amountMinor, source: { type, id }, memo: "" });
const matchedLine = (id: string, journals: string[]): BankLine => ({ ...line(id, "2026-12-01", 1), match: { journals, by: "u", at: "t" } });
const journal = (number: string, date: string, net: number, type = "expense", lines?: JournalLine[]): Journal => ({
  number,
  companyId: "co-in",
  date,
  periodId: "p",
  source: { type, id: number, key: `${type}:${number}` },
  memo: number,
  lines: lines ?? [
    { account: "1100", debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 },
    { account: "6500", debit: net < 0 ? -net : 0, credit: net > 0 ? net : 0 },
  ],
  by: "u",
  at: "t",
});
const reversal = (of: Journal, number: string, date = of.date): Journal => {
  const made = reverseJournal(of, date, "u", "wrong", []);
  if (!made.ok) throw new Error(made.error);
  return { ...made.patch.journal, number, periodId: "p" };
};
const nets = (all: Journal[], matched: string[] = []) => bankEntries(account, all, new Set(matched)).map((e) => [e.journal, e.amountMinor]);
const chosen = (lines: BankLine[], entries: BankEntry[]) => autoMatch(lines, entries).matches.map((m) => [m.lineId, m.journals]);
const chart: ChartAccount[] = [...STARTER_CHART, { ...STARTER_CHART.find((a) => a.code === "6100")!, code: "6500", name: "Bank charges" }];
const code = (c: string) => chart.find((a) => a.code === c)!;

describe("bankEntries (AC1, R2)", () => {
  it("nets the account code with a sign, drops zero nets and other companies, never gives -0", () => {
    const split = journal("S", "2026-11-05", 0, "expense", [
      { account: "1100", debit: 300, credit: 0 },
      { account: "1100", debit: 0, credit: 100 },
      { account: "6500", debit: 0, credit: 200 },
    ]);
    const zero = journal("Z", "2026-11-05", 0, "expense", [
      { account: "1100", debit: 50, credit: 0 },
      { account: "1100", debit: 0, credit: 50 },
    ]);
    const elsewhere = journal("X", "2026-11-05", 0, "expense", [
      { account: "6500", debit: 10, credit: 0 },
      { account: "2000", debit: 0, credit: 10 },
    ]);
    const sg = { ...journal("G", "2026-11-05", 999), companyId: "co-sg" };
    const out = journal("O", "2026-11-01", -500);
    const result = bankEntries(account, [split, zero, elsewhere, sg, out], new Set());
    expect(result.map((e) => [e.journal, e.amountMinor])).toEqual([["S", 200], ["O", -500]]);
    for (const e of result) expect(Object.is(e.amountMinor, -0)).toBe(false);
  });

  it("keeps a journal and its reversal when either is matched, drops both when neither is", () => {
    const j = journal("R", "2026-11-02", 700);
    const all = [j, reversal(j, "RX", "2026-11-03")];
    expect(nets(all)).toEqual([]);
    expect(nets(all, ["R", "RX"])).toEqual([["R", 700], ["RX", -700]]);
    expect(nets(all, ["RX"])).toEqual([["R", 700], ["RX", -700]]);
  });

  it("drops a pair only when both are on or after startOn", () => {
    const early = journal("E", "2026-10-30", 400);
    // Original before startOn, reversal inside: the reversal stands alone.
    expect(nets([early, reversal(early, "EX", "2026-11-02")])).toEqual([["EX", -400]]);
    // Reversal dated before startOn while the original is inside (odd data): the original stands alone.
    const inside = journal("I", "2026-11-03", 400);
    expect(nets([inside, reversal(inside, "IX", "2026-10-31")])).toEqual([["I", 400]]);
  });

  it("drops opening balances and their reversals, even when matched or when the opening is before startOn", () => {
    const opening = journal("OB", "2026-11-01", 500, "opening-balance");
    expect(nets([opening, reversal(opening, "OBX", "2026-11-04")], ["OB", "OBX"])).toEqual([]);
    const old = journal("OO", "2026-10-01", 800, "opening-balance");
    expect(nets([old, reversal(old, "OOX", "2026-11-04")], ["OOX"])).toEqual([]);
  });
});

describe("autoMatch (AC2, R5)", () => {
  it("matches 3 days before and after, not 4 days on either side", () => {
    const e = [entry("A", "2026-12-10", 500)];
    expect(chosen([line("l", "2026-12-07", 500)], e)).toEqual([["l", ["A"]]]);
    expect(chosen([line("l", "2026-12-13", 500)], e)).toEqual([["l", ["A"]]]);
    expect(chosen([line("l", "2026-12-06", 500)], e)).toEqual([]);
    expect(chosen([line("l", "2026-12-14", 500)], e)).toEqual([]);
    // Across a month end.
    expect(chosen([line("l", "2026-12-02", 500)], [entry("A", "2026-11-29", 500)])).toEqual([["l", ["A"]]]);
  });

  it("never matches a +500 line to a -500 entry", () => {
    expect(chosen([line("l", "2026-12-10", 500, "EXP-0001")], [entry("EXP-0001", "2026-12-10", -500)])).toEqual([]);
    expect(chosen([line("l", "2026-12-10", -500)], [entry("A", "2026-12-10", 500), entry("B", "2026-12-10", 250, "settlement"), entry("C", "2026-12-10", 250, "settlement")])).toEqual([]);
  });

  it("picks one of two equal entries by a reference in the description or the reference field, else leaves the line open", () => {
    const two = [entry("J1", "2026-12-10", -500, "expense", "EXP-0007"), entry("J2", "2026-12-10", -500, "expense", "EXP-0008")];
    expect(chosen([line("l", "2026-12-10", -500, "NEFT EXP-0007 rent")], two)).toEqual([["l", ["J1"]]]);
    expect(chosen([line("l", "2026-12-10", -500, "NEFT rent", "EXP-0008")], two)).toEqual([["l", ["J2"]]]);
    expect(chosen([line("l", "2026-12-10", -500, "neft exp-0007/rent")], two)).toEqual([["l", ["J1"]]]);
    const open = autoMatch([line("l", "2026-12-10", -500, "NEFT rent")], two);
    expect(open.matches).toEqual([]);
    expect(open.open[0].suggestions.map((e) => e.journal).sort()).toEqual(["J1", "J2"]);
  });

  it("does not read PMT-SG-00010 as PMT-SG-0001, in either text field", () => {
    const two = [entry("P", "2026-12-10", -500, "payment", "PMT-SG-0001"), entry("Q", "2026-12-10", -500)];
    expect(chosen([line("l", "2026-12-10", -500, "PMT-SG-00010")], two)).toEqual([]);
    expect(chosen([line("l", "2026-12-10", -500, "NEFT", "XPMT-SG-00010")], two)).toEqual([]);
    expect(chosen([line("l", "2026-12-10", -500, "NEFT", "PMT-SG-0001-2")], two)).toEqual([["l", ["P"]]]);
  });

  it("matches the STL-000001 payout group to 14,348.20 three days later", () => {
    const payout = [497769, 546589, 390462].map((n, i) => entry(`STL${i}`, "2026-12-10", n, "settlement", "STL-000001"));
    expect(chosen([line("l", "2026-12-13", 1434820)], payout)).toEqual([["l", ["STL0", "STL1", "STL2"]]]);
    expect(chosen([line("l", "2026-12-14", 1434820)], payout)).toEqual([]);
    expect(chosen([line("l", "2026-12-13", 1434819)], payout)).toEqual([]);
  });

  it("does not group a run whose payment is already matched on another line", () => {
    const run = [-100, -200, -300].map((n, i) => entry(`P${i}`, "2026-12-10", n, "payment", "PMT-SG-0002"));
    expect(chosen([line("l", "2026-12-10", -600)], run)).toEqual([["l", ["P0", "P1", "P2"]]]);
    expect(chosen([matchedLine("done", ["P2"]), line("l", "2026-12-10", -600)], run)).toEqual([]);
  });

  it("prefers the single same-amount entry over a settlement group of the same total (rule 2 runs before rule 3)", () => {
    const payout = [497769, 546589, 390462].map((n, i) => entry(`STL${i}`, "2026-12-10", n, "settlement"));
    const result = autoMatch([line("l", "2026-12-10", 1434820)], [...payout, entry("DEP", "2026-12-10", 1434820, "deposit", "DEP-0001")]);
    expect(result.matches).toEqual([{ lineId: "l", journals: ["DEP"] }]);
  });

  it("counts the journals of an already matched line as used", () => {
    const result = autoMatch([matchedLine("done", ["A"]), line("l", "2026-12-01", 100)], [entry("A", "2026-12-01", 100)]);
    expect(result.matches).toEqual([]);
    expect(result.open).toEqual([{ lineId: "l", suggestions: [] }]);
  });

  it("suggests every open entry, smallest amount gap first, then fewest days", () => {
    const many = Array.from({ length: 12 }, (_, i) => entry(`E${i}`, `2026-12-${String(10 + (i % 3)).padStart(2, "0")}`, 1000 + i * 7));
    const result = autoMatch([line("l", "2026-12-10", 5), line("m", "2026-12-10", 5)], [...many, entry("N", "2026-12-12", 5), entry("M", "2026-12-11", 5)]);
    expect(result.matches).toEqual([]);
    const s = result.open[0].suggestions.map((e) => e.journal);
    expect(s).toHaveLength(14);
    expect(s.slice(0, 3)).toEqual(["M", "N", "E0"]);
  });
});

describe("lineMatch (AC3, R4, R6)", () => {
  const entries = [entry("A", "2026-12-01", 100), entry("B", "2026-12-01", -500)];
  const check = (amountMinor: number, picked: string[], used: string[] = [], remainder?: { account?: string }) =>
    lineMatch({ amountMinor }, entries, picked, new Set(used), remainder && { ...remainder, chart });

  it("refuses a sum that is not the line, including the sign, unless a remainder account is given", () => {
    expect(check(101, ["A"])).toMatchObject({ ok: false });
    expect(check(500, ["B"])).toMatchObject({ ok: false });
    expect(check(500, ["B"], [], { account: "4900" })).toEqual({ ok: true, gap: 1000 });
    expect(check(-500, ["B"])).toEqual({ ok: true, gap: 0 });
  });

  it("refuses a journal already used on the account, even with a remainder", () => {
    expect(check(100, ["A"], ["A"])).toEqual({ ok: false, error: "A is already matched on this account." });
    expect(check(50, ["A"], ["A"], { account: "6500" })).toMatchObject({ ok: false });
  });

  it("categorises zero entries, but only with a remainder account", () => {
    expect(check(-25000, [], [], { account: "6500" })).toEqual({ ok: true, gap: -25000 });
    expect(check(-25000, [])).toMatchObject({ ok: false });
    expect(check(-25000, [], [], {})).toEqual({ ok: false, error: "Choose an account for the remainder." });
    expect(check(-25000, [], [], { account: "" })).toEqual({ ok: false, error: "Choose an account for the remainder." });
  });

  it("refuses the R6 control accounts, cash, inventory and unknown codes as the remainder; allows 6500, 6900, 4900, 2170", () => {
    for (const c of ["1250", "2000", "2100", "2300", "2400", "2410", "2500", "1100", "1110", "1120", "1300", "9999"])
      expect(check(-25000, [], [], { account: c }), c).toEqual({ ok: false, error: `A bank line cannot be posted to account ${c}.` });
    for (const c of ["6500", "6900", "4900", "2170"]) expect(check(-25000, [], [], { account: c }), c).toEqual({ ok: true, gap: -25000 });
  });
});

describe("remainderDraft (AC4, R6, §4)", () => {
  const book: Book = { companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [] };
  const l = line("bl-9", "2026-12-05", -25000, "BANK CHARGES");
  const noZero = (lines: JournalLine[]) => lines.flatMap((x) => [x.debit, x.credit]).every((v) => !Object.is(v, -0));

  it("money out debits the chosen account and credits the bank, key n=0", () => {
    const d = remainderDraft(l, account, -25000, code("6500"), 0, { by: "u", at: "t" });
    expect(d).toEqual({
      companyId: "co-in",
      date: "2026-12-05",
      source: { type: "bank-line", id: "bl-9", key: "bank-line:bl-9:0" },
      memo: "Bank line: BANK CHARGES",
      lines: [
        { account: "6500", debit: 25000, credit: 0 },
        { account: "1100", debit: 0, credit: 25000 },
      ],
      by: "u",
      at: "t",
    });
    expect(noZero(d.lines)).toBe(true);
    expect(validateJournal(d, book, chart)).toBeUndefined();
  });

  it("money in debits the bank and credits 4900, key n=2", () => {
    const d = remainderDraft(l, account, 4000, code("4900"), 2, { by: "u", at: "t" });
    expect(d.source).toEqual({ type: "bank-line", id: "bl-9", key: "bank-line:bl-9:2" });
    expect(d.lines).toEqual([
      { account: "1100", debit: 4000, credit: 0 },
      { account: "4900", debit: 0, credit: 4000 },
    ]);
    expect(noZero(d.lines)).toBe(true);
    expect(validateJournal(d, book, chart)).toBeUndefined();
  });

  it("keeps a store only on a co-in income or expense line", () => {
    const store = { by: "u", at: "t", storeId: "store-1" };
    expect(remainderDraft(l, account, -100, code("6900"), 0, store).lines[0]).toEqual({ account: "6900", debit: 100, credit: 0, locationId: "store-1" });
    expect(remainderDraft(l, { ...account, companyId: "co-sg" }, -100, code("6500"), 0, store).lines[0]).not.toHaveProperty("locationId");
    expect(remainderDraft(l, account, -100, code("2170"), 0, store).lines[0]).not.toHaveProperty("locationId");
    for (const x of remainderDraft(l, account, 100, code("4900"), 1, store).lines) {
      if (x.account === "1100") expect(x).not.toHaveProperty("locationId");
      else expect(x.locationId).toBe("store-1");
    }
  });
});
