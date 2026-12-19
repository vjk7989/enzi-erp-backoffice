import { chartFrom } from "@enzi/domain/finance/chart";
import type { ExpenseInput, ExpenseLine } from "@enzi/domain/finance/expense";
import type { Journal } from "@enzi/domain/finance/journal";
import { storePnl } from "@enzi/domain/finance/statements";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo, storeIdsOf } from "../chart/data";
import { journalRepo, postJournals } from "../data";
import { postOpening } from "../opening/data";
import { closePeriod } from "../periods/data";
import { loadPostingData, pendingPostings, postNewEvents } from "../posting";
import { locationRepo } from "../../buying/masters";
import { expenseRepo, recordExpense } from "./data";

const AT = "2026-12-14T04:30:00.000Z"; // 10:00 on 14 Dec in Kolkata: November has ended, December has not
const IN_NOV = "co-in-2026-08";
const finance: Ctx = { user: { id: "usr-fin-edge", name: "Finance Edge", role: "finance" }, at: AT };
const founder: Ctx = { user: { id: "usr-own-edge", name: "Founder Edge", role: "founder" }, at: AT };
const auditor: Ctx = { user: { id: "usr-aud-edge", name: "Auditor Edge", role: "auditor" }, at: AT };
const ALL = { pageSize: 10_000 };
const line = (over: Partial<ExpenseLine> = {}): ExpenseLine => ({ account: "6410", what: "Lookbook shoot", amount: 45000, gstPct: 18, ...over });
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1100", lines: [line()], ...over });
const expenseJournals = async (): Promise<Journal[]> => (await journalRepo.list(ALL)).items.filter((j) => j.source !== "manual" && j.source.type === "expense");
const records = async () => (await expenseRepo.list(ALL)).items;
const nothingSaved = async () => {
  expect(await expenseJournals()).toHaveLength(0);
  expect(await records()).toHaveLength(0);
};
const addAccount = (code: string, type: "asset" | "expense", subType: string, status: "active" | "retired" = "active") =>
  accountRepo.create({ code, name: `Edge ${code}`, type, subType, status });

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe("AC1 'after today' against localToday() in recordExpense", () => {
  it("today (14 Dec) posts; tomorrow (15 Dec) is refused and saves nothing", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    expect(await recordExpense(input({ date: "2026-12-15" }), finance)).toEqual({ ok: false, error: "An expense cannot be dated after today." });
    await nothingSaved();
    const ok = await recordExpense(input({ date: "2026-12-14" }), finance);
    expect(ok.ok && ok.expense.number).toBe("EXP-IN-000001");
  });
});

describe("AC1 tax: Singapore refusals come back from recordExpense and save nothing", () => {
  it("SG with GST and SG with a store are refused with their sentences", async () => {
    const sg = (over: Partial<ExpenseInput>) => input({ companyId: "co-sg", lines: [line({ account: "6420", amount: 85, gstPct: 0 })], ...over });
    expect(await recordExpense(sg({ lines: [line({ account: "6420", amount: 85, gstPct: 5 })] }), finance)).toEqual({ ok: false, error: "Singapore expenses carry no GST." });
    expect(await recordExpense(sg({ storeId: "loc-store-bandra" }), finance)).toEqual({ ok: false, error: "Only an India expense can name a store." });
    await nothingSaved();
  });
});

describe("AC2 lists enforced by recordExpense", () => {
  it.each([["5000"], ["6900"], ["1400"], ["6300"]])("refuses line account %s (not in expenseAccounts), even beside a good line", async (account) => {
    expect(await recordExpense(input({ lines: [line(), line({ account })] }), finance)).toEqual({ ok: false, error: "Choose an expense account." });
    await nothingSaved();
  });

  it("refuses a retired founder expense account", async () => {
    await addAccount("6430", "expense", "operating-expense", "retired");
    expect(await recordExpense(input({ lines: [line({ account: "6430" })] }), finance)).toEqual({ ok: false, error: "Choose an expense account." });
    await nothingSaved();
  });

  it.each([["1110"], ["1130"], ["1140"], ["6410"]])("refuses paid from %s (a clearing account or not cash)", async (paidFrom) => {
    expect(await recordExpense(input({ paidFrom }), finance)).toEqual({ ok: false, error: "Choose the account it was paid from." });
    await nothingSaved();
  });

  it("pays from a newly added founder cash account 1150 (credited), and refuses a retired one 1160", async () => {
    await addAccount("1150", "asset", "cash");
    await addAccount("1160", "asset", "cash", "retired");
    expect(await recordExpense(input({ paidFrom: "1160" }), finance)).toEqual({ ok: false, error: "Choose the account it was paid from." });
    const ok = await recordExpense(input({ paidFrom: "1150" }), finance);
    if (!ok.ok) throw new Error(ok.error);
    const [j] = await expenseJournals();
    expect(j!.lines.at(-1)).toEqual({ account: "1150", debit: 0, credit: 5310000 });
  });
});

describe("AC3 the posted journal", () => {
  it("balances with half-paisa GST line by line (3 × 0.10 at 5% → Cr 0.33), source key expense:<id>, trimmed payee and memo", async () => {
    const res = await recordExpense(input({ payee: "  Studio Lumen ", lines: [0, 1, 2].map(() => line({ what: " Tape ", amount: 0.1, gstPct: 5 })) }), finance);
    if (!res.ok) throw new Error(res.error);
    const [j] = await expenseJournals();
    expect(j!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["6410", 10, 0], ["6410", 10, 0], ["6410", 10, 0], ["1400", 3, 0], ["1100", 0, 33]]);
    expect(j!.source).toEqual({ type: "expense", id: res.expense.id, key: `expense:${res.expense.id}` });
    expect(j!.memo).toBe("EXP-IN-000001 Studio Lumen");
    expect(j!.lines[0]!.memo).toBe("Tape");
    expect(res.expense).toMatchObject({ payee: "Studio Lumen", journalNumber: j!.number });
  });

  it("an unknown store is refused by posting and saves nothing", async () => {
    const res = await recordExpense(input({ storeId: "loc-edge-nowhere" }), finance);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatch(/loc-edge-nowhere is not a store/);
    await nothingSaved();
  });
});

describe("AC4 numbering under concurrency", () => {
  it("four concurrent calls (IN, refused IN, IN, SG) give EXP-IN-000001/2 and EXP-SG-000001, three distinct journals", async () => {
    const sg = input({ companyId: "co-sg", lines: [line({ account: "6420", amount: 85, gstPct: 0 })] });
    const out = await Promise.all([recordExpense(input(), finance), recordExpense(input({ payee: "" }), finance), recordExpense(input(), founder), recordExpense(sg, finance)]);
    expect(out.map((r) => r.ok)).toEqual([true, false, true, true]);
    expect((await records()).map((r) => r.number).sort()).toEqual(["EXP-IN-000001", "EXP-IN-000002", "EXP-SG-000001"]);
    const js = await expenseJournals();
    expect(js).toHaveLength(3);
    expect(new Set(js.map((j) => j.number)).size).toBe(3);
    expect(new Set(js.map((j) => j.source !== "manual" && j.source.key)).size).toBe(3);
    for (const j of js) expect(j.lines.reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);
  });
});

describe("AC5 refusals save nothing", () => {
  it("a date in a period closed the E9.4 way (opening balances first) returns the posting sentence; the number is not used", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(AT) });
    for (const companyId of ["co-in", "co-sg"]) {
      const r = await postOpening(companyId, [{ account: "1100", debit: "1000", credit: "" }, { account: "3000", debit: "", credit: "1000" }], finance);
      if (!r.ok) throw new Error(r.error);
    }
    expect((await postNewEvents(finance)).refusal).toBeUndefined();
    const closed = await closePeriod(IN_NOV, finance);
    if (!closed.ok) throw new Error(closed.error);
    expect(await recordExpense(input({ date: "2026-11-20" }), finance)).toEqual({ ok: false, error: `${IN_NOV} is closed; nothing can be posted on 2026-11-20.` });
    await nothingSaved();
    const ok = await recordExpense(input(), finance);
    expect(ok.ok && ok.expense.number).toBe("EXP-IN-000001");
  });

  it("an auditor is refused with the R8 who-sentence; the founder may record", async () => {
    expect(await recordExpense(input(), auditor)).toEqual({ ok: false, error: "Only finance or the founder can record an expense." });
    await nothingSaved();
    expect((await recordExpense(input(), founder)).ok).toBe(true);
  });
});

describe("AC6 books and store P&L", () => {
  it("a store expense with GST counts only the amount before GST for Bandra; an untagged one only in the total; no posting exception", async () => {
    const tagged = await recordExpense(
      input({ storeId: "loc-store-bandra", lines: [line({ account: "6310", what: "Rent", amount: 50000, gstPct: 18 }), line({ account: "6330", what: "Electricity", amount: 12400, gstPct: 0 })] }),
      finance,
    );
    if (!tagged.ok) throw new Error(tagged.error);
    const plain = await recordExpense(input({ lines: [line({ account: "6420", what: "Courier", amount: 100, gstPct: 0 })] }), finance);
    if (!plain.ok) throw new Error(plain.error);
    const [j] = await expenseJournals();
    expect(j!.lines.map((l) => l.locationId)).toEqual(["loc-store-bandra", "loc-store-bandra", undefined, undefined]);
    const chart = chartFrom((await accountRepo.list(ALL)).items);
    const stores = storeIdsOf((await locationRepo.list(ALL)).items);
    const cols = storePnl((await journalRepo.list(ALL)).items, { companyId: "co-in", from: "2026-12-01", to: "2026-12-31" }, stores, chart);
    expect(cols.find((c) => c.key === "loc-store-bandra")!.pnl.expenses).toBe(6240000);
    expect(cols.find((c) => c.key === "total")!.pnl.expenses).toBe(6250000);
    expect(pendingPostings(await loadPostingData()).exceptions.filter((e) => e.sourceType === "expense")).toEqual([]);
  });

  it("re-posting the same expense journal is skipped, not doubled", async () => {
    const res = await recordExpense(input(), finance);
    if (!res.ok) throw new Error(res.error);
    const [j] = await expenseJournals();
    const { number: _n, periodId: _p, ...draft } = j!;
    const again = await postJournals([draft], finance);
    expect(again.ok && again.posted).toEqual([]);
    expect(await expenseJournals()).toHaveLength(1);
  });
});
