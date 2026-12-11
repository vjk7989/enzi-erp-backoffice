/** Append-only; `amount` is a positive rupee amount. issue ref = the refund (credit note), spend ref = the order, reverse ref = the issue it undoes. */
export type CreditEntry = { at: string; customerId: string; kind: "issue" | "spend" | "reverse"; amount: number; ref: string };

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
