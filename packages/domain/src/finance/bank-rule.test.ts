import { describe, expect, it } from "vitest";

import { BankRuleSchema, ruleFor, type BankRule } from "./bank-rule";

const rule = (id: string, createdAt: string, more: Partial<BankRule> = {}): BankRule =>
  BankRuleSchema.parse({ id, createdAt, updatedAt: createdAt, accountId: "a", text: "bank charges", direction: "out", ledgerCode: "6500", ...more });
const line = { accountId: "a", description: "Monthly BANK Charges", amountMinor: -25000 };

describe("ruleFor", () => {
  it("ignores case and takes the oldest rule of the account and direction", () => {
    const rules = [rule("new", "2026-12-02"), rule("old", "2026-12-01"), rule("in", "2026-11-01", { direction: "in" }), rule("b", "2026-11-01", { accountId: "b" })];
    expect(ruleFor(line, rules)?.id).toBe("old");
    expect(ruleFor({ ...line, amountMinor: 1 }, rules)?.id).toBe("in");
    expect(ruleFor({ ...line, description: "rent" }, rules)).toBeUndefined();
  });

  it("needs at least 3 characters of text", () => {
    expect(() => rule("x", "t", { text: " ab " })).toThrow();
  });
});
