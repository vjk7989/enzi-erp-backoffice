import { z } from "zod";

import { can } from "../access";
import { isRealDate } from "../dates";
import type { Actor, Result } from "../procurement/requisition";

export const SETTING_KEYS = ["transferMarkupPct", "importIgstRecoverable"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export const BookSettingSchema = z.object({
  key: z.enum(SETTING_KEYS),
  value: z.union([z.number(), z.boolean()]),
  status: z.enum(["placeholder", "confirmed"]),
  confirmedBy: z.string().optional(),
  confirmedOn: z.string().optional(),
  note: z.string().optional(),
});
export type BookSetting = z.infer<typeof BookSettingSchema>;

export const BookSchema = z.object({
  companyId: z.string().min(1),
  currency: z.string().min(1),
  fiscalStartMonth: z.number().int().min(1).max(12),
  status: z.enum(["active", "draft"]),
  settings: z.array(BookSettingSchema),
});
export type Book = z.infer<typeof BookSchema>;

export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";

/** The sub-types under each type; a sub-type drives the statement line (ADR-068). */
export const ACCOUNT_SUBTYPES = {
  asset: ["cash", "receivable", "inventory", "current-asset", "fixed-asset"],
  liability: ["payable", "tax", "current-liability", "long-term-liability"],
  equity: ["equity"],
  income: ["sales", "sales-returns", "other-income", "exchange-gain"],
  expense: ["cost-of-sales", "price-variance", "operating-expense", "exchange-loss"],
} as const satisfies Record<AccountType, readonly string[]>;
export type AccountSubType = (typeof ACCOUNT_SUBTYPES)[AccountType][number];

export type ChartAccount = {
  code: string;
  name: string;
  type: AccountType;
  subType: AccountSubType;
  normal: "debit" | "credit";
  parentCode?: string;
  status?: "active" | "retired";
};

/** Normal side comes from the type; sales-returns is contra-income and carries a debit. */
export const normalSide = (type: AccountType, subType: AccountSubType): "debit" | "credit" =>
  type === "asset" || type === "expense" || subType === "sales-returns" ? "debit" : "credit";

const a = (code: string, name: string, type: AccountType, subType: AccountSubType): ChartAccount =>
  Object.freeze({ code, name, type, subType, normal: normalSide(type, subType) });

/** The starter chart, the same in every book (ADR-055). */
export const STARTER_CHART: readonly ChartAccount[] = Object.freeze([
  a("1100", "Bank", "asset", "cash"),
  a("1110", "Cash in transit", "asset", "cash"),
  a("1120", "Till cash", "asset", "cash"),
  a("1130", "Card/UPI clearing", "asset", "cash"),
  a("1140", "Gateway clearing", "asset", "cash"),
  a("1250", "IC receivable", "asset", "receivable"),
  a("1300", "Inventory finished goods", "asset", "inventory"),
  a("1310", "Inventory raw materials", "asset", "inventory"),
  a("1320", "Goods in transit (SG)", "asset", "inventory"),
  a("1400", "GST input", "asset", "current-asset"),
  a("1410", "Import IGST recoverable", "asset", "current-asset"),
  a("2000", "Trade payables", "liability", "payable"),
  a("2100", "GRNI", "liability", "payable"),
  a("2150", "Accrued freight", "liability", "payable"),
  a("2160", "Customs duty payable", "liability", "tax"),
  a("2170", "TDS payable", "liability", "tax"),
  a("2200", "CGST output", "liability", "tax"),
  a("2210", "SGST output", "liability", "tax"),
  a("2220", "IGST output", "liability", "tax"),
  a("2300", "Customer advances", "liability", "current-liability"),
  a("2400", "Store credit liability", "liability", "current-liability"),
  a("2410", "Points liability", "liability", "current-liability"),
  a("2500", "IC payable", "liability", "payable"),
  a("3000", "Share capital", "equity", "equity"),
  a("3100", "Retained earnings", "equity", "equity"),
  a("4000", "Sales store", "income", "sales"),
  a("4010", "Sales online", "income", "sales"),
  a("4050", "Sales returns", "income", "sales-returns"),
  a("4100", "IC sales", "income", "sales"),
  a("4200", "Penalty and claims income", "income", "other-income"),
  a("4900", "Exchange gain", "income", "exchange-gain"),
  a("5000", "COGS", "expense", "cost-of-sales"),
  a("5010", "IC cost of sales", "expense", "cost-of-sales"),
  a("5100", "Purchase price variance", "expense", "price-variance"),
  a("6000", "Loyalty points expense", "expense", "operating-expense"),
  a("6100", "Gateway fees", "expense", "operating-expense"),
  a("6200", "Cash over/short", "expense", "operating-expense"),
  a("6900", "Exchange loss", "expense", "exchange-loss"),
  a("5300", "Stock shrinkage", "expense", "cost-of-sales"),
  a("1330", "Work in progress", "asset", "inventory"),
  a("6010", "Goodwill to customers", "expense", "operating-expense"),
  a("6210", "Store petty expenses", "expense", "operating-expense"),
  a("1200", "Trade receivables", "asset", "receivable"),
  a("4020", "Sales business", "income", "sales"),
  a("6600", "Bad debts", "expense", "operating-expense"),
]);

/** The chart account for a code; refuses a code the chart does not have. */
export function account(code: string, chart: readonly ChartAccount[] = STARTER_CHART): ChartAccount {
  const found = chart.find((c) => c.code === code);
  if (!found) throw new Error(`Account ${code} is not in the chart.`);
  return found;
}

/** One sentence when nothing may be posted to this book, else undefined. */
export function bookProblem(book: Book): string | undefined {
  return book.status === "draft" ? "This book is not set up." : undefined;
}

/** Confirms one setting with a note and a date; returns the new settings list. */
export function confirmSetting(
  book: Book,
  key: SettingKey,
  value: number | boolean,
  user: Actor,
  note: string,
  on: string,
): Result<{ settings: BookSetting[] }> {
  if (!can(user, "adviser.confirm")) return { ok: false, error: "Only finance or the founder can confirm a setting." };
  if (!note.trim()) return { ok: false, error: "Say what the adviser confirmed." };
  if (!isRealDate(on)) return { ok: false, error: "Give the confirmation date as YYYY-MM-DD." };
  if (!SETTING_KEYS.includes(key)) return { ok: false, error: `${key} is not a book setting.` };
  if (key === "transferMarkupPct" && !(typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100))
    return { ok: false, error: "The transfer markup is a number from 0 to 100." };
  if (key === "importIgstRecoverable" && typeof value !== "boolean")
    return { ok: false, error: "Import IGST recoverable is yes or no." };
  const next: BookSetting = { key, value, status: "confirmed", confirmedBy: user.name, confirmedOn: on, note: note.trim() };
  const has = book.settings.some((s) => s.key === key);
  const settings = has ? book.settings.map((s) => (s.key === key ? next : s)) : [...book.settings, next];
  return { ok: true, patch: { settings } };
}
