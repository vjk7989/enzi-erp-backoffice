import { z } from "zod";
import { canSee } from "../access";
import { writtenDay } from "../dates";
import type { Company, Location } from "../masters";
import { HistoryEntrySchema, historyEntry, recordFields, type Ctx, type HistoryEntry } from "../procurement/requisition";

export const STAFF_TYPES = ["full-time", "contract", "per-visit"] as const;
export type StaffType = (typeof STAFF_TYPES)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** A person on the staff list, who may never sign in. No identity numbers, bank account, birth date, address, contact or health (section 3). Never deleted. */
export const StaffSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^EMP-\d{4,}$/),
  name: z.string().min(1),
  companyId: z.string().min(1),
  locationId: z.string().min(1),
  job: z.string().min(1),
  type: z.enum(STAFF_TYPES),
  joinedOn: day,
  leftOn: day.optional(),
  /** Days of the week off, 0 for Sunday to 6 for Saturday. */
  weeklyOff: z.array(z.number().int().min(0).max(6)),
  /** Days of paid leave a year. */
  paidLeaveDays: z.number().int().min(0).max(365),
  history: z.array(HistoryEntrySchema),
});
export type Staff = z.infer<typeof StaffSchema>;
export type StaffInput = Omit<Staff, "id" | "createdAt" | "updatedAt" | "number" | "history">;

/** Why this record cannot be saved: leaving before joining, a mill or factory as place, a place outside the company's country. */
export function staffProblem(s: StaffInput, places: readonly Location[], companies: readonly Company[]): string | undefined {
  if (!s.name.trim()) return "Enter the name.";
  if (!s.job.trim()) return "Enter the job.";
  const company = companies.find((c) => c.id === s.companyId);
  if (!company) return "Choose the company.";
  const place = places.find((l) => l.id === s.locationId);
  if (!place) return "Choose the place of work.";
  if (place.kind === "mill" || place.kind === "factory") return "Staff work at an office, a warehouse or a store, not at a mill or factory.";
  if (place.country !== company.country) return `${place.name} is not in ${company.country}, where ${company.name} is.`;
  if (!day.safeParse(s.joinedOn).success) return "Enter the joining date.";
  if (s.leftOn && s.leftOn < s.joinedOn) return "The leaving date cannot be before the joining date.";
  if (!Number.isInteger(s.paidLeaveDays) || s.paidLeaveDays < 0 || s.paidLeaveDays > 365) return "Paid leave is a whole number of days from 0 to 365.";
  return undefined;
}

/** Whether this user works with this person: whoever sees Staff, and a store manager only with their own store. */
export function inMyTeam(user: Parameters<typeof canSee>[0] & { locationId?: string }, s: Pick<Staff, "locationId">): boolean {
  return canSee(user, "staff") && (user?.role !== "store" || user.locationId === s.locationId);
}

/** Employed on that day (both ends included). */
export function employedOn(s: Pick<Staff, "joinedOn" | "leftOn">, date: string): boolean {
  return s.joinedOn <= date && (!s.leftOn || date <= s.leftOn);
}

/** The next staff number: EMP-0001, EMP-0002, and so on. */
export function nextStaffNumber(existing: readonly string[]): string {
  const last = Math.max(0, ...existing.map((n) => Number(n.slice("EMP-".length)) || 0));
  return `EMP-${String(last + 1).padStart(4, "0")}`;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const DETAILS = ["name", "companyId", "locationId", "job", "type", "joinedOn", "weeklyOff", "paidLeaveDays"] as const;

/** The history after this save: who added or changed the person, and when they left. */
export function staffHistory(next: StaffInput, before: Staff | undefined, ctx: Ctx): HistoryEntry[] {
  const lines: string[] = [];
  if (!before) lines.push("Added to the staff list.");
  else {
    if (DETAILS.some((k) => !same(next[k], before[k]))) lines.push("Changed the details.");
    if (next.leftOn !== before.leftOn) lines.push(next.leftOn ? `Leaving date set to ${writtenDay(next.leftOn)}.` : "Leaving date removed.");
  }
  return [...(before?.history ?? []), ...lines.map((text) => historyEntry(ctx, text))];
}
