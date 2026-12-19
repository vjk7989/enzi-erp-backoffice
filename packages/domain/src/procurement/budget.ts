import { z } from "zod";
import { netRate, round2, type PurchaseOrder } from "./purchase-order";

/** Open-to-buy: the most ENZI plans to spend on one department in one season, in rupees. */
export const BudgetSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  season: z.string().trim().min(1, "Enter a season, such as SS27.").max(12, "Use at most 12 characters for the season."),
  departmentId: z.string().min(1, "Choose a department."),
  amountInr: z.number().int("Enter whole rupees.").positive("Enter a budget above zero."),
});
export type Budget = z.infer<typeof BudgetSchema>;

type BudgetPo = Pick<PurchaseOrder, "status" | "budgetId" | "lines" | "charges" | "fxRate">;

/** An order with a budget that is not a draft or cancelled; pending approval counts. */
export const countsAgainstBudget = (po: Pick<PurchaseOrder, "status" | "budgetId">): boolean =>
  !!po.budgetId && po.status !== "draft" && po.status !== "cancelled";

/** Before GST, with charges, net of cancelled quantity, in rupees at the order's rate. */
export function budgetValueInr(po: Pick<PurchaseOrder, "lines" | "charges" | "fxRate">): number {
  const lines = po.lines.reduce((s, l) => s + round2((l.qty - (l.cancelledQty ?? 0)) * netRate(l)), 0);
  const { freight, insurance, duty, other } = po.charges;
  return Math.round((lines + freight + insurance + duty + other) * po.fxRate);
}

export type BudgetUse = {
  budgetInr: number;
  committedInr: number;
  thisInr: number;
  leftInr: number;
  over: boolean;
  committedPct: number;
  thisPct: number;
  leftPct: number;
};

export function budgetUse(budget: Pick<Budget, "id" | "amountInr">, pos: readonly (BudgetPo & { id: string })[], current?: Pick<PurchaseOrder, "lines" | "charges" | "fxRate"> & { id?: string }): BudgetUse {
  const committedInr = pos
    .filter((p) => p.budgetId === budget.id && countsAgainstBudget(p) && p.id !== current?.id)
    .reduce((s, p) => s + budgetValueInr(p), 0);
  const thisInr = current ? budgetValueInr(current) : 0;
  const leftInr = budget.amountInr - committedInr - thisInr;
  const pct = (x: number) => Math.round((x * 100) / budget.amountInr);
  return { budgetInr: budget.amountInr, committedInr, thisInr, leftInr, over: leftInr < 0, committedPct: pct(committedInr), thisPct: pct(thisInr), leftPct: pct(leftInr) };
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** `label` is "SS27 · Unisex tops". With no current order (thisInr 0) the "this order" part is left out. */
export function budgetMeterText(label: string, use: BudgetUse): string {
  const tail = use.over ? `over by ${inr(-use.leftInr)}` : `${use.leftPct} % left`;
  return `${label}: ${use.committedPct} % committed, ${use.thisInr > 0 ? `this order +${use.thisPct} %, ` : ""}${tail}`;
}

export const overBudgetReason = (label: string, use: BudgetUse): string | undefined =>
  use.over ? `Over budget: ${label} is over by ${inr(-use.leftInr)} with this order, so the founder decides.` : undefined;

/** The duplicate sentence when another budget has the same season and department; otherwise null. */
export function budgetProblem(input: { id?: string; season: string; departmentId: string }, all: readonly Pick<Budget, "id" | "season" | "departmentId">[], departmentName: string): string | null {
  const season = input.season.trim().toUpperCase();
  const dup = all.some((b) => b.id !== input.id && b.departmentId === input.departmentId && b.season.trim().toUpperCase() === season);
  return dup ? `${season} · ${departmentName} already has a budget. Change that one instead.` : null;
}
