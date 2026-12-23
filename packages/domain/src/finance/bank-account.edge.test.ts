import { describe, expect, it } from "vitest";

import { BankAccountSchema, bankPostAccounts, nextLedgerCode } from "./bank-account";
import { STARTER_CHART, type ChartAccount } from "./books";

const account = {
  id: "bank-in-2", createdAt: "2026-12-01", updatedAt: "2026-12-01", name: "Savings", companyId: "co-in",
  kind: "bank", ledgerCode: "1150", last4: "", startOn: "2026-12-01",
};
const acc = (code: string, over: Partial<ChartAccount> = {}): ChartAccount => ({
  code, name: `Account ${code}`, type: "asset", subType: "cash", normal: "debit", status: "active", ...over,
});
const range = (from: number, to: number, over: Partial<ChartAccount> = {}) =>
  Array.from({ length: to - from + 1 }, (_, i) => acc(String(from + i), over));

describe("BankAccountSchema last4 (AC1)", () => {
  it.each(["123", "12345", "12a4", " 1234", "1234 "])("refuses %j", (last4) => {
    const out = BankAccountSchema.safeParse({ ...account, last4 });
    expect(out.success).toBe(false);
    if (!out.success) expect(out.error.issues[0]?.message).toBe("Enter the last 4 digits only.");
  });
  it("takes an empty value and exactly 4 digits", () => {
    for (const last4 of ["", "1234", "0000"]) expect(BankAccountSchema.safeParse({ ...account, last4 }).success).toBe(true);
  });
});

describe("nextLedgerCode (AC2)", () => {
  it("gives 1150 on an empty chart", () => expect(nextLedgerCode([])).toEqual({ ok: true, code: "1150" }));
  it("gives 1199 when only the last code is free", () =>
    expect(nextLedgerCode(range(1150, 1198))).toEqual({ ok: true, code: "1199" }));
  it("fills a gap in the middle before the end", () =>
    expect(nextLedgerCode([...range(1150, 1169), ...range(1171, 1180)])).toEqual({ ok: true, code: "1170" }));
  it("does not reuse a retired 1150", () =>
    expect(nextLedgerCode([...STARTER_CHART, acc("1150", { status: "retired" })])).toEqual({ ok: true, code: "1151" }));
  it("treats a non-cash account inside the range as taken", () =>
    expect(nextLedgerCode([...STARTER_CHART, acc("1150", { subType: "current-asset" })])).toEqual({ ok: true, code: "1151" }));
  it("ignores codes outside the range (1149, 1200)", () =>
    expect(nextLedgerCode([acc("1149"), acc("1200")])).toEqual({ ok: true, code: "1150" }));
  it("refuses with a sentence when all 50 are used, retired ones included", () => {
    const full = [...range(1150, 1174), ...range(1175, 1199, { status: "retired" })];
    expect(full).toHaveLength(50);
    expect(nextLedgerCode(full)).toEqual({ ok: false, error: "All bank account codes 1150-1199 are used." });
  });
});

describe("bankPostAccounts (AC3, R6)", () => {
  const codes = (chart: readonly ChartAccount[]) => bankPostAccounts(chart).map((c) => c.code);

  it.each(["1250", "2000", "2100", "2300", "2400", "2410", "2500"])("leaves out control account %s", (code) =>
    expect(codes(STARTER_CHART)).not.toContain(code));
  it("leaves out every cash and inventory sub-type, including a bank account in 1150-1199", () => {
    const chart = [...STARTER_CHART, acc("1150"), acc("1160", { subType: "inventory" })];
    const out = bankPostAccounts(chart);
    for (const c of out) expect(["cash", "inventory"]).not.toContain(c.subType);
    for (const code of ["1100", "1110", "1120", "1130", "1140", "1150", "1160", "1300", "1310", "1320", "1330"])
      expect(out.map((c) => c.code)).not.toContain(code);
  });
  it("keeps a non-cash account inside 1150-1199", () =>
    expect(codes([...STARTER_CHART, acc("1170", { subType: "current-asset" })])).toContain("1170"));
  it("leaves out a heading (even with only a retired child) and a retired account, keeps the active child", () => {
    const op = { type: "expense", subType: "operating-expense", normal: "debit" } as const;
    const chart = [
      ...STARTER_CHART,
      acc("6500", op), acc("6510", { ...op, parentCode: "6500" }),
      acc("6600", op), acc("6610", { ...op, parentCode: "6600", status: "retired" }),
    ];
    const out = codes(chart);
    expect(out).toContain("6510");
    for (const code of ["6500", "6600", "6610"]) expect(out).not.toContain(code);
  });
  it("keeps ordinary accounts (no status means active) and returns [] for an empty chart", () => {
    const out = codes(STARTER_CHART);
    for (const code of ["1400", "2170", "3000", "4000", "6100", "6900"]) expect(out).toContain(code);
    expect(bankPostAccounts([])).toEqual([]);
  });
});
