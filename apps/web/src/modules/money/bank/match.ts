import { can } from "@enzi/domain/access";
import { autoMatch, bankEntries, lineMatch, remainderDraft } from "@enzi/domain/finance/bank-match";
import { chartFrom } from "@enzi/domain/finance/chart";
import { isReversed, reverseJournal, type NewJournal } from "@enzi/domain/finance/journal";
import type { Ctx } from "@enzi/domain/procurement/requisition";

import { accountRepo } from "../chart/data";
import { journalRepo, postJournals } from "../data";
import { bankRepo } from "./data";
import { lineRepo, linesOf } from "./lines";
import { reconciledTo } from "./reconcile";

const ALL = { pageSize: 10_000 } as const;

type Done = { ok: true } | { ok: false; error: string };
const refuse = (error: string) => ({ ok: false as const, error });
const NOT_ALLOWED = "Only finance or the founder can match statement lines.";

// postJournals runs in the shared serial queue, so waiting on it from inside that queue would never finish; this one is its own.
let queue: Promise<unknown> = Promise.resolve();
function queued<T>(run: () => Promise<T>): Promise<T> {
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}

/** The account, its lines and its entries, read fresh. */
async function read(accountId: string) {
  const [account, lines, journals] = await Promise.all([bankRepo.get(accountId), linesOf(accountId), journalRepo.list(ALL)]);
  if (!account) return undefined;
  const used = new Set(lines.flatMap((l) => l.match?.journals ?? []));
  return { account, lines, used, journals: journals.items, entries: bankEntries(account, journals.items, used) };
}

const post = async (draft: NewJournal, ctx: Ctx) => {
  const res = await postJournals([draft], ctx);
  if (!res.ok) return refuse([...new Set(res.refusals.map((r) => r.error))].join(" "));
  const journal = res.posted[0];
  return journal ? { ok: true as const, journal } : refuse("This is already posted.");
};

/** Matches what the rules of R5 are sure of. Posts nothing. */
export function runAutoMatch(accountId: string, ctx: Ctx): Promise<{ ok: true; matched: number } | { ok: false; error: string }> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
    const found = await read(accountId);
    if (!found) return refuse("We could not find this bank account.");
    const { matches } = autoMatch(found.lines, found.entries);
    if (matches.length > 0) {
      await lineRepo.saveAll({
        create: [],
        update: matches.map((m) => ({ id: m.lineId, patch: { match: { journals: m.journals, by: "system", at: ctx.at } } })),
      });
    }
    return { ok: true, matched: matches.length };
  });
}

export type MatchInput = { journals: string[]; account?: string; storeId?: string };

/** Matches a line to the chosen entries. What they leave over is posted first; if that is refused, the line stays open. */
export function matchLine(accountId: string, lineId: string, input: MatchInput, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
    const found = await read(accountId);
    const line = found?.lines.find((l) => l.id === lineId);
    if (!found || !line) return refuse("We could not find this statement line.");
    if (line.match) return refuse("This line is already matched.");
    const chart = chartFrom((await accountRepo.list(ALL)).items);
    const checked = lineMatch(line, found.entries, input.journals, found.used, { account: input.account, chart });
    if (!checked.ok) return checked;

    let journals = input.journals;
    let posted: string | undefined;
    if (checked.gap !== 0) {
      const prefix = `bank-line:${line.id}:`;
      const n = found.journals.filter((j) => j.source !== "manual" && j.source.key.startsWith(prefix)).length;
      const chosen = chart.find((c) => c.code === input.account)!;
      const res = await post(remainderDraft(line, found.account, checked.gap, chosen, n, { by: ctx.user.id, at: ctx.at, storeId: input.storeId }), ctx);
      if (!res.ok) return res;
      posted = res.journal.number;
      journals = [...journals, posted];
    }
    await lineRepo.update(line.id, { match: { journals, by: ctx.user.id, at: ctx.at, ...(posted && { posted }) } });
    return { ok: true };
  });
}

/** Clears a match (R7). A journal the match posted is reversed on its own date first; if that is refused, nothing changes. */
export function undoMatch(accountId: string, lineId: string, ctx: Ctx): Promise<Done> {
  return queued(async () => {
    if (!can(ctx.user, "money.post")) return refuse(NOT_ALLOWED);
    const found = await read(accountId);
    const line = found?.lines.find((l) => l.id === lineId);
    if (!found || !line?.match) return refuse("This line is not matched.");
    const to = await reconciledTo(accountId);
    if (to && line.date <= to) return refuse(`This line is reconciled (to ${to}). Undo that reconciliation first.`);
    const { posted } = line.match;
    const original = found.journals.find((j) => j.companyId === found.account.companyId && j.number === posted);
    if (original && !isReversed(original, found.journals)) {
      const made = reverseJournal(original, original.date, ctx.user.id, "Bank line match undone", found.journals, ctx.at);
      if (!made.ok) return made;
      const res = await post(made.patch.journal, ctx);
      if (!res.ok) return res;
    }
    await lineRepo.update(line.id, { match: undefined });
    return { ok: true };
  });
}
