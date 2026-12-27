import { z } from "zod";
import { recordFields } from "../procurement/requisition";

/** The website, the stores and sales to businesses, by invoice series. */
export const CHANNELS = [
  { key: "W", label: "Web" },
  { key: "BD", label: "Bandra" },
  { key: "KM", label: "Khan Market" },
  { key: "IN", label: "Indiranagar" },
  { key: "JH", label: "Jubilee Hills" },
  { key: "B", label: "Business" },
] as const;

/** What one place should sell in one calendar month, in rupees including GST (R7). The id is `${month}:${place}`, so there is one per place and month. */
export const SalesTargetSchema = z.object({
  ...recordFields,
  place: z.enum(CHANNELS.map((c) => c.key)),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month"),
  amount: z.number("Enter an amount above zero.").positive("Enter an amount above zero."),
});
export type SalesTarget = z.infer<typeof SalesTargetSchema>;

/** Percent of the target reached, one decimal, and what is still to sell (never below zero). Null without a target. */
export function progress(target: number | undefined, sold: number): { pct: number; left: number } | null {
  if (!target) return null;
  return { pct: Math.round((sold / target) * 1000) / 10, left: Math.max(0, Math.round((target - sold) * 100) / 100) };
}
