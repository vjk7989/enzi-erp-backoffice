import { describe, expect, it } from "vitest";

import { USER_ROLES } from "../masters";
import type { Actor } from "../procurement/requisition";
import { account, BookSchema, bookProblem, confirmSetting, STARTER_CHART, type Book, type SettingKey } from "./books";
import { bookPeriods, fiscalYearPeriods, periodOf, type Period } from "./calendar";
import { closeBlockers, postingRefusal, reopenProblem } from "./periods";

/** docs/plan.md Phase 6 "Starter chart", verbatim. */
const PLAN_CHART: readonly [string, string][] = [
  ["1100", "Bank"],
  ["1110", "Cash in transit"],
  ["1120", "Till cash"],
  ["1130", "Card/UPI clearing"],
  ["1140", "Gateway clearing"],
  ["1250", "IC receivable"],
  ["1300", "Inventory finished goods"],
  ["1310", "Inventory raw materials"],
  ["1320", "Goods in transit (SG)"],
  ["1400", "GST input"],
  ["1410", "Import IGST recoverable"],
  ["2000", "Trade payables"],
  ["2100", "GRNI"],
  ["2150", "Accrued freight"],
  ["2160", "Customs duty payable"],
  ["2170", "TDS payable"],
  ["2200", "CGST output"],
  ["2210", "SGST output"],
  ["2220", "IGST output"],
  ["2300", "Customer advances"],
  ["2400", "Store credit liability"],
  ["2410", "Points liability"],
  ["2500", "IC payable"],
  ["3000", "Share capital"],
  ["3100", "Retained earnings"],
  ["4000", "Sales store"],
  ["4010", "Sales online"],
  ["4050", "Sales returns"],
  ["4100", "IC sales"],
  ["4200", "Penalty and claims income"],
  ["4900", "Exchange gain"],
  ["5000", "COGS"],
  ["5010", "IC cost of sales"],
  ["5100", "Purchase price variance"],
  ["6000", "Loyalty points expense"],
  ["6100", "Gateway fees"],
  ["6200", "Cash over/short"],
  ["6900", "Exchange loss"],
  ["5300", "Stock shrinkage"],
  ["1330", "Work in progress"],
  ["6010", "Goodwill to customers"],
  ["6210", "Store petty expenses"],
  ["1200", "Trade receivables"],
  ["4020", "Sales business"],
  ["6600", "Bad debts"],
];

const book: Book = {
  companyId: "co-in",
  currency: "INR",
  fiscalStartMonth: 4,
  status: "active",
  settings: [
    { key: "transferMarkupPct", value: 10, status: "placeholder" },
    { key: "importIgstRecoverable", value: true, status: "placeholder" },
  ],
};
const actor = (role: Actor["role"]): Actor => ({ id: `u-${role}`, name: `N ${role}`, role });
const founder = actor("founder");
const fin = actor("finance");
const facts = { today: "2027-12-14", pending: 0, drafts: 0, exceptions: 0, placeholders: 0 };
const close = (p: Period): Period => ({ ...p, status: "closed" });

describe("STARTER_CHART edges", () => {
  it("matches the plan's 45 codes and names in order (5300 appended by E9.1, 1330 by E18.2, 6010 and 6210 by E35.1, then 1200, 4020 and 6600 by E25.4)", () => {
    expect(STARTER_CHART.map((c) => [c.code, c.name])).toEqual(PLAN_CHART);
  });
  it("has unique 4-digit codes", () => {
    const codes = STARTER_CHART.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^\d{4}$/);
  });
  it("types follow the leading digit (1 asset, 2 liability, 3 equity, 4 income, 5/6 expense)", () => {
    const byDigit: Record<string, string> = { "1": "asset", "2": "liability", "3": "equity", "4": "income", "5": "expense", "6": "expense" };
    for (const c of STARTER_CHART) expect(c.type, c.code).toBe(byDigit[c.code[0]]);
  });
  it("normal side is debit for assets/expenses and credit for liabilities/equity/income, except contra 4050", () => {
    for (const c of STARTER_CHART) {
      const expected = c.code === "4050" || c.type === "asset" || c.type === "expense" ? "debit" : "credit";
      expect(c.normal, c.code).toBe(expected);
    }
  });
  it("4900 exchange gain is income/credit; 4050 sales returns is income with a debit normal side (contra)", () => {
    expect(account("4900")).toMatchObject({ type: "income", normal: "credit" });
    expect(account("4050")).toMatchObject({ type: "income", normal: "debit" });
  });
  it("the chart and every entry are frozen", () => {
    expect(Object.isFrozen(STARTER_CHART)).toBe(true);
    for (const c of STARTER_CHART) expect(Object.isFrozen(c), c.code).toBe(true);
    expect(Object.isFrozen(account("1100"))).toBe(true);
  });
  it.each(["", " 1100", "1100 ", "01100", "110", "9999", "1101"])("account(%j) refuses", (code) => {
    expect(() => account(code)).toThrow(/not in the chart/);
  });
});

describe("BookSchema and bookProblem edges", () => {
  it("accepts fiscalStartMonth 1 and 12, refuses 0, 13 and 4.5", () => {
    expect(BookSchema.safeParse({ ...book, fiscalStartMonth: 1 }).success).toBe(true);
    expect(BookSchema.safeParse({ ...book, fiscalStartMonth: 12 }).success).toBe(true);
    for (const m of [0, 13, 4.5]) expect(BookSchema.safeParse({ ...book, fiscalStartMonth: m }).success).toBe(false);
  });
  it("refuses a blank companyId/currency, an unknown status and an unknown setting key", () => {
    expect(BookSchema.safeParse({ ...book, companyId: "" }).success).toBe(false);
    expect(BookSchema.safeParse({ ...book, currency: "" }).success).toBe(false);
    expect(BookSchema.safeParse({ ...book, status: "closed" }).success).toBe(false);
    expect(BookSchema.safeParse({ ...book, settings: [{ key: "vat", value: 1, status: "placeholder" }] }).success).toBe(false);
  });
  it("draft book is not set up; active book has no problem", () => {
    expect(bookProblem({ ...book, status: "draft" })).toMatch(/not set up/);
    expect(bookProblem(book)).toBeUndefined();
  });
});

describe("confirmSetting edges", () => {
  it.each(USER_ROLES.map((r) => [r]))("role %s", (role) => {
    const r = confirmSetting(book, "transferMarkupPct", 12, actor(role), "Adviser ok", "2026-12-14");
    expect(r.ok).toBe(role === "finance" || role === "founder");
    if (!r.ok) expect(r.error).toMatch(/finance or the founder/);
  });
  it("checks the role before the note", () => {
    const r = confirmSetting(book, "transferMarkupPct", 12, actor("auditor"), "", "bad");
    expect(r).toEqual({ ok: false, error: "Only finance or the founder can confirm a setting." });
  });
  it.each(["", " ", "\t\n "])("refuses a blank note %j", (note) => {
    const r = confirmSetting(book, "transferMarkupPct", 12, fin, note, "2026-12-14");
    expect(r.ok).toBe(false);
  });
  it.each(["", "2026-02-29", "2026-13-01", "14-12-2026", "2026-12-14T00:00", "2026-1-05"])("refuses date %j", (on) => {
    const r = confirmSetting(book, "transferMarkupPct", 12, fin, "ok", on);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/YYYY-MM-DD/);
  });
  it("accepts a leap day", () => {
    expect(confirmSetting(book, "transferMarkupPct", 12, fin, "ok", "2028-02-29").ok).toBe(true);
  });
  it("refuses an unknown key", () => {
    const r = confirmSetting(book, "vatPct" as unknown as SettingKey, 1, fin, "ok", "2026-12-14");
    expect(r).toEqual({ ok: false, error: "vatPct is not a book setting." });
  });
  it("replaces in place: sets confirmed, by, on, trimmed note; keeps the other setting and order", () => {
    const r = confirmSetting(book, "transferMarkupPct", 15, founder, "  Adviser email  ", "2026-12-14");
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.settings).toEqual([
      { key: "transferMarkupPct", value: 15, status: "confirmed", confirmedBy: founder.name, confirmedOn: "2026-12-14", note: "Adviser email" },
      book.settings[1],
    ]);
  });
  it("appends a setting the book does not have yet", () => {
    const r = confirmSetting({ ...book, settings: [] }, "importIgstRecoverable", false, fin, "ok", "2026-12-14");
    if (!r.ok) throw new Error(r.error);
    expect(r.patch.settings).toHaveLength(1);
    expect(r.patch.settings[0]).toMatchObject({ key: "importIgstRecoverable", value: false, status: "confirmed" });
  });
  it("does not mutate the input book", () => {
    const snapshot = structuredClone(book);
    confirmSetting(book, "transferMarkupPct", 20, fin, "ok", "2026-12-14");
    expect(book).toEqual(snapshot);
  });
  it.each([0, 0.5, 10, 100])("transferMarkupPct %s is accepted (finite 0-100)", (v) => {
    expect(confirmSetting(book, "transferMarkupPct", v, fin, "ok", "2026-12-14").ok).toBe(true);
  });
  it.each([-0.01, -5, 100.01, 1000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, true, false])(
    "transferMarkupPct %s is refused",
    (v) => {
      expect(confirmSetting(book, "transferMarkupPct", v, fin, "ok", "2026-12-14").ok).toBe(false);
    },
  );
  it.each([true, false])("importIgstRecoverable %s is accepted", (v) => {
    expect(confirmSetting(book, "importIgstRecoverable", v, fin, "ok", "2026-12-14").ok).toBe(true);
  });
  it.each([0, 1, Number.NaN])("importIgstRecoverable %s (not boolean) is refused", (v) => {
    expect(confirmSetting(book, "importIgstRecoverable", v, fin, "ok", "2026-12-14").ok).toBe(false);
  });
  it("a refused value leaves the input untouched", () => {
    const snapshot = structuredClone(book);
    confirmSetting(book, "transferMarkupPct", 1000, fin, "ok", "2026-12-14");
    expect(book).toEqual(snapshot);
  });
});

describe("fiscalYearPeriods edges", () => {
  const ends = (startMonth: number, fy: number) => fiscalYearPeriods(startMonth, fy).map((p) => p.end);
  it("start 4, FY 2027: Apr 2027 .. Mar 2028 with Feb 2028 = 29", () => {
    const ps = fiscalYearPeriods(4, 2027);
    expect(ps).toHaveLength(12);
    expect(ps[0]).toEqual({ fiscalYear: 2027, no: 1, start: "2027-04-01", end: "2027-04-30" });
    expect(ps[10]).toEqual({ fiscalYear: 2027, no: 11, start: "2028-02-01", end: "2028-02-29" });
    expect(ps[11].end).toBe("2028-03-31");
  });
  it("start 4, FY 2026: Feb 2027 = 28", () => {
    expect(ends(4, 2026)[10]).toBe("2027-02-28");
  });
  it("start 1, FY 2028: one calendar year, Feb = 29, Dec ends 31", () => {
    expect(ends(1, 2028)).toEqual([
      "2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30", "2028-05-31", "2028-06-30",
      "2028-07-31", "2028-08-31", "2028-09-30", "2028-10-31", "2028-11-30", "2028-12-31",
    ]);
  });
  it("start 12, FY 2027: Dec 2027 then Jan..Nov 2028, all fiscalYear 2027", () => {
    const ps = fiscalYearPeriods(12, 2027);
    expect(ps[0].start).toBe("2027-12-01");
    expect(ps[1].start).toBe("2028-01-01");
    expect(ps[2].end).toBe("2028-02-29");
    expect(ps[11]).toMatchObject({ no: 12, start: "2028-11-01", end: "2028-11-30" });
    expect(ps.every((p) => p.fiscalYear === 2027)).toBe(true);
  });
  it("century rule: Feb 2100 = 28, Feb 2000 = 29", () => {
    expect(ends(4, 2099)[10]).toBe("2100-02-28");
    expect(ends(4, 1999)[10]).toBe("2000-02-29");
  });
  it.each([1, 4, 12])("start %i: contiguous, no gaps, next FY starts the day after", (m) => {
    const ps = fiscalYearPeriods(m, 2027);
    for (let i = 1; i < 12; i++) {
      const prevEnd = new Date(`${ps[i - 1].end}T00:00:00Z`);
      prevEnd.setUTCDate(prevEnd.getUTCDate() + 1);
      expect(prevEnd.toISOString().slice(0, 10)).toBe(ps[i].start);
    }
    const last = new Date(`${ps[11].end}T00:00:00Z`);
    last.setUTCDate(last.getUTCDate() + 1);
    expect(last.toISOString().slice(0, 10)).toBe(fiscalYearPeriods(m, 2028)[0].start);
  });
  it("accepts FY 1900 and 9998, refuses 1899, 9999 and non-integers", () => {
    expect(fiscalYearPeriods(4, 1900)).toHaveLength(12);
    expect(fiscalYearPeriods(12, 9998)[11].end).toBe("9999-11-30");
    for (const fy of [1899, 9999, 2027.5, Number.NaN]) expect(() => fiscalYearPeriods(4, fy)).toThrow(RangeError);
  });
  it.each([0, 13, -1, 4.5, Number.NaN])("refuses start month %s", (m) => {
    expect(() => fiscalYearPeriods(m, 2027)).toThrow(RangeError);
  });
});

describe("bookPeriods and periodOf edges", () => {
  it("ids are <co>-<FY>-<nn>, zero-padded 01..12, open, empty reopens", () => {
    const ps = bookPeriods("co-sg", 4, 2027);
    expect(ps.map((p) => p.id)).toEqual(Array.from({ length: 12 }, (_, i) => `co-sg-2027-${String(i + 1).padStart(2, "0")}`));
    expect(ps.every((p) => p.status === "open" && p.reopens.length === 0 && p.companyId === "co-sg")).toBe(true);
  });
  it("FY in the id is the start year even for periods in the next calendar year", () => {
    const ps = bookPeriods("co-in", 4, 2027);
    expect(ps[11]).toMatchObject({ id: "co-in-2027-12", start: "2028-03-01" });
  });
  it("reopens arrays are not shared between periods", () => {
    const ps = bookPeriods("co-in", 4, 2027);
    expect(ps[0].reopens).not.toBe(ps[1].reopens);
  });
  it("finds the period on its first and last day; undefined just outside", () => {
    const ps = bookPeriods("co-in", 4, 2027);
    expect(periodOf(ps, "2027-04-01")?.id).toBe("co-in-2027-01");
    expect(periodOf(ps, "2027-04-30")?.id).toBe("co-in-2027-01");
    expect(periodOf(ps, "2027-05-01")?.id).toBe("co-in-2027-02");
    expect(periodOf(ps, "2028-02-29")?.id).toBe("co-in-2027-11");
    expect(periodOf(ps, "2028-03-31")?.id).toBe("co-in-2027-12");
    expect(periodOf(ps, "2027-03-31")).toBeUndefined();
    expect(periodOf(ps, "2028-04-01")).toBeUndefined();
  });
  it.each(["", "2027-4-01", "2027-02-29", "2027-06-31", "not a date"])("bad date %j gives undefined", (d) => {
    expect(periodOf(bookPeriods("co-in", 4, 2027), d)).toBeUndefined();
  });
  it("empty list gives undefined", () => {
    expect(periodOf([], "2027-04-01")).toBeUndefined();
  });
});

describe("closeBlockers edges", () => {
  const all = bookPeriods("co-in", 4, 2027);
  it("today == period end is not ended; the day after is", () => {
    expect(closeBlockers(all[0], all, { ...facts, today: "2027-04-30" })).toEqual(["co-in-2027-01 has not ended; it ends on 2027-04-30."]);
    expect(closeBlockers(all[0], all, { ...facts, today: "2027-05-01" })).toEqual([]);
  });
  it("lists every earlier open period, skips closed ones and later ones", () => {
    const list = all.map((p, i) => (i === 1 ? close(p) : p));
    const out = closeBlockers(list[3], list, facts);
    expect(out).toEqual([
      "Close co-in-2027-01 first; it is still open.",
      "Close co-in-2027-03 first; it is still open.",
    ]);
  });
  it("ignores earlier open periods of another company", () => {
    const other = bookPeriods("co-sg", 4, 2026);
    const list = [...other, ...all];
    expect(closeBlockers(all[0], list, facts)).toEqual([]);
  });
  it("orders: earlier periods, not ended, pending, drafts, exceptions, placeholders", () => {
    const out = closeBlockers(all[1], all, { today: "2027-05-15", pending: 1, drafts: 2, exceptions: 1, placeholders: 3 });
    expect(out).toEqual([
      "Close co-in-2027-01 first; it is still open.",
      "co-in-2027-02 has not ended; it ends on 2027-05-31.",
      "1 source event is not posted yet.",
      "2 draft journals are still unposted.",
      "1 posting exception is still open.",
      "3 journals use a setting the adviser has not confirmed.",
    ]);
  });
  it("plural wording for many, singular for one", () => {
    const out = closeBlockers(all[0], all, { ...facts, pending: 2, drafts: 1, exceptions: 2, placeholders: 1 });
    expect(out).toEqual([
      "2 source events are not posted yet.",
      "1 draft journal is still unposted.",
      "2 posting exceptions are still open.",
      "1 journal uses a setting the adviser has not confirmed.",
    ]);
  });
  it("zero counts and an empty list block nothing", () => {
    expect(closeBlockers(all[0], [], facts)).toEqual([]);
  });
});

describe("reopenProblem edges", () => {
  const all = bookPeriods("co-in", 4, 2027).map((p, i) => (i < 3 ? close(p) : p));
  it("the latest closed period reopens for the founder", () => {
    expect(reopenProblem(all[2], all, "Late invoice", founder)).toBeUndefined();
  });
  it("refuses when a later period of the same company is closed", () => {
    expect(reopenProblem(all[0], all, "x", founder)).toBe("co-in-2027-02 is closed after it; reopen that one first.");
  });
  it("a later closed period of another company does not block", () => {
    const sg = bookPeriods("co-sg", 4, 2027).map(close);
    expect(reopenProblem(all[2], [...all, ...sg], "Late invoice", founder)).toBeUndefined();
  });
  it("an earlier closed period does not block", () => {
    expect(reopenProblem(all[2], all, "ok", founder)).toBeUndefined();
  });
  it.each(["", " ", "\n\t"])("refuses blank reason %j", (reason) => {
    expect(reopenProblem(all[2], all, reason, founder)).toBe("Say why the period is being reopened.");
  });
  it("requires a user argument (type level)", () => {
    // @ts-expect-error the user argument is required
    const missingUser = () => reopenProblem(all[2], all, "x");
    expect(typeof missingUser).toBe("function");
  });
  it("refuses an open period", () => {
    expect(reopenProblem(all[3], all, "x", founder)).toBe("co-in-2027-04 is not closed.");
  });
  it.each(USER_ROLES.filter((r) => r !== "founder").map((r) => [r]))("refuses role %s", (role) => {
    expect(reopenProblem(all[2], all, "x", actor(role))).toBe("Only the founder can reopen a period.");
  });
});

describe("postingRefusal edges", () => {
  const inP = bookPeriods("co-in", 4, 2027).map((p, i) => (i === 0 ? close(p) : p));
  const sgP = bookPeriods("co-sg", 4, 2027);
  const both = [...inP, ...sgP];
  it("names the closed period on its first and last day", () => {
    expect(postingRefusal(both, "co-in", "2027-04-01")).toBe("co-in-2027-01 is closed; nothing can be posted on 2027-04-01.");
    expect(postingRefusal(both, "co-in", "2027-04-30")).toMatch(/^co-in-2027-01 is closed/);
  });
  it("the day after a closed period is open", () => {
    expect(postingRefusal(both, "co-in", "2027-05-01")).toBeUndefined();
  });
  it("another company's closed period does not refuse; its open period does not cover this company", () => {
    expect(postingRefusal(both, "co-sg", "2027-04-15")).toBeUndefined();
    expect(postingRefusal(sgP, "co-in", "2027-06-15")).toBe("No period covers 2027-06-15.");
  });
  it("refuses dates outside every period and an unknown company", () => {
    expect(postingRefusal(both, "co-in", "2027-03-31")).toBe("No period covers 2027-03-31.");
    expect(postingRefusal(both, "co-in", "2028-04-01")).toBe("No period covers 2028-04-01.");
    expect(postingRefusal(both, "co-xx", "2027-06-15")).toBe("No period covers 2027-06-15.");
    expect(postingRefusal([], "co-in", "2027-06-15")).toBe("No period covers 2027-06-15.");
  });
  it.each(["", "2027-02-29", "2027-6-15", "15/06/2027", "2027-06-15 "])("refuses bad date %j", (d) => {
    expect(postingRefusal(both, "co-in", d)).toBe("Give the posting date as YYYY-MM-DD.");
  });
  it("posts on a leap day in an open period", () => {
    expect(postingRefusal(both, "co-in", "2028-02-29")).toBeUndefined();
  });
});
