/** Claims against a carrier, insurer or courier (E33, R12 to R18). A claim never changes stock; only money received posts, in the runner. */
import { z } from "zod";

import { can } from "../access";
import { isRealDate, localToday } from "../dates";
import { nextNumber } from "../masters";
import { lineSubtotal, type PurchaseOrder } from "../procurement/purchase-order";
import { HistoryEntrySchema, historyEntry, isoDate, recordFields, type Ctx, type Result } from "../procurement/requisition";
import type { Book } from "./books";
import { sourceKey } from "./journal";
import { convertUnits, isMoney, rateOn, toMinor, type RateRow } from "./money";
import type { JournalDraft, PostResult } from "./post-buying";
import { advanceMoney } from "./supplier-advance";

export const ClaimSchema = z.object({
  ...recordFields,
  number: z.string().regex(/^CLM-\d{6}$/, "Claim numbers look like CLM-000001"),
  source: z.object({ type: z.enum(["receipt", "incoming-shipment", "parcel"]), id: z.string().min(1) }),
  companyId: z.string().min(1),
  /** The carrier, insurer or courier (R12). */
  against: z.string().trim().min(1, "Say who the claim is against"),
  about: z.string().trim().min(1, "Say what happened"),
  currency: z.string().min(1),
  /** Major units. */
  value: z.number().refine(isMoney, "Enter an amount above zero, with at most 2 decimals."),
  status: z.enum(["open", "recovered", "closed"]),
  recovered: z.object({ amount: z.number().refine(isMoney, "Enter an amount above zero, with at most 2 decimals."), on: isoDate, ref: z.string().optional() }).optional(),
  closeReason: z.string().optional(),
  history: z.array(HistoryEntrySchema),
});
export type Claim = z.infer<typeof ClaimSchema>;
export type NewClaim = Omit<Claim, "id" | "createdAt" | "updatedAt">;
export type ClaimInput = Pick<Claim, "source" | "companyId" | "against" | "about" | "currency" | "value">;
type Patch = Partial<Pick<Claim, "status" | "recovered" | "closeReason" | "history">>;

const fail = (error: string) => ({ ok: false as const, error });
const amountProblem = (n: number) =>
  !(n > 0) || !Number.isFinite(n) ? "Enter an amount above zero." : !isMoney(n) ? "Use at most 2 decimals." : undefined;

/** Quantity × order rate after discount, rounded to 2 decimals per line. Short and damaged for a receipt, everything for a lost shipment (R13). */
export function goodsClaimValue(lines: readonly { poLineId: string; qty: number }[], pos: readonly Pick<PurchaseOrder, "lines">[]): number {
  const byId = new Map(pos.flatMap((po) => po.lines).map((l) => [l.id, l]));
  const total = lines.reduce((sum, { poLineId, qty }) => {
    const line = byId.get(poLineId);
    return line ? sum + lineSubtotal({ ...line, qty }) : sum;
  }, 0);
  return Math.round(total * 100) / 100;
}

/** A new open claim: one per source unless the earlier one was closed without money (R14). `all` is every claim on file. */
export function raiseClaim(input: ClaimInput, ctx: Ctx, all: readonly Pick<Claim, "number" | "source" | "status">[]): Result<NewClaim> {
  const parcel = input.source.type === "parcel";
  if (!can(ctx.user, parcel ? "shipment.update" : "invoice.match")) {
    return fail(parcel ? "Only the founder, warehouse or customer service can claim for a parcel." : "Only finance, sourcing or the founder can raise a claim.");
  }
  const earlier = all.find((c) => c.source.type === input.source.type && c.source.id === input.source.id && c.status !== "closed");
  if (earlier) return fail(`${earlier.number} already claims for this.`);
  const against = input.against.trim();
  const about = input.about.trim();
  if (!against) return fail("Say who the claim is against.");
  if (!about) return fail("Say what happened.");
  const problem = amountProblem(input.value);
  if (problem) return fail(problem);
  return {
    ok: true,
    patch: {
      ...input,
      against,
      about,
      number: nextNumber("CLM", all.map((c) => c.number)),
      status: "open",
      history: [historyEntry(ctx, `Claim raised on ${against} for ${advanceMoney(input.value, input.currency)}`)],
    },
  };
}

/** Why this claim cannot take money or be closed now; undefined when it can. */
function actionProblem(c: Claim, ctx: Ctx): string | undefined {
  if (!can(ctx.user, "money.post")) return "Only finance or the founder can record money or close a claim.";
  return c.status === "open" ? undefined : `${c.number} is already ${c.status}.`;
}

/** The money that came; it ends the claim (R15). */
export function recoverClaim(c: Claim, i: { amount: number; on: string; ref?: string }, ctx: Ctx, today: string): Result<Patch> {
  const problem = actionProblem(c, ctx) ?? amountProblem(i.amount);
  if (problem) return fail(problem);
  if (i.amount > c.value) return fail(`At most ${advanceMoney(c.value, c.currency)} was claimed.`);
  if (!isRealDate(i.on)) return fail("Choose the date the money came.");
  if (i.on > today) return fail("The money cannot be dated after today.");
  if (i.on < localToday(new Date(c.createdAt))) return fail("The money cannot be dated before the claim was raised.");
  const ref = i.ref?.trim();
  return {
    ok: true,
    patch: {
      status: "recovered",
      recovered: { amount: i.amount, on: i.on, ...(ref ? { ref } : {}) },
      history: [historyEntry(ctx, `Recovered ${advanceMoney(i.amount, c.currency)} on ${i.on}`), ...c.history],
    },
  };
}

/** Ends a claim without money; it needs a reason and posts nothing (R15). */
export function closeClaim(c: Claim, reason: string, ctx: Ctx): Result<Patch> {
  const problem = actionProblem(c, ctx);
  if (problem) return fail(problem);
  const why = reason.trim();
  if (!why) return fail("Say why the claim is closed without money.");
  return { ok: true, patch: { status: "closed", closeReason: why, history: [historyEntry(ctx, `Closed without money: ${why}`), ...c.history] } };
}

/** Dr 1100 / Cr 4200 in the claimant's book at the rate of the day the money came; the bank line keeps the foreign amount. Key claim-recovery:<id>. Refuses without a rate. */
export function postClaimRecovery(a: { claim: Claim; rates: readonly RateRow[]; books: readonly Book[] }): PostResult {
  const { claim } = a;
  if (claim.status !== "recovered" || !claim.recovered) return { drafts: [] };
  const book = a.books.find((b) => b.companyId === claim.companyId);
  if (!book) return { refusal: `There is no book for ${claim.companyId}.` };
  const { amount, on } = claim.recovered;
  const units = toMinor(amount, claim.currency);
  let bank = units;
  let fx = {};
  if (claim.currency !== book.currency) {
    const r = rateOn(a.rates, claim.currency, book.currency, on);
    if (r === undefined) return { refusal: `Add the ${claim.currency}→${book.currency} rate for ${on}` };
    bank = convertUnits(units, r);
    if (bank === 0) return { refusal: `${claim.number}: the money received comes to 0.00 ${book.currency} at the rate for ${on}, so there is nothing to post.` };
    fx = { fx: { currency: claim.currency, amount: units } };
  }
  const draft: JournalDraft = {
    companyId: claim.companyId,
    date: on,
    source: { type: "claim-recovery", id: claim.id, key: sourceKey("claim-recovery", claim.id) },
    memo: `Recovery on ${claim.number} from ${claim.against}`,
    lines: [
      { account: "1100", debit: bank, credit: 0, ...fx },
      { account: "4200", debit: 0, credit: bank },
    ],
  };
  return { drafts: [draft] };
}
