import { can } from "../access";
import { isoDayMs } from "../dates";
import { nextNumber } from "../masters";
import { policy } from "../policy";

/**
 * Append-only; `amount` is a positive rupee amount. issue ref = the refund (credit note), spend ref = the order, reverse ref = the issue it undoes.
 * A goodwill credit is an issue with `goodwill` set; its ref is its own GW- number.
 */
export type CreditEntry = { at: string; customerId: string; kind: "issue" | "spend" | "reverse"; amount: number; ref: string; goodwill?: { reason: string; by: string } };

export type CreditResult = { ok: true; entry: CreditEntry } | { ok: false; error: string };

const r2 = (n: number) => Math.round(n * 100) / 100;

export const creditBalance = (entries: readonly CreditEntry[], customerId: string): number =>
  r2(entries.filter((e) => e.customerId === customerId).reduce((s, e) => s + (e.kind === "issue" ? e.amount : -e.amount), 0));

const bad = (amount: number) => !Number.isFinite(amount) || !(amount > 0) || r2(amount) !== amount;

export function issue(customerId: string, amount: number, refundRef: string, at: string): CreditResult {
  if (bad(amount)) return { ok: false, error: "Enter an amount above zero, in rupees and paise" };
  return { ok: true, entry: { at, customerId, kind: "issue", amount, ref: refundRef } };
}

export function spend(entries: readonly CreditEntry[], customerId: string, amount: number, ref: string, at: string): CreditResult {
  if (bad(amount)) return { ok: false, error: "Enter an amount above zero, in rupees and paise" };
  const have = creditBalance(entries, customerId);
  if (amount > have) return { ok: false, error: `Only ₹${have.toFixed(2)} store credit available` };
  return { ok: true, entry: { at, customerId, kind: "spend", amount, ref } };
}

/** Undoes (part of) an issue, for instance a refund recorded by mistake. */
export function reverse(entries: readonly CreditEntry[], customerId: string, amount: number, issueRef: string, at: string): CreditResult {
  if (bad(amount)) return { ok: false, error: "Enter an amount above zero, in rupees and paise" };
  const of = (k: CreditEntry["kind"]) =>
    entries.filter((e) => e.kind === k && e.ref === issueRef && e.customerId === customerId).reduce((s, e) => s + e.amount, 0);
  const open = r2(of("issue") - of("reverse"));
  if (amount > open) return { ok: false, error: `Only ₹${open.toFixed(2)} of this refund is still open` };
  if (amount > creditBalance(entries, customerId)) return { ok: false, error: "Part of this credit is already spent" };
  return { ok: true, entry: { at, customerId, kind: "reverse", amount, ref: issueRef } };
}

/** What may still be given today: the cap less goodwill issued from today-29 to today. Never below zero. */
export function goodwillLeft(entries: readonly CreditEntry[], customerId: string, today: string): number {
  const given = entries
    .filter((e) => e.customerId === customerId && e.kind === "issue" && e.goodwill)
    .filter((e) => {
      const age = (isoDayMs(today) - isoDayMs(e.at)) / 86_400_000;
      return age >= 0 && age < 30;
    })
    .reduce((s, e) => s + e.amount, 0);
  return Math.max(0, r2(policy("selling.goodwillCap") - given));
}

/** The number of the next goodwill credit, GW-000001 onwards. It is the posting key, so it is never reused. */
export const nextGoodwillNumber = (entries: readonly CreditEntry[]): string => nextNumber("GW", entries.map((e) => e.ref));

/** A goodwill issue with its own number as reference, or a sentence: no right, no reason, bad amount, above what is left. */
export function issueGoodwill(
  entries: readonly CreditEntry[],
  i: { customerId: string; amount: number; reason: string; number: string; today: string },
  user: Parameters<typeof can>[0] & { name: string },
): CreditResult {
  if (!can(user, "salesReturn.manage")) return { ok: false, error: "Only the founder or customer service can give goodwill credit." };
  const reason = i.reason.trim();
  if (!reason) return { ok: false, error: "Write a reason" };
  if (bad(i.amount)) return { ok: false, error: "Enter an amount above zero, in rupees and paise" };
  const left = goodwillLeft(entries, i.customerId, i.today);
  if (i.amount > left) return { ok: false, error: `Only ₹${left.toFixed(2)} goodwill can still be given to this customer in 30 days.` };
  return { ok: true, entry: { at: i.today, customerId: i.customerId, kind: "issue", amount: i.amount, ref: i.number, goodwill: { reason, by: user.name } } };
}
