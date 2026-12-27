import { describe, expect, it } from "vitest";

import { ACCOUNT_SUBTYPES, account, normalSide, STARTER_CHART, type AccountType } from "./books";
import { AccountSchema, accountProblem, chartFrom, isSystem, postedCodes, retireBlocker, type Account } from "./chart";

const rec = (o: Partial<Account> & { id: string; code: string }): Account => ({
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  name: "Store rent",
  type: "expense",
  subType: "operating-expense",
  status: "active",
  ...o,
});
const none = new Set<string>();

// §5 A2 starter mapping, written out from the spec.
const A2: Record<string, string> = {
  "1100": "cash", "1110": "cash", "1120": "cash", "1130": "cash", "1140": "cash",
  "1200": "receivable", "1250": "receivable",
  "1300": "inventory", "1310": "inventory", "1320": "inventory", "1330": "inventory",
  "1400": "current-asset", "1410": "current-asset",
  "2000": "payable", "2100": "payable", "2150": "payable", "2500": "payable",
  "2160": "tax", "2170": "tax", "2200": "tax", "2210": "tax", "2220": "tax",
  "2300": "current-liability", "2400": "current-liability", "2410": "current-liability",
  "3000": "equity", "3100": "equity",
  "4000": "sales", "4010": "sales", "4020": "sales", "4100": "sales",
  "4050": "sales-returns",
  "4200": "other-income",
  "4900": "exchange-gain",
  "5000": "cost-of-sales", "5010": "cost-of-sales",
  "5100": "price-variance",
  "6000": "operating-expense", "6010": "operating-expense", "6100": "operating-expense", "6200": "operating-expense", "6210": "operating-expense", "6600": "operating-expense",
  "6900": "exchange-loss",
  "5300": "cost-of-sales",
};

describe("starter chart against A2 and R1", () => {
  it("A2 lists exactly the 45 starter codes, in the same order as the chart", () => {
    expect(Object.keys(A2)).toHaveLength(45);
    expect([...STARTER_CHART.map((c) => c.code)].sort()).toEqual(Object.keys(A2).sort());
    // The first 38 stay in code order; 5300 (E9.1), 1330 (E18.2), 6010 and 6210 (E35.1), then 1200, 4020 and 6600 (E25.4) are appended last, not slotted in.
    const codes = STARTER_CHART.map((c) => c.code);
    expect(codes.slice(0, 38)).toEqual([...codes.slice(0, 38)].sort());
    expect(codes.slice(38)).toEqual(["5300", "1330", "6010", "6210", "1200", "4020", "6600"]);
  });
  it.each(STARTER_CHART.map((c) => [c.code, c] as const))("%s has its A2 sub-type under its own type", (code, c) => {
    expect(c.subType).toBe(A2[code]);
    expect((ACCOUNT_SUBTYPES[c.type] as readonly string[]).includes(c.subType)).toBe(true);
  });
  it("R1 sub-type lists per type", () => {
    expect(ACCOUNT_SUBTYPES).toEqual({
      asset: ["cash", "receivable", "inventory", "current-asset", "fixed-asset"],
      liability: ["payable", "tax", "current-liability", "long-term-liability"],
      equity: ["equity"],
      income: ["sales", "sales-returns", "other-income", "exchange-gain"],
      expense: ["cost-of-sales", "price-variance", "operating-expense", "exchange-loss"],
    });
  });
  it("normal side per type, with sales-returns flipped to debit", () => {
    const want: Record<AccountType, "debit" | "credit"> = { asset: "debit", liability: "credit", equity: "credit", income: "credit", expense: "debit" };
    for (const c of STARTER_CHART) expect(c.normal, c.code).toBe(c.subType === "sales-returns" ? "debit" : want[c.type]);
    for (const [type, subs] of Object.entries(ACCOUNT_SUBTYPES) as [AccountType, readonly string[]][])
      for (const s of subs) expect(normalSide(type, s as never), `${type}/${s}`).toBe(s === "sales-returns" ? "debit" : want[type]);
  });
  it("starter entries carry no parentCode or status", () => {
    for (const c of STARTER_CHART) {
      expect(c.parentCode).toBeUndefined();
      expect(c.status).toBeUndefined();
    }
  });
});

describe("account() with a chart", () => {
  it("reads the renamed name from a custom chart", () => {
    const chart = chartFrom([rec({ id: "s", code: "1100", name: "HDFC current" })]);
    expect(account("1100", chart).name).toBe("HDFC current");
    expect(account("1100").name).toBe("Bank");
  });
  it("refuses a code the custom chart lacks, even a starter code", () => {
    const chart = [STARTER_CHART[0]!];
    expect(() => account("4000", chart)).toThrow("Account 4000 is not in the chart.");
    expect(() => account("6999", chartFrom([]))).toThrow("Account 6999 is not in the chart.");
    expect(() => account("", [])).toThrow("Account  is not in the chart.");
  });
});

describe("AccountSchema bounds", () => {
  const ok = rec({ id: "a", code: "6310" });
  const parse = (o: Partial<Account>) => AccountSchema.safeParse({ ...ok, ...o });
  it("name: 60 kept, 61 refused, trimmed before the length check, spaces only refused, empty refused", () => {
    expect(parse({ name: "x".repeat(60) }).success).toBe(true);
    expect(parse({ name: "x".repeat(61) }).success).toBe(false);
    const padded = AccountSchema.parse({ ...ok, name: `  ${"y".repeat(60)}  ` });
    expect(padded.name).toBe("y".repeat(60));
    expect(parse({ name: "      " }).success).toBe(false);
    expect(parse({ name: "" }).success).toBe(false);
    expect(parse({ name: "a" }).success).toBe(true);
  });
  it.each(["0310", "63100", "631", "abcd", "63 0", "6310 ", "6310\n", "６３１０", "-631", "6.31"])("refuses code %j", (code) => {
    expect(parse({ code }).success).toBe(false);
  });
  it("the code message is the four-digit sentence", () => {
    const r = parse({ code: "63100" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("The code is four digits.");
  });
  const digitCases: [AccountType, string, string, boolean][] = [
    ["asset", "cash", "1999", true], ["asset", "cash", "2999", false],
    ["liability", "tax", "2999", true], ["liability", "tax", "1999", false],
    ["equity", "equity", "3999", true], ["equity", "equity", "4999", false],
    ["income", "sales", "4999", true], ["income", "sales", "5999", false],
    ["expense", "operating-expense", "5000", true], ["expense", "operating-expense", "6000", true],
    ["expense", "operating-expense", "7000", true], ["expense", "operating-expense", "8999", true],
    ["expense", "operating-expense", "4999", false], ["expense", "operating-expense", "9000", false],
    ["expense", "operating-expense", "0000", false],
  ];
  it.each(digitCases)("%s/%s code %s accepted=%s", (type, subType, code, want) => {
    const r = parse({ type, subType, code });
    expect(r.success).toBe(want);
    if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("The first digit of the code must match the type.");
  });
  it("sub-type must belong to the type; unknown type, status or empty parentId refused", () => {
    const r = parse({ type: "asset", code: "1999", subType: "operating-expense" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.map((i) => i.message)).toContain("The sub-type must belong to the type.");
    expect(parse({ subType: "" }).success).toBe(false);
    expect(parse({ type: "cost" as never }).success).toBe(false);
    expect(parse({ status: "deleted" as never }).success).toBe(false);
    expect(parse({ parentId: "" }).success).toBe(false);
    expect(parse({ parentId: "h" }).success).toBe(true);
    expect(AccountSchema.safeParse({ ...ok, id: "" }).success).toBe(false);
  });
});

describe("chartFrom edges", () => {
  it("empty records equal the starter chart field by field, all active", () => {
    const c = chartFrom([]);
    expect(c).toHaveLength(45);
    // chartFrom sorts by code, so 5300 sits after 5100 and 1330 after 1320 rather than last as in STARTER_CHART.
    const sorted = [...STARTER_CHART].sort((x, y) => (x.code < y.code ? -1 : x.code > y.code ? 1 : 0));
    c.forEach((x, i) => expect(x).toEqual({ ...sorted[i], status: "active" }));
    expect(c.map((x) => x.code).indexOf("5300")).toBe(c.map((x) => x.code).indexOf("5100") + 1);
    const at1320 = c.map((x) => x.code).indexOf("1320");
    expect(c.slice(at1320, at1320 + 3).map((x) => x.code)).toEqual(["1320", "1330", "1400"]);
  });
  it("a renamed system account keeps code, type, sub-type and normal side; heading resolves", () => {
    const head = rec({ id: "h", code: "6300", name: "Store running costs" });
    const sys = rec({ id: "s", code: "4050", name: "Returns", type: "expense", subType: "operating-expense", parentId: "h" });
    const c = chartFrom([sys, head]);
    expect(c.find((x) => x.code === "4050")).toEqual({
      code: "4050", name: "Returns", type: "income", subType: "sales-returns", normal: "debit", status: "active", parentCode: "6300",
    });
  });
  it("two records with one system code still give one entry", () => {
    const c = chartFrom([rec({ id: "s1", code: "1100", name: "Bank A" }), rec({ id: "s2", code: "1100", name: "Bank B" })]);
    expect(c.filter((x) => x.code === "1100")).toHaveLength(1);
    expect(c).toHaveLength(45);
  });
  it("an orphan parentId leaves no parentCode", () => {
    const c = chartFrom([rec({ id: "k", code: "6310", parentId: "gone" })]);
    const kid = c.find((x) => x.code === "6310")!;
    expect(kid.parentCode).toBeUndefined();
    expect("parentCode" in kid).toBe(false);
  });
  it("sorts founder accounts between system ones by code, whatever the record order", () => {
    const recs = ["8000", "1500", "6310", "2600", "5050"].map((code, i) =>
      rec({ id: `r${i}`, code, type: ({ "1": "asset", "2": "liability" } as Record<string, AccountType>)[code[0]!] ?? "expense",
        subType: ({ "1": "current-asset", "2": "payable" } as Record<string, string>)[code[0]!] ?? "operating-expense" }),
    );
    const codes = chartFrom(recs).map((x) => x.code);
    expect(codes).toHaveLength(50);
    expect(codes).toEqual([...codes].sort());
    expect(codes.indexOf("1500")).toBe(codes.indexOf("1410") + 1);
  });
  it("founder status passes through; founder normal side from its type", () => {
    const c = chartFrom([rec({ id: "r", code: "4300", type: "income", subType: "other-income", status: "retired" })]);
    expect(c.find((x) => x.code === "4300")).toMatchObject({ status: "retired", normal: "credit" });
  });
  it("returned entries are frozen", () => {
    for (const x of chartFrom([rec({ id: "k", code: "6310" })])) expect(Object.isFrozen(x)).toBe(true);
  });
});

describe("accountProblem exact sentences", () => {
  const head = rec({ id: "h", code: "6300", name: "Store running costs" });
  const kid = rec({ id: "k", code: "6310", parentId: "h" });

  it("first digit sentence per type", () => {
    expect(accountProblem(rec({ id: "n", code: "2999", type: "asset", subType: "cash" }), undefined, [], none)).toBe(
      "The code of asset accounts starts with 1.",
    );
    expect(accountProblem(rec({ id: "n", code: "5999", type: "income", subType: "sales" }), undefined, [], none)).toBe(
      "The code of income accounts starts with 4.",
    );
    expect(accountProblem(rec({ id: "n", code: "9000" }), undefined, [], none)).toBe("The code of expense accounts starts with 5, 6, 7 or 8.");
    expect(accountProblem(rec({ id: "n", code: "8999" }), undefined, [], none)).toBeNull();
  });
  it("sub-type sentence", () => {
    expect(accountProblem(rec({ id: "n", code: "1999", type: "asset", subType: "sales" }), undefined, [], none)).toBe(
      "sales is not a asset sub-type.",
    );
  });
  it("a system code on a new record is a duplicate even with no records", () => {
    expect(accountProblem(rec({ id: "n", code: "6200" }), undefined, [], none)).toBe("Code 6200 is already in the chart.");
  });
  it("editing a founder code onto a system code or another founder code is a duplicate", () => {
    expect(accountProblem({ ...kid, code: "6200" }, kid, [head, kid], none)).toBe("Code 6200 is already in the chart.");
    expect(accountProblem({ ...kid, code: "6300", parentId: undefined }, kid, [head, kid], none)).toBe("Code 6300 is already in the chart.");
  });
  it("saving a record unchanged is not a duplicate of itself", () => {
    expect(accountProblem(kid, kid, [head, kid], none)).toBeNull();
  });
  it("a system account cannot change code, type or sub-type", () => {
    const sys = rec({ id: "s", code: "6100", name: "Gateway fees" });
    const msg = "6100 Gateway fees is a system account; its code, type and sub-type cannot change.";
    expect(accountProblem({ ...sys, code: "6101" }, sys, [sys], none)).toBe(msg);
    expect(accountProblem({ ...sys, subType: "exchange-loss" }, sys, [sys], none)).toBe(msg);
    expect(accountProblem({ ...sys, code: "5101", type: "expense", subType: "price-variance" }, sys, [sys], none)).toBe(msg);
  });
  it("edits after posting: code, type, sub-type frozen; rename and moving under a heading allowed", () => {
    const loose = rec({ id: "k", code: "6310" });
    const posted = new Set(["6310"]);
    const msg = "6310 Store rent already has postings; its code, type and sub-type cannot change.";
    expect(accountProblem({ ...loose, code: "6311" }, loose, [head, loose], posted)).toBe(msg);
    expect(accountProblem({ ...loose, subType: "exchange-loss" }, loose, [head, loose], posted)).toBe(msg);
    expect(accountProblem({ ...loose, code: "5310", subType: "cost-of-sales" }, loose, [head, loose], posted)).toBe(msg);
    expect(accountProblem({ ...loose, name: "Shop rent" }, loose, [head, loose], posted)).toBeNull();
    expect(accountProblem({ ...loose, parentId: "h" }, loose, [head, loose], posted)).toBeNull();
    // postings on another code do not freeze this one
    expect(accountProblem({ ...loose, code: "6311" }, loose, [head, loose], new Set(["6311x", "6300"]))).toBeNull();
  });
  it("a heading can't be posted to: a posted account cannot become a heading, nor take children", () => {
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "h" }), undefined, [head], new Set(["6300"]))).toBe(
      "6300 Store running costs has postings, so it cannot be a heading.",
    );
    expect(accountProblem(head, head, [head, kid], new Set(["6300"]))).toBe("6300 Store running costs has postings, so it cannot be a heading.");
  });
  it("child type and sub-type must equal the heading's", () => {
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "h", subType: "exchange-loss" }), undefined, [head], none)).toBe(
      "Under 6300 Store running costs the account must be expense, operating-expense.",
    );
    expect(accountProblem({ ...head, subType: "price-variance" }, head, [head, kid], none)).toBe(
      "6310 Store rent must keep the type and sub-type of its heading 6300 Store running costs.",
    );
  });
  it("no nested headings, both directions", () => {
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "k" }), undefined, [head, kid], none)).toBe(
      "6310 Store rent is under a heading, so it cannot be a heading itself.",
    );
    const other = rec({ id: "o", code: "6400", name: "Selling and marketing" });
    expect(accountProblem({ ...head, parentId: "o" }, head, [head, kid, other], none)).toBe(
      "6300 Store running costs has accounts under it, so it cannot go under a heading.",
    );
  });
  it("a system account cannot be a heading, as parent or with children", () => {
    const sys = rec({ id: "s", code: "1100", name: "Bank", type: "asset", subType: "cash" });
    expect(accountProblem(rec({ id: "n", code: "1150", type: "asset", subType: "cash", parentId: "s" }), undefined, [sys], none)).toBe(
      "1100 Bank is a system account and cannot be a heading.",
    );
    const under = rec({ id: "u", code: "1150", type: "asset", subType: "cash", parentId: "s" });
    expect(accountProblem(sys, sys, [sys, under], none)).toBe("1100 Bank is a system account and cannot be a heading.");
  });
  it("an account cannot be its own heading or point at a missing one", () => {
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "n" }), undefined, [], none)).toBe("The heading is not in the chart.");
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "zz" }), undefined, [head], none)).toBe("The heading is not in the chart.");
  });
  it("a child can't be brought back while its heading is retired; a retired child can be saved", () => {
    const rHead = { ...head, status: "retired" as const };
    const rKid = { ...kid, status: "retired" as const };
    expect(accountProblem({ ...rKid, status: "active" }, rKid, [rHead, rKid], none)).toBe(
      "6300 Store running costs is retired; bring it back first.",
    );
    expect(accountProblem({ ...rKid, name: "Old rent" }, rKid, [rHead, rKid], none)).toBeNull();
    expect(accountProblem(rec({ id: "n", code: "6320", parentId: "h" }), undefined, [rHead], none)).toBe(
      "6300 Store running costs is retired; bring it back first.",
    );
  });
});

describe("retireBlocker edges", () => {
  const head = rec({ id: "h", code: "6300", name: "Store running costs" });
  const kid = rec({ id: "k", code: "6310", parentId: "h" });

  it("system account sentence, even with zero balances", () => {
    expect(retireBlocker(rec({ id: "s", code: "1100", name: "Bank" }), [], [])).toBe("1100 Bank is a system account and cannot be retired.");
  });
  it("heading with an active child sentence; precedes a balance", () => {
    expect(retireBlocker(head, [head, kid], [{ companyId: "in", closing: 100 }])).toBe(
      "6300 Store running costs still has active accounts under it. Retire them first.",
    );
  });
  it("a balance in the second company is named with its currency", () => {
    expect(
      retireBlocker(kid, [kid], [{ companyId: "in", closing: 0 }, { companyId: "sg", closing: 12345, companyName: "ENZI Singapore", currency: "SGD" }]),
    ).toBe("6310 Store rent still has a balance of S$123.45 in ENZI Singapore. Move it first.");
  });
  it("SGD amounts of four digits or more are grouped en-SG", () => {
    expect(retireBlocker(kid, [kid], [{ companyId: "sg", closing: 123456, companyName: "ENZI Singapore", currency: "SGD" }])).toBe(
      "6310 Store rent still has a balance of S$1,234.56 in ENZI Singapore. Move it first.",
    );
  });
  it("a positive balance in the first company; falls back to companyId without a name", () => {
    expect(retireBlocker(kid, [kid], [{ companyId: "in", closing: 1 }, { companyId: "sg", closing: 0 }])).toBe(
      "6310 Store rent still has a balance of ₹0.01 in in. Move it first.",
    );
  });
  it("credit balance is shown without a sign", () => {
    expect(retireBlocker(kid, [kid], [{ companyId: "in", closing: -250, companyName: "ENZI India" }])).not.toMatch(/-/);
  });
  it("zero in every company, or no balances, allows retire", () => {
    expect(retireBlocker(kid, [kid], [{ companyId: "in", closing: 0 }, { companyId: "sg", closing: 0 }])).toBeNull();
    expect(retireBlocker(kid, [kid], [])).toBeNull();
    expect(retireBlocker(kid, [kid], [{ companyId: "in", closing: -0 }])).toBeNull();
  });
  it("D5 demo sentence, word for word", () => {
    expect(retireBlocker(kid, [head, kid], [{ companyId: "in", closing: 5000000, companyName: "ENZI India", currency: "INR" }])).toBe(
      "6310 Store rent still has a balance of ₹50,000.00 in ENZI India. Move it first.",
    );
  });
});

describe("postedCodes across journals", () => {
  const line = (account: string) => ({ account, debit: 1, credit: 0 });
  it("unions codes from many journals and lines, once each", () => {
    const js = [
      { lines: [line("1100"), line("4000"), line("2200")] },
      { lines: [] },
      { lines: [line("1100"), line("6310")] },
      { lines: [line("6310"), line("6310"), line("5000")] },
    ];
    const s = postedCodes(js as never);
    expect([...s].sort()).toEqual(["1100", "2200", "4000", "5000", "6310"]);
    expect(s.has("6300")).toBe(false);
  });
  it("feeds accountProblem: a code posted in any journal is frozen", () => {
    const k = rec({ id: "k", code: "6310" });
    const posted = postedCodes([{ lines: [line("1100")] }, { lines: [line("6310")] }] as never);
    expect(accountProblem({ ...k, code: "6311" }, k, [k], posted)).toMatch(/already has postings/);
    expect(isSystem("6310")).toBe(false);
  });
});
