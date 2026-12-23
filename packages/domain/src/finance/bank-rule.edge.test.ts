import { describe, expect, it } from "vitest";

import { BankRuleSchema, ruleFor, type BankRule } from "./bank-rule";

const rule = (id: string, createdAt: string, more: Partial<BankRule> = {}): BankRule =>
  BankRuleSchema.parse({ id, createdAt, updatedAt: createdAt, accountId: "a", text: "Rent", direction: "out", ledgerCode: "6500", ...more });
const line = (description: string, amountMinor = -100, accountId = "a") => ({ accountId, description, amountMinor });

describe("ruleFor (AC5, R8)", () => {
  it("matches the text in any case, inside the description", () => {
    const r = [rule("r", "2026-12-01", { text: "STORE rent" })];
    expect(ruleFor(line("neft store RENT dec"), r)?.id).toBe("r");
    expect(ruleFor(line("store ren"), r)).toBeUndefined();
    expect(ruleFor(line(""), r)).toBeUndefined();
  });

  it("ignores a rule of another account", () => {
    expect(ruleFor(line("rent"), [rule("b", "2026-11-01", { accountId: "b" })])).toBeUndefined();
    expect(ruleFor(line("rent", -100, "b"), [rule("a1", "2026-11-01"), rule("b1", "2026-12-01", { accountId: "b" })])?.id).toBe("b1");
  });

  it("respects in vs out", () => {
    const r = [rule("out", "2026-12-01"), rule("in", "2026-12-02", { direction: "in" })];
    expect(ruleFor(line("rent", -1), r)?.id).toBe("out");
    expect(ruleFor(line("rent", 1), r)?.id).toBe("in");
    expect(ruleFor(line("rent", 1), [rule("out", "2026-12-01")])).toBeUndefined();
  });

  it("picks the oldest of two matching rules, whatever their order in the list", () => {
    const older = rule("older", "2026-11-30T09:00:00.000Z", { text: "rent" });
    const newer = rule("newer", "2026-12-01T09:00:00.000Z", { text: "store rent", ledgerCode: "6310" });
    expect(ruleFor(line("store rent"), [newer, older])?.id).toBe("older");
    expect(ruleFor(line("store rent"), [older, newer])?.id).toBe("older");
    expect(ruleFor(line("store rent"), [])).toBeUndefined();
  });

  it("refuses rule text under 3 characters after trimming, accepts exactly 3", () => {
    const parse = (text: string) => BankRuleSchema.safeParse({ id: "r", createdAt: "t", updatedAt: "t", accountId: "a", text, direction: "out", ledgerCode: "6500" });
    expect(parse("ab").success).toBe(false);
    expect(parse("  ab  ").success).toBe(false);
    expect(parse("").success).toBe(false);
    expect(parse("abc").success).toBe(true);
  });
});
