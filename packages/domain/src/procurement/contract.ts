import { z } from "zod";
import type { AttentionItem } from "../activity";
import { isoDayMs } from "../dates";
import { daysPast, lineSubtotal, round2, type PurchaseOrder } from "./purchase-order";
import { policy } from "../policy";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const fields = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  title: z.string().min(1),
  supplierId: z.string().min(1),
  ownerId: z.string().min(1),
  startDate: date,
  endDate: date,
  /** Agreed value in INR, if the contract has one. */
  valueInr: z.number().nonnegative().optional(),
  terms: z.string().optional(),
  /** Penalty for each whole week a line arrives after its due date, as a percent of that line's value. */
  latePenaltyPctPerWeek: z.number().min(0).max(100).optional(),
  /** The most the penalty on one line can reach, as a percent of that line's value. */
  latePenaltyCapPct: z.number().min(0).max(100).optional(),
  /** Set when this contract was renewed; points at the next period. */
  renewedToId: z.string().optional(),
  /** Set on the next period; points at the contract it continues. */
  renewedFromId: z.string().optional(),
});
const endsAfterStart = (c: { startDate: string; endDate: string }) => c.endDate >= c.startDate;
const endMessage = { path: ["endDate"], message: "The end date cannot be before the start date" };

export const ContractSchema = fields.refine(endsAfterStart, endMessage);
/** What a form submits: everything but the repository-stamped fields. */
export const ContractInputSchema = fields.omit({ id: true, createdAt: true, updatedAt: true }).refine(endsAfterStart, endMessage);
export type Contract = z.infer<typeof ContractSchema>;

export type ContractStatus = "active" | "expiring" | "expired" | "renewed";

const DAY = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Whole days from `today` to the end date; negative once it has ended. */
export function daysLeft(c: Pick<Contract, "endDate">, today: string): number {
  return Math.round((utc(c.endDate) - utc(today)) / DAY);
}

/** renewed once a next period exists; otherwise expired after the end date, expiring within the policy's days. */
export function contractStatus(c: Pick<Contract, "endDate" | "renewedToId">, today: string): ContractStatus {
  if (c.renewedToId) return "renewed";
  const left = daysLeft(c, today);
  if (left < 0) return "expired";
  return left <= policy("buying.contractExpiringDays") ? "expiring" : "active";
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** `d` moved forward by whole months, the day clamped to the month's length. */
function addMonths(d: string, months: number): number {
  const [y, m, day] = d.split("-").map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  return Date.UTC(year, month, Math.min(day, daysInMonth(year, month)));
}

/**
 * The next period starts the day after this one ends. A period of whole months or years keeps its
 * calendar length (a leap year renews into the next calendar year); any other runs the same number of days.
 */
export function renewalDraft(c: Contract): Omit<Contract, "id" | "createdAt" | "updatedAt"> {
  const start = utc(c.endDate) + DAY;
  const nextStart = iso(start);
  const [sy, sm, sd] = c.startDate.split("-").map(Number);
  const [ny, nm, nd] = nextStart.split("-").map(Number);
  const months = (ny - sy) * 12 + (nm - sm);
  const wholeMonths = nd === sd && months > 0;
  const end = wholeMonths ? addMonths(nextStart, months) - DAY : start + (utc(c.endDate) - utc(c.startDate));
  return {
    title: c.title,
    supplierId: c.supplierId,
    ownerId: c.ownerId,
    startDate: nextStart,
    endDate: iso(end),
    valueInr: c.valueInr,
    terms: c.terms,
    renewedFromId: c.id,
  };
}

/** "1 day", "2 days". */
export const dayCount = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "ends today", "ends in 1 day", "ends in 21 days". */
export const endsIn = (left: number) => (left === 0 ? "ends today" : `ends in ${dayCount(left)}`);

/** An attention item for a contract that is expiring or has expired without being renewed. */
export function contractAttention(c: Contract, supplierName: string, today: string): AttentionItem | undefined {
  const status = contractStatus(c, today);
  if (status !== "expiring" && status !== "expired") return undefined;
  const left = daysLeft(c, today);
  return {
    id: `contract-${c.id}`,
    kind: "contract-expiring",
    title: status === "expired" ? `${supplierName} contract has ended` : `${supplierName} contract ${endsIn(left)}`,
    detail: c.title,
    // Same shape as recordHref in apps/web/src/shell/links.ts (ADR-029); the domain package cannot import the app.
    recordHref: `/buying/contracts/view?id=${encodeURIComponent(c.id)}`,
    ownerId: c.ownerId,
    dueAt: c.endDate,
    severity: status === "expired" || left <= 14 ? "critical" : "warning",
  };
}

/**
 * The penalty for goods received on `receivedOn`: for each line past its due date, value × pct × whole late weeks,
 * capped at the cap % of that line's value. `receivedOn` is a local date (YYYY-MM-DD), never a UTC timestamp. 0 without a contract or penalty terms, or when nothing is late.
 */
export function latePenalty(
  po: Pick<PurchaseOrder, "lines">,
  contract: Pick<Contract, "latePenaltyPctPerWeek" | "latePenaltyCapPct"> | undefined,
  receivedOn: string,
): number {
  isoDayMs(receivedOn);
  const pct = contract?.latePenaltyPctPerWeek ?? 0;
  if (pct <= 0) return 0;
  const total = po.lines.reduce((sum, l) => {
    const value = lineSubtotal(l);
    const weeks = Math.floor(daysPast(l.dueDate, receivedOn) / 7);
    const raw = (value * pct * weeks) / 100;
    const cap = contract?.latePenaltyCapPct === undefined ? raw : (value * contract.latePenaltyCapPct) / 100;
    return sum + Math.min(raw, cap);
  }, 0);
  return round2(total);
}
