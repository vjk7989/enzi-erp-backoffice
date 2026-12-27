import { z } from "zod";

import { can } from "../access";
import type { Actor } from "../procurement/requisition";
import type { Period } from "./calendar";
import type { Journal } from "./journal";

export const LOCK_MODULES = ["buying", "selling", "stock", "money"] as const;
export type LockModule = (typeof LOCK_MODULES)[number];
export const MODULE_LABEL: Record<LockModule, string> = { buying: "Buying", selling: "Selling", stock: "Stock", money: "Money" };

/** Every journal source type and the module whose lock covers it. */
export const MODULE_BY_SOURCE: Readonly<Record<string, LockModule>> = {
  receipt: "buying",
  "supplier-invoice": "buying",
  "jobber-bill": "buying",
  "debit-note": "buying",
  "landed-cost": "buying",
  expense: "buying",
  "pos-invoice": "selling",
  "business-invoice": "selling",
  "web-payment": "selling",
  "web-invoice": "selling",
  "credit-note": "selling",
  "credit-issue": "selling",
  points: "selling",
  "till-close": "selling",
  "stock-adjustment": "stock",
  "stock-count": "stock",
  cogs: "stock",
  "cogs-return": "stock",
  capitalisation: "stock",
  "stock-conversion": "stock",
  "wip-clearance": "stock",
  "wip-write-off": "stock",
  "customs-transfer": "stock",
  "customs-transfer-in": "stock",
  payment: "money",
  "customer-receipt": "money",
  "customer-receipt-cancel": "money",
  "customer-write-off": "money",
  "supplier-advance": "money",
  "credit-settlement": "money",
  "vendor-refund": "money",
  deposit: "money",
  settlement: "money",
  "fx-revaluation": "money",
  "opening-balance": "money",
  "bank-transfer": "money",
  "bank-line": "money",
  "claim-recovery": "money",
};

/** Anything not in the table, manual journals and reversals included, is money. */
export const moduleOf = (sourceType: string): LockModule => MODULE_BY_SOURCE[sourceType] ?? "money";

export const ModuleLockSchema = z.object({
  companyId: z.string().min(1),
  module: z.enum(LOCK_MODULES),
  /** Nothing dated on or before this can be posted. Absent once the lock is removed. */
  through: z.string().optional(),
  history: z.array(z.object({ by: z.string().min(1), at: z.string().min(1), through: z.string().optional(), reason: z.string().optional() })),
});
export type ModuleLock = z.infer<typeof ModuleLockSchema>;

/** One sentence when a module lock refuses this journal, else undefined. */
export function lockRefusal(locks: readonly ModuleLock[], j: Pick<Journal, "companyId" | "date" | "source">, companyName: string): string | undefined {
  const module = moduleOf(j.source === "manual" ? j.source : j.source.type);
  const through = locks.find((l) => l.companyId === j.companyId && l.module === module)?.through;
  if (through === undefined || j.date > through) return undefined;
  return `${MODULE_LABEL[module]} is locked to ${through} for ${companyName}; nothing can be posted on ${j.date}.`;
}

export type LockChange = {
  /** The lock now; absent when open. */
  current?: string;
  /** The lock wanted; absent to remove it. */
  through?: string;
  reason: string;
  /** The company's periods. */
  periods: readonly Period[];
  /** Local date today, YYYY-MM-DD. */
  today: string;
};

/** Whether the change locks more than now, so nothing may be waiting on or before the new date. */
export const movesForward = ({ current, through }: Pick<LockChange, "current" | "through">): boolean => through !== undefined && (current === undefined || through > current);

/** One sentence when the lock cannot be changed like this, else undefined. What is still waiting is checked by the caller. */
export function lockProblem(c: LockChange, user: Actor): string | undefined {
  if (c.through === c.current) return c.current === undefined ? "There is no lock to remove." : `It is already locked to ${c.current}.`;
  const forward = movesForward(c);
  if (forward && !can(user, "period.close")) return "Only finance or the founder can lock a module.";
  if (!forward && !can(user, "period.reopen")) return "Only the founder can move a lock back or remove it.";
  if (c.through !== undefined && !c.periods.some((p) => p.end === c.through && p.end < c.today)) return "Lock to the last day of a month that has ended.";
  if (!forward && !c.reason.trim()) return "Say why the lock is being moved back.";
  return undefined;
}
