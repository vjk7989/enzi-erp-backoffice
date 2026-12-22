import { can } from "@enzi/domain/access";
import { openingAccounts, openingCount, openingDraft, openingJournal, type OpeningRow } from "@enzi/domain/finance/opening";
import { chartFrom } from "@enzi/domain/finance/chart";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { useMemo } from "react";

import { accountRepo, useChart } from "../chart/data";
import { bookHooks, bookRepo, journalHooks, journalRepo, periodHooks, periodRepo, postJournals } from "../data";
import { goLiveOf } from "../posting";

const ALL = { pageSize: 10_000 } as const;

/** The book, its go-live date, the accounts the form lists and the posted opening journal, if any. */
export function useOpening(companyId: string) {
  const books = bookHooks.useList(ALL);
  const periods = periodHooks.useList(ALL);
  const journals = journalHooks.useList(ALL);
  const chart = useChart();
  const accounts = useMemo(() => openingAccounts(chart.chart), [chart.chart]);
  const all = journals.data?.items ?? [];
  return {
    book: books.data?.items.find((b) => b.companyId === companyId),
    date: goLiveOf(periods.data?.items ?? [], companyId, all),
    accounts,
    posted: openingJournal(all, companyId),
    isPending: books.isPending || periods.isPending || journals.isPending || chart.isPending,
    isError: books.isError || periods.isError || journals.isError || chart.isError,
  };
}

export type OpeningResult = { ok: true; number: string } | { ok: false; error: string };

// postJournals runs in the shared serial queue, so waiting on it from inside that queue would never finish; this one is its own.
let queue: Promise<unknown> = Promise.resolve();

/** Posts the book's opening journal from the form rows. Checks run on fresh reads, one post at a time. */
export function postOpening(companyId: string, rows: readonly OpeningRow[], ctx: Ctx): Promise<OpeningResult> {
  const run = async (): Promise<OpeningResult> => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can post journals." };
    const [books, periods, journals, accounts] = await Promise.all([bookRepo.list(ALL), periodRepo.list(ALL), journalRepo.list(ALL), accountRepo.list(ALL)]);
    const done = openingJournal(journals.items, companyId);
    if (done) return { ok: false, error: `Opening balances are already posted as ${done.number}. Reverse that journal to enter them again.` };
    const date = goLiveOf(periods.items, companyId, journals.items);
    if (date === undefined) return { ok: false, error: "This book has no open period, so opening balances have no date." };
    const book = books.items.find((b) => b.companyId === companyId);
    if (!book) return { ok: false, error: `No book exists for ${companyId}.` };
    const out = openingDraft({ companyId, currency: book.currency, date, n: openingCount(journals.items, companyId) + 1, rows }, chartFrom(accounts.items));
    if ("problems" in out) return { ok: false, error: out.problems.join(" ") };
    const res = await postJournals([{ ...out.draft, by: ctx.user.id, at: ctx.at }], ctx);
    if (!res.ok) return { ok: false, error: res.refusals.map((r) => r.error).join(" ") };
    const posted = res.posted[0];
    return posted ? { ok: true, number: posted.number } : { ok: false, error: "Opening balances are already posted." };
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
