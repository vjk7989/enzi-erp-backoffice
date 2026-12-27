import { STARTER_CHART } from "./books";
import { chartFrom, type Account } from "./chart";
import { expenseAccounts, expenseDraft, expenseProblems, expenseTotals, paidFromAccounts, type ExpenseInput } from "./expense";
import { localToday } from "../dates";

const TODAY = "2026-12-19";
const line = (over: Partial<ExpenseInput["lines"][number]> = {}) => ({ account: "6410", what: "Lookbook shoot", amount: 45000, gstPct: 18, ...over });
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({ companyId: "co-in", date: "2026-12-10", payee: "Studio Lumen", paidFrom: "1100", lines: [line()], ...over });
const problems = (over: Partial<ExpenseInput> = {}) => expenseProblems(input(over), { today: TODAY });

const acc = (code: string, name: string, subType: string, extra: Partial<Account> = {}): Account => ({
  id: `acc-${code}`, createdAt: "x", updatedAt: "x", code, name, type: code[0] === "1" ? "asset" : "expense", subType, status: "active", ...extra,
});
// Seed founder accounts: headings 6300 and 6400 own the store rent / marketing accounts.
const seed: Account[] = [
  acc("6300", "Store costs", "operating-expense"),
  acc("6310", "Store rent", "operating-expense", { parentId: "acc-6300" }),
  acc("6320", "Store staff salaries", "operating-expense", { parentId: "acc-6300" }),
  acc("6330", "Store electricity", "operating-expense", { parentId: "acc-6300" }),
  acc("6400", "Selling costs", "operating-expense"),
  acc("6410", "Marketing", "operating-expense", { parentId: "acc-6400" }),
  acc("6420", "Shipping and courier", "operating-expense", { parentId: "acc-6400" }),
  acc("6500", "Bank charges", "operating-expense"),
];
const codes = (cs: readonly { code: string }[]) => cs.map((c) => c.code);

describe("expenseProblems (R8)", () => {
  it("accepts the Studio Lumen expense", () => expect(problems()).toEqual([]));
  it("gives each sentence as written", () => {
    expect(problems({ payee: "   " })).toEqual(["Say who was paid."]);
    expect(problems({ payee: "x".repeat(81) })).toEqual(["Say who was paid."]);
    expect(problems({ paidFrom: "" })).toEqual(["Choose the account it was paid from."]);
    expect(problems({ date: "" })).toEqual(["Choose the date."]);
    expect(problems({ lines: [] })).toEqual(["Add at least one line."]);
    expect(problems({ lines: [line({ account: "" })] })).toEqual(["Choose an expense account."]);
    expect(problems({ lines: [line({ what: " " })] })).toEqual(["Say what it was for."]);
    expect(problems({ lines: [line({ amount: 0 })] })).toEqual(["Enter an amount above zero."]);
    expect(problems({ lines: [line({ amount: 1.234 })] })).toEqual(["Use at most 2 decimals."]);
  });
  it("refuses a date after today, using localToday()", () => {
    expect(problems({ date: "2026-12-20" })).toEqual(["An expense cannot be dated after today."]);
    expect(problems({ date: TODAY })).toEqual([]);
    expect(expenseProblems(input({ date: "2999-01-01" }), { today: localToday() })).toEqual(["An expense cannot be dated after today."]);
  });
  it("refuses GST and a store on a Singapore expense, once each", () => {
    expect(problems({ companyId: "co-sg", lines: [line(), line()], storeId: "loc-store-bandra" })).toEqual([
      "Singapore expenses carry no GST.",
      "Only an India expense can name a store.",
    ]);
    expect(problems({ companyId: "co-sg", lines: [line({ gstPct: 0 })] })).toEqual([]);
  });
  it("only takes the E2 slabs", () => expect(problems({ lines: [line({ gstPct: 12 })] })).toHaveLength(1));
});

describe("expenseTotals", () => {
  it("rounds line GST to 2 decimals: 999.99 at 18% is 180.00 and 1,179.99", () =>
    expect(expenseTotals({ lines: [line({ amount: 999.99 })] })).toEqual({ amount: 999.99, gst: 180, total: 1179.99 }));
  it("adds the lines", () => expect(expenseTotals({ lines: [line(), line({ amount: 100, gstPct: 0 })] })).toEqual({ amount: 45100, gst: 8100, total: 53200 }));
});

describe("account lists", () => {
  const chart = chartFrom(seed);
  it("expenseAccounts is the twelve operating expenses, no headings", () =>
    expect(codes(expenseAccounts(chart))).toEqual(["6000", "6010", "6100", "6200", "6210", "6310", "6320", "6330", "6410", "6420", "6500", "6600"]));
  it("paidFromAccounts is the bank only; a founder cash account joins, a retired one leaves", () => {
    expect(codes(paidFromAccounts(chart))).toEqual(["1100"]);
    expect(codes(paidFromAccounts(chartFrom([...seed, acc("1150", "Petty cash", "cash")])))).toEqual(["1100", "1150"]);
    expect(codes(paidFromAccounts(chartFrom([...seed, acc("1150", "Petty cash", "cash", { status: "retired" })])))).toEqual(["1100"]);
  });
  it("the starter chart alone has the same lists", () => {
    expect(codes(expenseAccounts(STARTER_CHART))).toEqual(["6000", "6100", "6200", "6010", "6210", "6600"]);
    expect(codes(paidFromAccounts(STARTER_CHART))).toEqual(["1100"]);
  });
});

describe("expenseDraft (R9)", () => {
  const e = (over: Partial<ExpenseInput> = {}) => ({ ...input(over), id: "exp-in-000001", number: "EXP-IN-000001", by: "usr-farah", createdAt: "2026-12-10T05:00:00.000Z" });
  const sides = (d: ReturnType<typeof expenseDraft>) => d.lines.map((l) => [l.account, l.debit, l.credit]);
  const balanced = (d: ReturnType<typeof expenseDraft>) => expect(d.lines.reduce((s, l) => s + l.debit, 0)).toBe(d.lines.reduce((s, l) => s + l.credit, 0));

  it("Studio Lumen: Dr 6410 45,000.00, Dr 1400 8,100.00, Cr 1100 53,100.00", () => {
    const d = expenseDraft(e(), "INR");
    expect(sides(d)).toEqual([["6410", 4500000, 0], ["1400", 810000, 0], ["1100", 0, 5310000]]);
    expect(d.source).toEqual({ type: "expense", id: "exp-in-000001", key: "expense:exp-in-000001" });
    expect(d).toMatchObject({ memo: "EXP-IN-000001 Studio Lumen", date: "2026-12-10", companyId: "co-in", by: "usr-farah" });
    expect(d.lines[0]!.memo).toBe("Lookbook shoot");
    balanced(d);
  });
  it("Bandra electricity tags the store on the expense line only", () => {
    const d = expenseDraft(e({ storeId: "loc-store-bandra", lines: [line({ account: "6330", amount: 12400, gstPct: 0 })] }), "INR");
    expect(d.lines).toEqual([
      { account: "6330", debit: 1240000, credit: 0, memo: "Lookbook shoot", locationId: "loc-store-bandra" },
      { account: "1100", debit: 0, credit: 1240000 },
    ]);
  });
  it("999.99 at 18% posts GST 180.00", () => {
    const d = expenseDraft(e({ lines: [line({ amount: 999.99 })] }), "INR");
    expect(sides(d)).toEqual([["6410", 99999, 0], ["1400", 18000, 0], ["1100", 0, 117999]]);
  });
  it("SG courier SGD 85.00 has no GST line", () => {
    const d = expenseDraft(e({ companyId: "co-sg", lines: [line({ account: "6420", amount: 85, gstPct: 0 })] }), "SGD");
    expect(sides(d)).toEqual([["6420", 8500, 0], ["1100", 0, 8500]]);
  });
  it("balances with several lines and slabs", () => {
    balanced(expenseDraft(e({ lines: [line({ amount: 33.33, gstPct: 5 }), line({ amount: 0.01, gstPct: 40 }), line({ amount: 7.77, gstPct: 18 })] }), "INR"));
  });
});
