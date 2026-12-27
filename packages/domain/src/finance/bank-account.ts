import { z } from "zod";

import { StatementMappingSchema } from "./bank-statement";
import type { ChartAccount } from "./books";

export const BankAccountSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  name: z.string().trim().min(1, "Name the account.").max(60, "Use at most 60 characters for the name."),
  companyId: z.string().min(1),
  kind: z.enum(["bank", "cash"]),
  ledgerCode: z.string().regex(/^\d{4}$/, "The code is four digits."),
  bankName: z.string().optional(),
  /** Only the last 4 digits are kept, never the full number. */
  last4: z.string().regex(/^(\d{4})?$/, "Enter the last 4 digits only."),
  startOn: z.iso.date(),
  /** The remembered statement column mapping. */
  mapping: StatementMappingSchema.optional(),
});
export type BankAccount = z.infer<typeof BankAccountSchema>;

/** The first code in 1150-1199 that no chart account has; a retired account still holds its code. */
export function nextLedgerCode(chart: readonly ChartAccount[]): { ok: true; code: string } | { ok: false; error: string } {
  const used = new Set(chart.map((c) => c.code));
  for (let n = 1150; n <= 1199; n++) if (!used.has(String(n))) return { ok: true, code: String(n) };
  return { ok: false, error: "All bank account codes 1150-1199 are used." };
}

export const CONTROL_ACCOUNTS: readonly string[] = ["1200", "1250", "2000", "2100", "2300", "2400", "2410", "2500"];
/** Inventory accounts and the control list: only the system, or the founder with a reason, posts here. */
export const isControlAccount = (a: Pick<ChartAccount, "code" | "subType">): boolean => a.subType === "inventory" || CONTROL_ACCOUNTS.includes(a.code);

/** The accounts a bank line can be posted to: active, not a heading, not cash, inventory or a control account. */
export function bankPostAccounts(chart: readonly ChartAccount[]): ChartAccount[] {
  const headings = new Set(chart.flatMap((c) => (c.parentCode ? [c.parentCode] : [])));
  return chart.filter(
    (c) => c.status !== "retired" && !headings.has(c.code) && c.subType !== "cash" && !isControlAccount(c),
  );
}
