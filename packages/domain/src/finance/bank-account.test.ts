import { describe, expect, it } from "vitest";

import { BankAccountSchema, bankPostAccounts, nextLedgerCode } from "./bank-account";
import { STARTER_CHART, type ChartAccount } from "./books";

const account = {
  id: "bank-in-main", createdAt: "2026-11-01", updatedAt: "2026-11-01", name: "Main account", companyId: "co-in",
  kind: "bank", ledgerCode: "1100", bankName: "Demo bank", last4: "", startOn: "2026-11-01",
};
const cash = (code: string, status: "active" | "retired" = "active"): ChartAccount => ({
  code, name: `Account ${code}`, type: "asset", subType: "cash", normal: "debit", status,
});

describe("BankAccountSchema", () => {
  it("takes empty or exactly 4 digits", () => {
    for (const last4 of ["", "0000"]) expect(BankAccountSchema.safeParse({ ...account, last4 }).success).toBe(true);
    for (const last4 of ["123", "12345", "12a4"]) expect(BankAccountSchema.safeParse({ ...account, last4 }).success).toBe(false);
  });
  it("needs a real start date", () => expect(BankAccountSchema.safeParse({ ...account, startOn: "2026-02-30" }).success).toBe(false));
});

describe("nextLedgerCode", () => {
  it("starts at 1150 and skips retired codes", () => {
    expect(nextLedgerCode(STARTER_CHART)).toEqual({ ok: true, code: "1150" });
    expect(nextLedgerCode([...STARTER_CHART, cash("1150", "retired"), cash("1151")])).toEqual({ ok: true, code: "1152" });
  });
  it("refuses when 1150-1199 are full", () => {
    const full = Array.from({ length: 50 }, (_, i) => cash(String(1150 + i)));
    expect(nextLedgerCode(full)).toEqual({ ok: false, error: "All bank account codes 1150-1199 are used." });
  });
});

describe("bankPostAccounts (R6)", () => {
  it("leaves out headings, retired, cash, inventory and control accounts", () => {
    const heading: ChartAccount = { code: "6300", name: "Store costs", type: "expense", subType: "operating-expense", normal: "debit", status: "active" };
    const chart: ChartAccount[] = [
      ...STARTER_CHART,
      heading,
      { ...heading, code: "6310", name: "Store rent", parentCode: "6300" },
      { ...heading, code: "6999", name: "Old costs", status: "retired" },
    ];
    const codes = bankPostAccounts(chart).map((c) => c.code);
    expect(codes).toContain("6310");
    expect(codes).toContain("2170");
    for (const code of ["6300", "6999", "1100", "1300", "1250", "2000", "2100", "2300", "2400", "2410", "2500"])
      expect(codes).not.toContain(code);
  });
});
