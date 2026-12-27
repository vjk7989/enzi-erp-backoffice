import { z } from "zod";
import { can } from "../access";
import { isMoney } from "../finance/money";
import { HistoryEntrySchema, historyEntry, recordFields, type Actor, type Ctx, type HistoryEntry } from "../procurement/requisition";
import { GSTIN_FORMAT, STATE_ABBRS, STATE_CODES, STATE_NAMES, gstinCheckChar } from "./gst";
import { normalisePhone } from "./customer";

export const PlaceSchema = z.object({
  line: z.string().min(1),
  city: z.string().min(1),
  stateCode: z.enum(STATE_ABBRS),
  pin: z.string().regex(/^\d{6}$/),
});
export type Place = z.infer<typeof PlaceSchema>;

/** A business that buys on credit. 0 days and a limit of 0 mean "pay first" (R3). Never deleted, only switched off. */
export const BusinessCustomerSchema = z.object({
  ...recordFields,
  name: z.string().min(1),
  gstin: z.string().regex(GSTIN_FORMAT).optional(),
  phone: z.string().regex(/^\+91\d{10}$/),
  email: z.string().email().optional(),
  contact: z.string().optional(),
  billing: PlaceSchema,
  delivery: PlaceSchema,
  termsDays: z.number().int().min(0).max(180),
  /** Rupees. */
  creditLimit: z.number().min(0),
  active: z.boolean(),
  history: z.array(HistoryEntrySchema),
});
export type BusinessCustomer = z.infer<typeof BusinessCustomerSchema>;
export type BusinessCustomerInput = Omit<BusinessCustomer, "id" | "createdAt" | "updatedAt" | "history">;

const DETAILS = ["name", "gstin", "phone", "email", "contact", "billing", "delivery", "active"] as const;

const PLACES = [
  ["billing", "billing"],
  ["delivery", "delivery"],
] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const placeOf = (p: Place) => [p.line, p.city, p.stateCode, p.pin];
const valueOf = (c: BusinessCustomerInput, k: (typeof DETAILS)[number]) => (k === "billing" || k === "delivery" ? placeOf(c[k]) : c[k]);
const detailsChanged = (next: BusinessCustomerInput, before: BusinessCustomer) => DETAILS.some((k) => !same(valueOf(next, k), valueOf(before, k)));

/** First problem with the form, or undefined: name, mobile, address, PIN, state; GSTIN wrong, of another state than either address, or already used;
 *  days or limit changed without the right (R1 to R3). `before` is the saved record when editing. */
export function businessProblem(next: BusinessCustomerInput, before: BusinessCustomer | undefined, all: readonly BusinessCustomer[], user: Actor): string | undefined {
  if ((!before || detailsChanged(next, before)) && !can(user, "customer.manage")) return "Only people who can add and edit customers can change these details.";
  if ((next.termsDays !== (before?.termsDays ?? 0) || next.creditLimit !== (before?.creditLimit ?? 0)) && !can(user, "money.post")) {
    return "Only finance and the founder can change payment terms and the credit limit.";
  }
  if (!next.name.trim()) return "Enter the business name.";
  if (!normalisePhone(next.phone)) return "Enter a 10-digit Indian mobile number.";
  if (next.email && !z.string().email().safeParse(next.email).success) return "Enter a valid email address, or leave it empty.";
  for (const [key, label] of PLACES) {
    const p = next[key];
    if (!p.line.trim() || !p.city.trim()) return `Enter the ${label} address and city.`;
    if (!/^[1-9]\d{5}$/.test(p.pin)) return `Enter the 6-digit PIN code of the ${label} address, like 400050.`;
    if (!STATE_ABBRS.includes(p.stateCode)) return `Choose the state of the ${label} address.`;
  }
  const { gstin } = next;
  if (gstin) {
    if (!GSTIN_FORMAT.test(gstin)) return "Enter a 15-character GSTIN, like 27AAPFU0939F1ZV.";
    const check = gstinCheckChar(gstin.slice(0, 14));
    if (check !== gstin[14]) return `This GSTIN's last character is wrong. It should be ${check}.`;
    for (const [key, label] of PLACES) {
      const state = next[key].stateCode;
      if (STATE_CODES[state] !== gstin.slice(0, 2)) return `The ${label} address is in ${STATE_NAMES[state]}, but this GSTIN is from another state (${gstin.slice(0, 2)}).`;
    }
    const other = all.find((c) => c.id !== before?.id && c.gstin === gstin);
    if (other) return `${other.name} already uses this GSTIN.`;
  }
  if (!Number.isInteger(next.termsDays) || next.termsDays < 0 || next.termsDays > 180) return "Payment terms are a whole number of days from 0 to 180.";
  if (next.creditLimit !== 0 && !isMoney(next.creditLimit)) return "The credit limit is an amount of 0 or more, with at most 2 decimals.";
  return undefined;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** The history after this save: who added or changed the customer, and the terms from and to. */
export function businessHistory(next: BusinessCustomerInput, before: BusinessCustomer | undefined, ctx: Ctx): HistoryEntry[] {
  const lines: string[] = [];
  if (!before) lines.push("Added the customer.");
  else {
    if (next.active !== before.active) lines.push(next.active ? "Switched the customer on again." : "Switched the customer off.");
    if (detailsChanged({ ...next, active: before.active }, before)) lines.push("Changed the details.");
  }
  const days = before?.termsDays ?? 0;
  const limit = before?.creditLimit ?? 0;
  if (next.termsDays !== days) lines.push(`Payment terms changed from ${days} to ${next.termsDays} days.`);
  if (next.creditLimit !== limit) lines.push(`Credit limit changed from ${rupees(limit)} to ${rupees(next.creditLimit)}.`);
  return [...(before?.history ?? []), ...lines.map((text) => historyEntry(ctx, text))];
}
