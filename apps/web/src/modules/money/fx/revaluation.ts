/** Month-end revaluation of open foreign payables: load, check, post, reverse the next day, repair a missing reversal (E24 R7). */
import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import type { Period } from "@enzi/domain/finance/calendar";
import { openForeignPayables, REVALUATION_SOURCE, revaluationDraft, revaluationJournals, revalue, type CurrencyRevaluation, type RevaluedPayable } from "@enzi/domain/finance/fx-revaluation";
import { isReversed, reverseJournal, type Journal } from "@enzi/domain/finance/journal";
import { lockRefusal } from "@enzi/domain/finance/locks";
import { PAYING_COMPANY } from "@enzi/domain/finance/payment-run";
import { postingRefusal } from "@enzi/domain/finance/periods";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { addDays } from "@enzi/domain/sales/case";

import { supplierRepo } from "../../buying/suppliers/data";
import { journalRepo, postJournals } from "../data";
import { apBooked, runRepo, toPayableInvoice, toPayableJobberBill, toPayableNote } from "../payment-runs/data";
import { loadPostingData, pendingPostings, type PostingData } from "../posting";

const ALL = { pageSize: 10_000 } as const;
/** Documents that can put a Singapore payable in the books from either company; advances, settlements and refunds are always `co-sg`. */
const PAYABLE_SOURCES: readonly string[] = ["supplier-invoice", "jobber-bill", "debit-note"];

export type RevaluationView = {
  period: Period;
  /** The revaluation is dated the period end, its reversal the day after. */
  date: string;
  reversalDate: string;
  currencies: CurrencyRevaluation[];
  items: RevaluedPayable[];
  /** This period's revaluation journals, oldest first. */
  journals: Journal[];
  /** Those still without their reversal. */
  unreversed: Journal[];
  /** Nothing is left to post and every revaluation has its reversal (R8). */
  done: boolean;
};
type Loaded = { ok: true; view: RevaluationView } | { ok: false; error: string };

async function build(data: PostingData, periodId: string): Promise<Loaded> {
  const period = data.periods.find((p) => p.id === periodId);
  if (!period) return { ok: false, error: `${periodId} does not exist.` };
  if (period.companyId !== PAYING_COMPANY) return { ok: false, error: "Only the Singapore book is revalued." };
  const [runs, suppliers, all] = await Promise.all([runRepo.list(ALL), supplierRepo.list(ALL), journalRepo.list(ALL)]);
  const date = period.end;
  const upTo = all.items.filter((j) => j.date <= date);
  const items = openForeignPayables({
    invoices: data.invoices.flatMap((i) => {
      const po = data.pos.find((p) => p.id === i.poId);
      return po ? [toPayableInvoice(i, po)] : [];
    }),
    jobberBills: (data.jobberBills ?? []).flatMap((b) => {
      const supplier = suppliers.items.find((s) => s.id === b.supplierId);
      return supplier ? [toPayableJobberBill(b, supplier)] : [];
    }),
    notes: data.notes.map(toPayableNote),
    runs: runs.items,
    creditEvents: data.creditEvents ?? [],
    booked: (type, id) => apBooked(upTo, type, id),
    asOf: date,
  });
  const journals = revaluationJournals(all.items, periodId).sort((a, b) => a.number.localeCompare(b.number));
  // A revaluation reversed on or before the period end holds nothing on that day, so it is posted again.
  const standing = journals.filter((j) => !all.items.some((r) => r.companyId === j.companyId && r.reversalOf === j.number && r.date <= date));
  const result = revalue({ items, posted: standing, rates: data.rates, asOf: date });
  if (!result.ok) return result;
  const unreversed = journals.filter((j) => !isReversed(j, all.items));
  const done = unreversed.length === 0 && result.currencies.every((c) => c.toPostMinor === 0);
  return { ok: true, view: { period, date, reversalDate: addDays(date, 1), currencies: result.currencies, items: result.items, journals, unreversed, done } };
}

/** The figures of one Singapore month, read fresh. Writes nothing and needs no right. */
export const loadRevaluation = async (periodId: string): Promise<Loaded> => build(await loadPostingData(), periodId);

/** `posted` and `reversed` are journal numbers written by this run; both empty means there was nothing to post. */
export type PostRevaluationResult = { ok: true; posted: string[]; reversed: string[] } | { ok: false; error: string };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The first sentence that stops posting this month; undefined when nothing does. */
function problemOf(data: PostingData, view: RevaluationView): string | undefined {
  const { period, date, reversalDate } = view;
  if (localToday() <= date) return `${period.id} has not ended; it ends on ${date}.`;
  // Only what can change a Singapore payable blocks: an India till or stock problem does not.
  const blocks = (companyId: string | undefined, type: string, d: string | undefined) =>
    d !== undefined && period.start <= d && d <= date && (companyId === PAYING_COMPANY || PAYABLE_SOURCES.includes(type));
  const pending = pendingPostings(data);
  // An India bill drafts a journal in each book but is one event.
  const unposted = new Set(pending.drafts.filter((d) => blocks(d.companyId, d.source.type, d.date)).map((d) => `${d.source.type}:${d.source.id}`)).size;
  if (unposted > 0) return `${count(unposted, "source event is", "source events are")} not posted yet; post new events first.`;
  const open = pending.exceptions.filter((e) => blocks(e.companyId, e.sourceType, e.date)).length;
  if (open > 0) return `${count(open, "posting exception is", "posting exceptions are")} still open in this month.`;
  const dates = [date, reversalDate];
  const closed = dates.map((d) => postingRefusal([...data.periods], PAYING_COMPANY, d)).find((p) => p !== undefined);
  if (closed) return closed;
  const name = data.books.find((b) => b.companyId === PAYING_COMPANY)?.name ?? PAYING_COMPANY;
  const source = { type: REVALUATION_SOURCE, id: period.id, key: period.id };
  return dates.map((d) => lockRefusal(data.locks ?? [], { companyId: PAYING_COMPANY, date: d, source }, name)).find((p) => p !== undefined);
}

// One revaluation at a time, so a double click posts once. Separate from the journal queue, which `postJournals` uses inside.
let tail: Promise<unknown> = Promise.resolve();

/**
 * Posts what is left to revalue for the month and its reversal. A reversal that an earlier run failed to write is posted first.
 * Everything is checked before anything is written.
 */
export function postRevaluation(periodId: string, ctx: Ctx): Promise<PostRevaluationResult> {
  const work = async (): Promise<PostRevaluationResult> => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can post a revaluation." };
    const data = await loadPostingData();
    const loaded = await build(data, periodId);
    if (!loaded.ok) return loaded;
    const { view } = loaded;
    const problem = problemOf(data, view);
    if (problem) return { ok: false, error: problem };

    const posted: string[] = [];
    const reversed: string[] = [];
    const reverse = async (j: Journal): Promise<string | undefined> => {
      const all = (await journalRepo.list(ALL)).items;
      const made = reverseJournal(j, view.reversalDate, ctx.user.id, "unrealised FX is reversed the next day", all, ctx.at);
      if (!made.ok) return made.error;
      const r = await postJournals([made.patch.journal], ctx);
      if (!r.ok) return r.refusals.map((x) => x.error).join(" ");
      reversed.push(...r.posted.map((x) => x.number));
      return undefined;
    };

    for (const j of view.unreversed) {
      const error = await reverse(j);
      if (error) return { ok: false, error };
    }
    const draft = revaluationDraft({ periodId, date: view.date, n: view.journals.length + 1, currencies: view.currencies });
    if (draft) {
      const r = await postJournals([{ ...draft, by: ctx.user.id, at: ctx.at }], ctx);
      if (!r.ok) return { ok: false, error: r.refusals.map((x) => x.error).join(" ") };
      for (const j of r.posted) {
        posted.push(j.number);
        const error = await reverse(j);
        if (error) return { ok: false, error: `${j.number} is posted but not reversed: ${error} Run the revaluation again.` };
      }
    }
    return { ok: true, posted, reversed };
  };
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}
