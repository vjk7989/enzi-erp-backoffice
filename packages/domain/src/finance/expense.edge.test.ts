import { STARTER_CHART, normalSide, type AccountSubType, type AccountType, type ChartAccount } from "./books";
import { expenseAccounts, expenseDraft, expenseProblems, expenseTotals, paidFromAccounts, type ExpenseInput, type ExpenseLine } from "./expense";
import type { NewJournal } from "./journal";

const TODAY = "2026-12-19";
const line = (over: Partial<ExpenseLine> = {}): ExpenseLine => ({ account: "6410", what: "Lookbook shoot", amount: 45000, gstPct: 18, ...over });
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1100", lines: [line()], ...over });
const problems = (over: Partial<ExpenseInput> = {}, today = TODAY) => expenseProblems(input(over), { today });
const recorded = (over: Partial<ExpenseInput> = {}) => ({ ...input(over), id: "exp-in-000007", number: "EXP-IN-000007", by: "usr-fin-edge", createdAt: "2026-12-10T05:00:00.000Z" });
const sides = (d: NewJournal) => d.lines.map((l) => [l.account, l.debit, l.credit]);
const debits = (d: NewJournal) => d.lines.reduce((s, l) => s + l.debit, 0);
const credits = (d: NewJournal) => d.lines.reduce((s, l) => s + l.credit, 0);
const acct = (code: string, type: AccountType, subType: AccountSubType, extra: Partial<ChartAccount> = {}): ChartAccount => ({
  code, name: `Account ${code}`, type, subType, normal: normalSide(type, subType), ...extra,
});
const codes = (cs: readonly ChartAccount[]) => cs.map((c) => c.code);

describe("R9 money: GST is rounded line by line and the journal always balances", () => {
  it("three 0.10 lines at 5% carry 0.01 GST each (0.03, not 0.02 on the sum), and Cr = Σ Dr = 33 paise", () => {
    const lines = [line({ amount: 0.1, gstPct: 5 }), line({ amount: 0.1, gstPct: 5 }), line({ amount: 0.1, gstPct: 5 })];
    expect(expenseTotals({ lines })).toEqual({ amount: 0.3, gst: 0.03, total: 0.33 });
    const d = expenseDraft(recorded({ lines }), "INR");
    expect(sides(d)).toEqual([["6410", 10, 0], ["6410", 10, 0], ["6410", 10, 0], ["1400", 3, 0], ["1100", 0, 33]]);
  });

  it("GST that rounds to zero (0.01 at 18%) writes no 1400 line; Cr equals the single debit", () => {
    const d = expenseDraft(recorded({ lines: [line({ amount: 0.01, gstPct: 18 })] }), "INR");
    expect(sides(d)).toEqual([["6410", 1, 0], ["1100", 0, 1]]);
  });

  it("four lines across 18/0/5/40 slabs with a store: amounts, GST 9,017.07, Cr 71,751.39 = Σ Dr; store only on the expense lines", () => {
    const lines = [
      line({ account: "6310", what: "Rent", amount: 50000, gstPct: 18 }),
      line({ account: "6330", what: "Electricity", amount: 12400, gstPct: 0 }),
      line({ account: "6420", what: "Courier", amount: 333.33, gstPct: 5 }),
      line({ account: "6410", what: "Flyers", amount: 0.99, gstPct: 40 }),
    ];
    expect(expenseTotals({ lines })).toEqual({ amount: 62734.32, gst: 9017.07, total: 71751.39 });
    const d = expenseDraft(recorded({ storeId: "loc-store-bandra", lines }), "INR");
    expect(sides(d)).toEqual([["6310", 5000000, 0], ["6330", 1240000, 0], ["6420", 33333, 0], ["6410", 99, 0], ["1400", 901707, 0], ["1100", 0, 7175139]]);
    expect(debits(d)).toBe(credits(d));
    expect(d.lines.map((l) => l.locationId)).toEqual(["loc-store-bandra", "loc-store-bandra", "loc-store-bandra", "loc-store-bandra", undefined, undefined]);
    expect(d.lines.map((l) => l.memo)).toEqual(["Rent", "Electricity", "Courier", "Flyers", undefined, undefined]);
  });

  it("credits the paid-from account given, and the source key is expense:<id>", () => {
    const d = expenseDraft(recorded({ paidFrom: "1150", lines: [line({ amount: 100, gstPct: 0 })] }), "INR");
    expect(d.lines.at(-1)).toEqual({ account: "1150", debit: 0, credit: 10000 });
    expect(d.source).toEqual({ type: "expense", id: "exp-in-000007", key: "expense:exp-in-000007" });
  });
});

describe("R8 sentences: boundaries on both sides", () => {
  it("payee: 80 characters and a padded name are accepted; 81 is refused", () => {
    expect(problems({ payee: "p".repeat(80) })).toEqual([]);
    expect(problems({ payee: "  Studio Lumen  " })).toEqual([]);
    expect(problems({ payee: "p".repeat(81) })).toEqual(["Say who was paid."]);
  });

  it("amount: 0.01 and float-noisy 2-decimal values pass; a negative and 1.005 are refused with their sentences", () => {
    for (const amount of [0.01, 0.07, 19.99, 1234567.89]) expect(problems({ lines: [line({ amount })] })).toEqual([]);
    expect(problems({ lines: [line({ amount: -5 })] })).toEqual(["Enter an amount above zero."]);
    expect(problems({ lines: [line({ amount: 1.005 })] })).toEqual(["Use at most 2 decimals."]);
  });

  it("GST slab: 40 passes; 12 and 28 are refused with the slab sentence", () => {
    expect(problems({ lines: [line({ gstPct: 40 })] })).toEqual([]);
    expect(problems({ lines: [line({ gstPct: 12 })] })).toEqual(["Choose a GST rate of 0, 5, 18 or 40."]);
    expect(problems({ lines: [line({ gstPct: 28 })] })).toEqual(["Choose a GST rate of 0, 5, 18 or 40."]);
  });

  it("the same sentence from two bad lines comes back once", () => {
    expect(problems({ lines: [line({ account: "", what: " " }), line({ account: "61", what: "" })] })).toEqual(["Choose an expense account.", "Say what it was for."]);
  });

  it("date: an impossible date is only 'Choose the date.'; today passes; next year's first day is after 31 Dec", () => {
    expect(problems({ date: "2026-02-30" })).toEqual(["Choose the date."]);
    expect(problems({ date: "2026-12-31" }, "2026-12-31")).toEqual([]);
    expect(problems({ date: "2027-01-01" }, "2026-12-31")).toEqual(["An expense cannot be dated after today."]);
  });
});

describe("R8 tax: GST and stores only in India", () => {
  it("SG with 5% GST gives only the SG GST sentence; SG 0% without a store passes", () => {
    expect(problems({ companyId: "co-sg", lines: [line({ gstPct: 0 }), line({ gstPct: 5 })] })).toEqual(["Singapore expenses carry no GST."]);
    expect(problems({ companyId: "co-sg", lines: [line({ gstPct: 0 })] })).toEqual([]);
  });

  it("SG with a store and no GST gives only the store sentence; IN with a store and 40% GST passes", () => {
    expect(problems({ companyId: "co-sg", storeId: "loc-store-bandra", lines: [line({ gstPct: 0 })] })).toEqual(["Only an India expense can name a store."]);
    expect(problems({ storeId: "loc-store-bandra", lines: [line({ gstPct: 40 })] })).toEqual([]);
  });
});

describe("account lists", () => {
  it("expenseAccounts drops headings, retired, cost-of-sales and exchange-loss accounts, and keeps a founder child", () => {
    const chart = [
      ...STARTER_CHART,
      acct("6600", "expense", "operating-expense"),
      acct("6610", "expense", "operating-expense", { parentCode: "6600" }),
      acct("6620", "expense", "operating-expense", { status: "retired" }),
      acct("6630", "expense", "cost-of-sales"),
    ];
    const got = codes(expenseAccounts(chart));
    expect(got).toEqual(["6000", "6100", "6200", "6010", "6210", "6610"]);
    for (const no of ["5000", "5100", "5300", "6900", "6600", "6620", "6630", "1400"]) expect(got).not.toContain(no);
  });

  it("paidFromAccounts never offers the till or the clearing accounts, a non-cash asset, a cash heading or a retired cash account", () => {
    const chart = [
      ...STARTER_CHART,
      acct("1150", "asset", "cash"),
      acct("1151", "asset", "cash", { parentCode: "1150" }),
      acct("1160", "asset", "cash", { status: "retired" }),
      acct("1170", "asset", "current-asset"),
    ];
    expect(codes(paidFromAccounts(chart))).toEqual(["1100", "1151"]);
  });
});
