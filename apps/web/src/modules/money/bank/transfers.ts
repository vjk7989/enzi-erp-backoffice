import { useMemo } from "react";

import { can } from "@enzi/domain/access";
import { localToday } from "@enzi/domain/dates";
import { nextNumber } from "@enzi/domain";
import { transferDrafts, type TransferInput } from "@enzi/domain/finance/bank-transfer";
import { isReversed, reverseJournal, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { bookRepo, journalHooks, journalRepo, postJournals } from "../data";
import { bankRepo } from "./data";

const ALL = { pageSize: 10_000 } as const;
const TYPE = "bank-transfer";

export type Transfer = {
  /** `TRF-000001`. */
  id: string;
  date: string;
  from: { companyId: string; account: string; minor: number };
  to: { companyId: string; account: string; minor: number };
  journals: Journal[];
  status: "Posted" | "Partly reversed" | "Reversed";
};

const sourceOf = (j: Journal) => (j.source !== "manual" && j.source.type === TYPE ? j.source.id : undefined);
/** The intercompany leg of the sending company: its debit is 1250 or 2500, its credit the bank account. */
const sends = (j: Journal) => ["1250", "2500"].includes(j.lines[0]!.account);

/** Transfers have no store of their own: they are the bank-transfer journals, grouped by number. Newest first. */
export function transfersFrom(all: readonly Journal[]): Transfer[] {
  const groups = new Map<string, Journal[]>();
  for (const j of all) {
    const id = sourceOf(j);
    if (id) groups.set(id, [...(groups.get(id) ?? []), j]);
  }
  return [...groups]
    .map(([id, journals]): Transfer => {
      const out = journals.find(sends) ?? journals[0]!;
      const into = journals.find((j) => j !== out) ?? out;
      const reversed = journals.filter((j) => isReversed(j, all)).length;
      return {
        id,
        date: out.date,
        from: { companyId: out.companyId, account: out.lines[1]!.account, minor: out.lines[1]!.credit },
        to: { companyId: into.companyId, account: into.lines[0]!.account, minor: into.lines[0]!.debit },
        journals,
        status: reversed === 0 ? "Posted" : reversed === journals.length ? "Reversed" : "Partly reversed",
      };
    })
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

export function useTransfers() {
  const q = journalHooks.useList(ALL);
  const transfers = useMemo(() => transfersFrom(q.data?.items ?? []), [q.data]);
  return { transfers, isPending: q.isPending, isError: q.isError, refetch: q.refetch };
}

export type TransferResult = { ok: true; id: string } | { ok: false; error: string };

// postJournals runs in the shared serial queue, so waiting on it from inside that queue would never finish; this one is its own.
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}

/** Posts every leg or none. */
async function post(drafts: readonly NewJournal[], id: string, ctx: Ctx): Promise<TransferResult> {
  const res = await postJournals(drafts, ctx);
  if (!res.ok) return { ok: false, error: [...new Set(res.refusals.map((r) => r.error))].join(" ") };
  return res.posted.length > 0 ? { ok: true, id } : { ok: false, error: `${id} is already posted.` };
}

/** Numbers the transfer and posts its journals, on fresh reads. A refusal saves nothing. */
export function recordTransfer(input: TransferInput, ctx: Ctx): Promise<TransferResult> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can record a transfer." };
    const [accounts, books, journals] = await Promise.all([bankRepo.list(ALL), bookRepo.list(ALL), journalRepo.list(ALL)]);
    const number = nextNumber("TRF", journals.items.flatMap((j) => sourceOf(j) ?? []));
    const made = transferDrafts(input, { today: localToday(), number, accounts: accounts.items, books: books.items, by: ctx.user.id, at: ctx.at });
    return made.ok ? post(made.drafts, number, ctx) : made;
  });
}

/** Posts the mirror of every leg still standing, together, each on its own date. */
export function reverseTransfer(id: string, ctx: Ctx): Promise<TransferResult> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can reverse a transfer." };
    const all = (await journalRepo.list(ALL)).items;
    const legs = all.filter((j) => sourceOf(j) === id && !isReversed(j, all));
    if (legs.length === 0) return { ok: false, error: `${id} is already reversed.` };
    const drafts: NewJournal[] = [];
    for (const j of legs) {
      const made = reverseJournal(j, j.date, ctx.user.id, `Transfer ${id} reversed`, all, ctx.at);
      if (!made.ok) return made;
      drafts.push(made.patch.journal);
    }
    return post(drafts, id, ctx);
  });
}
