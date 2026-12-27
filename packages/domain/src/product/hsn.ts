import { z } from "zod";
import { isRealDate } from "../dates";
import type { Department } from "./hierarchy";
import type { Style } from "./style";

export const ITC_ELIGIBILITY = ["inputs", "capital-goods", "ineligible"] as const;
export type ItcEligibility = (typeof ITC_ELIGIBILITY)[number];
export const ITC_LABELS: Record<ItcEligibility, string> = {
  inputs: "Input tax credit allowed",
  "capital-goods": "Capital goods",
  ineligible: "Not allowed",
};

export const HSN_CODE = /^\d{4}(\d{2}){0,2}$/;
export const GST_SLABS = [0, 5, 18, 40] as const;

const LIMIT_PROBLEM = "Enter the price limit per piece in whole rupees, like 2500.";
const ORDER_PROBLEM = "The rate up to the limit must be lower than the rate above it.";
const slab = z.number().refine((n) => (GST_SLABS as readonly number[]).includes(n), "Pick a rate of 0, 5, 18 or 40.");

export const RateRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flat"), rate: slab }),
  z
    .object({
      kind: z.literal("band"),
      low: slab,
      high: slab,
      upTo: z.number().refine((n) => Number.isInteger(n) && n > 0, LIMIT_PROBLEM),
    })
    .refine((r) => r.low < r.high, { message: ORDER_PROBLEM, path: ["high"] }),
]);
export type RateRule = z.infer<typeof RateRuleSchema>;

const day = z.string().refine((s) => isRealDate(s), "Use a real date, YYYY-MM-DD.");
const RateEntrySchema = z.object({ from: day, rule: RateRuleSchema });
export type RateEntry = z.infer<typeof RateEntrySchema>;

export const HsnCodeSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  code: z.string().regex(HSN_CODE),
  description: z.string().trim().min(1).max(120),
  rates: z
    .array(RateEntrySchema)
    .min(1)
    .refine((r) => r.every((e, i) => i === 0 || r[i - 1].from < e.from), "Rates must be in date order, one per date."),
});
export type HsnCode = z.infer<typeof HsnCodeSchema>;
type Master = Pick<HsnCode, "code" | "rates">;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-19" as "19 Dec 2026". */
function longDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}
function dayAfter(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** GST percent for one piece at a tax-inclusive price in rupees. */
export function rateFor(rule: RateRule, price: number): number {
  if (rule.kind === "flat") return rule.rate;
  const paise = Math.round(price * 100);
  // exact test of price / (1 + low) <= upTo, so the boundary does not depend on rounding
  return paise * 100 <= rule.upTo * 100 * (100 + rule.low) ? rule.low : rule.high;
}

/** GST percent for one piece at a price without tax: a flat rule's rate, or the low rate up to and including the band's limit. */
export function rateForNet(rule: RateRule, price: number): number {
  if (rule.kind === "flat") return rule.rate;
  return Math.round(price * 100) <= rule.upTo * 100 ? rule.low : rule.high;
}

export function rateText(rule: RateRule): string {
  if (rule.kind === "flat") return `${rule.rate}%`;
  return `${rule.low}% up to ₹${rule.upTo.toLocaleString("en-IN")} a piece, else ${rule.high}%`;
}

/** The rule in force on a date: the last entry that starts on or before it. */
export function ruleOn(record: Master, date: string): { rule: RateRule } | { problem: string } {
  const hit = [...record.rates].reverse().find((e) => e.from <= date);
  return hit ? { rule: hit.rule } : { problem: `HSN ${record.code} has no GST rate on ${longDate(date)}.` };
}

/** "5% from 1 Apr 2027" for the first entry after today, or "None planned". */
export function nextChange(record: Master, today: string): string {
  const next = record.rates.find((e) => e.from > today);
  return next ? `${rateText(next.rule)} from ${longDate(next.from)}` : "None planned";
}

/** The first sentence that stops a new or edited code, or null. Input is trimmed. */
export function hsnProblem(input: { code: string; description: string }, records: Array<Pick<HsnCode, "code">>): string | null {
  const code = input.code.trim();
  if (!code) return "Enter the HSN code.";
  if (!HSN_CODE.test(code)) return "Enter an HSN code of 4, 6 or 8 digits, like 6109.";
  if (records.some((r) => r.code === code)) return `HSN ${code} is already in the tax master.`;
  const description = input.description.trim();
  if (!description) return "Enter a description.";
  if (description.length > 120) return "Use 120 characters or fewer.";
  return null;
}

export type RateChange = { from: string; rule: RateRule };

/** The first sentence that stops a rate change, or null. A rate starts tomorrow at the earliest. */
export function rateChangeProblem(change: { from: string; rule: unknown }, today: string): string | null {
  const from = change.from.trim();
  if (!isRealDate(from)) return "Choose the date the new rate starts.";
  if (from <= today) {
    return `A new rate starts tomorrow at the earliest (${longDate(dayAfter(today))}). Invoices already issued keep their rate.`;
  }
  const parsed = RateRuleSchema.safeParse(change.rule);
  return parsed.success ? null : parsed.error.issues[0].message;
}

/** The record with the change in date order; a change on the same date replaces that entry. */
export function withRateChange<T extends Pick<HsnCode, "rates">>(record: T, change: RateChange): T {
  const rates = [...record.rates.filter((e) => e.from !== change.from), { from: change.from, rule: change.rule }];
  rates.sort((a, b) => (a.from < b.from ? -1 : 1));
  return { ...record, rates };
}

/** The sentence when a code is not in the master (R5), or null. */
export function hsnUseProblem(code: string, records: Array<Pick<HsnCode, "code">>, where: "form" | "sale"): string | null {
  const c = code.trim();
  if (records.some((r) => r.code === c)) return null;
  return where === "form"
    ? `HSN ${c} is not in the tax master. Add it in Tax master first.`
    : `HSN ${c} is not in the tax master, so it cannot be taxed. Add it in Tax master first.`;
}

/** The styles and departments that move from one code to another, optionally in one department. Materials never move. */
export function hsnMovePlan<S extends Pick<Style, "hsn" | "departmentId">, D extends Pick<Department, "id" | "hsn">>(
  move: { from: string; to: string; departmentId?: string },
  styles: S[],
  departments: D[],
): { styles: S[]; departments: D[] } | { problem: string } {
  if (move.from === move.to) return { problem: "Pick a different HSN code to move to." };
  const dep = move.departmentId;
  const plan = {
    styles: styles.filter((s) => s.hsn === move.from && (!dep || s.departmentId === dep)),
    departments: departments.filter((d) => d.hsn === move.from && (!dep || d.id === dep)),
  };
  if (!plan.styles.length && !plan.departments.length) return { problem: `Nothing uses HSN ${move.from} in this choice.` };
  return plan;
}
