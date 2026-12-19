import { chartFrom } from "@enzi/domain/finance/chart";
import type { ExpenseInput } from "@enzi/domain/finance/expense";
import { reverseJournal } from "@enzi/domain/finance/journal";
import { storePnl } from "@enzi/domain/finance/statements";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo, storeIdsOf } from "../chart/data";
import { journalRepo, periodRepo, postJournals } from "../data";
import { loadPostingData, pendingPostings } from "../posting";
import { locationRepo } from "../../buying/masters";
import { expenseHref, expenseRepo, recordExpense } from "./data";

const AT = "2026-12-14T10:00:00.000Z";
const finance: Ctx = { user: { id: "usr-farah", name: "Farah Khan", role: "finance" }, at: AT };
const store: Ctx = { user: { id: "usr-store", name: "Store", role: "store" } as Ctx["user"], at: AT };
const ALL = { pageSize: 1000 };
const line = (over: Partial<ExpenseInput["lines"][number]> = {}) => ({ account: "6410", what: "Lookbook shoot", amount: 45000, gstPct: 18, ...over });
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1100", lines: [line()], ...over });
const journals = async () => (await journalRepo.list(ALL)).items;

beforeEach(() => localStorage.clear());

describe("recordExpense", () => {
  it("posts one journal, then saves the record with its number and journal number", async () => {
    const res = await recordExpense(input(), finance);
    if (!res.ok) throw new Error(res.error);
    expect(res.expense).toMatchObject({ id: "exp-in-000001", number: "EXP-IN-000001", journalNumber: res.journalNumber, by: "usr-farah", payee: "Studio Lumen" });
    const js = await journals();
    expect(js).toHaveLength(1);
    expect(js[0]).toMatchObject({ number: res.journalNumber, source: { type: "expense", id: "exp-in-000001", key: "expense:exp-in-000001" }, memo: "EXP-IN-000001 Studio Lumen" });
    expect(js[0]!.lines.map((l) => [l.account, l.debit, l.credit])).toEqual([["6410", 4500000, 0], ["1400", 810000, 0], ["1100", 0, 5310000]]);
    expect((await expenseRepo.list(ALL)).items).toHaveLength(1);
    expect(expenseHref("exp-in-000001")).toBe("/money/expenses/view?id=exp-in-000001");
  });

  it("numbers each company on its own: the next SG one is EXP-SG-000001", async () => {
    await recordExpense(input(), finance);
    const sg = await recordExpense(input({ companyId: "co-sg", lines: [line({ account: "6420", amount: 85, gstPct: 0 })] }), finance);
    if (!sg.ok) throw new Error(sg.error);
    expect(sg.expense.number).toBe("EXP-SG-000001");
    expect((await journals()).find((j) => j.companyId === "co-sg")!.lines.map((l) => l.debit + l.credit)).toEqual([8500, 8500]);
  });

  it("a double call gives two distinct numbers and no shared journal", async () => {
    const [a, b] = await Promise.all([recordExpense(input(), finance), recordExpense(input(), finance)]);
    if (!a.ok || !b.ok) throw new Error("both should post");
    expect([a.expense.number, b.expense.number].sort()).toEqual(["EXP-IN-000001", "EXP-IN-000002"]);
    expect(a.journalNumber).not.toBe(b.journalNumber);
    expect(await journals()).toHaveLength(2);
  });

  it("refuses a user without money.post and saves nothing", async () => {
    expect(await recordExpense(input(), store)).toEqual({ ok: false, error: "Only finance or the founder can record an expense." });
    expect(await journals()).toHaveLength(0);
    expect((await expenseRepo.list(ALL)).items).toHaveLength(0);
  });

  it("refuses a date in a closed period with the posting sentence and saves nothing", async () => {
    for (const p of (await periodRepo.list(ALL)).items) if (p.companyId === "co-in") await periodRepo.update(p.id, { status: "closed" });
    const res = await recordExpense(input(), finance);
    expect(res.ok).toBe(false);
    expect(await journals()).toHaveLength(0);
    expect((await expenseRepo.list(ALL)).items).toHaveLength(0);
  });

  it("returns the R8 sentences and saves nothing", async () => {
    expect(await recordExpense(input({ payee: " ", lines: [] }), finance)).toEqual({ ok: false, error: "Say who was paid. Add at least one line." });
    expect(await recordExpense(input({ date: "2999-01-01" }), finance)).toEqual({ ok: false, error: "An expense cannot be dated after today." });
    expect(await journals()).toHaveLength(0);
  });

  it("only charges an expense account and pays from a cash account", async () => {
    expect(await recordExpense(input({ lines: [line({ account: "4000" })] }), finance)).toEqual({ ok: false, error: "Choose an expense account." });
    expect(await recordExpense(input({ lines: [line({ account: "6300" })] }), finance)).toEqual({ ok: false, error: "Choose an expense account." });
    expect(await recordExpense(input({ paidFrom: "1120" }), finance)).toEqual({ ok: false, error: "Choose the account it was paid from." });
    expect(await journals()).toHaveLength(0);
  });

  it("keeps the number sequence after a refusal", async () => {
    await recordExpense(input({ payee: "" }), finance);
    const res = await recordExpense(input(), finance);
    expect(res.ok && res.expense.number).toBe("EXP-IN-000001");
  });
});

describe("an expense journal in the books", () => {
  it("is no posting exception, even when it was reversed", async () => {
    const res = await recordExpense(input(), finance);
    if (!res.ok) throw new Error(res.error);
    const mine = (e: { sourceType: string }[]) => e.filter((x) => x.sourceType === "expense");
    expect(mine(pendingPostings(await loadPostingData()).exceptions)).toEqual([]);
    const original = (await journals())[0]!;
    const rev = reverseJournal(original, "2026-12-11", "usr-farah", "typo", [original], AT);
    if (!rev.ok) throw new Error(rev.error);
    expect((await postJournals([rev.patch.journal], finance)).ok).toBe(true);
    expect(mine(pendingPostings(await loadPostingData()).exceptions)).toEqual([]);
  });

  it("raises Bandra's store expenses by 12,400.00", async () => {
    const res = await recordExpense(input({ storeId: "loc-store-bandra", lines: [line({ account: "6330", what: "Electricity", amount: 12400, gstPct: 0 })] }), finance);
    if (!res.ok) throw new Error(res.error);
    const chart = chartFrom((await accountRepo.list(ALL)).items);
    const stores = storeIdsOf((await locationRepo.list(ALL)).items);
    const cols = storePnl(await journals(), { companyId: "co-in", from: "2026-12-01", to: "2026-12-31" }, stores, chart);
    expect(cols.find((c) => c.key === "loc-store-bandra")!.pnl.expenses).toBe(1240000);
    expect(cols.find((c) => c.key === "total")!.pnl.expenses).toBe(1240000);
  });
});
