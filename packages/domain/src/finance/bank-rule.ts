import { z } from "zod";

import type { BankLine } from "./bank-match";

/** "Money in / out containing {text}" suggests a ledger account on one bank account (E23 R8). */
export const BankRuleSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  accountId: z.string().min(1),
  text: z.string().trim().min(3, "Use at least 3 characters."),
  direction: z.enum(["in", "out"]),
  ledgerCode: z.string().regex(/^\d{4}$/, "Choose an account."),
  storeId: z.string().min(1).optional(),
});
export type BankRule = z.infer<typeof BankRuleSchema>;

/** The oldest rule of the line's account whose direction matches and whose text is in the description. */
export function ruleFor(line: Pick<BankLine, "accountId" | "description" | "amountMinor">, rules: readonly BankRule[]): BankRule | undefined {
  const text = line.description.toLowerCase();
  const direction = line.amountMinor > 0 ? "in" : "out";
  return rules
    .filter((r) => r.accountId === line.accountId && r.direction === direction && text.includes(r.text.toLowerCase()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
}
