import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import booksSeed from "@/src/data/seed/money/books.json";
import periodsSeed from "@/src/data/seed/money/periods.json";

import { can } from "@enzi/domain/access";
import { isControlAccount } from "@enzi/domain/finance/bank-account";
import { bookProblem, BookSchema } from "@enzi/domain/finance/books";
import { periodOf, PeriodSchema } from "@enzi/domain/finance/calendar";
import { findBySource, isReversed, JournalLineSchema, JournalSchema, nextJournalNumber, validateJournal, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import { chartFrom } from "@enzi/domain/finance/chart";
import { lockRefusal, ModuleLockSchema } from "@enzi/domain/finance/locks";
import { postingRefusal } from "@enzi/domain/finance/periods";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { z } from "zod";

import { locationRepo } from "../buying/masters";
import { serial } from "../making/tech-packs/data";
import { accountRepo, storeIdsOf } from "./chart/data";

const stamps = { id: z.string().min(1), createdAt: z.string(), updatedAt: z.string() };
const BookRecordSchema = BookSchema.extend({ ...stamps, name: z.string().min(1) });
type BookRecord = z.infer<typeof BookRecordSchema>;
const PeriodRecordSchema = PeriodSchema.extend({ createdAt: z.string(), updatedAt: z.string() });
type PeriodRecord = z.infer<typeof PeriodRecordSchema>;
const LockRecordSchema = ModuleLockSchema.extend(stamps);
type LockRecord = z.infer<typeof LockRecordSchema>;
const JournalRecordSchema = JournalSchema.extend(stamps);
type JournalRecord = z.infer<typeof JournalRecordSchema>;

/** A manual journal being written: editable until it is posted. */
export const JournalDraftSchema = z.object({
  ...stamps,
  companyId: z.string().min(1),
  date: z.string(),
  memo: z.string(),
  lines: z.array(JournalLineSchema),
  by: z.string().min(1),
});
export type JournalDraft = z.infer<typeof JournalDraftSchema>;

export const bookRepo = createLocalRepository<BookRecord>({
  name: "money-books",
  schema: BookRecordSchema,
  seed: booksSeed as unknown as Omit<BookRecord, "createdAt" | "updatedAt">[],
  version: 1,
});
export const bookHooks = createEntityHooks("money-books", bookRepo);

export const periodRepo = createLocalRepository<PeriodRecord>({
  name: "money-periods",
  schema: PeriodRecordSchema,
  seed: periodsSeed as unknown as Omit<PeriodRecord, "createdAt" | "updatedAt">[],
  version: 1,
});
export const periodHooks = createEntityHooks("money-periods", periodRepo);

/** One row per company and module, id `<companyId>:<module>`. */
export const lockRepo = createLocalRepository<LockRecord>({ name: "money-locks", schema: LockRecordSchema, seed: [], version: 1 });
export const lockHooks = createEntityHooks("money-locks", lockRepo);

const rawJournalRepo = createLocalRepository<JournalRecord>({ name: "money-journals", schema: JournalRecordSchema, seed: [], version: 1 });

/** Journals are append-only: a mistake is corrected by a reversal, never by an edit. */
export const journalRepo: typeof rawJournalRepo = {
  ...rawJournalRepo,
  async update() {
    throw new Error("A posted journal cannot be changed; reverse it instead.");
  },
  async remove() {
    throw new Error("A posted journal cannot be removed; reverse it instead.");
  },
};
export const journalHooks = createEntityHooks("money-journals", journalRepo);

export const draftRepo = createLocalRepository<JournalDraft>({ name: "money-journal-drafts", schema: JournalDraftSchema, seed: [], version: 1, idPrefix: "jd" });
export const draftHooks = createEntityHooks("money-journal-drafts", draftRepo);

const ALL = { pageSize: 10_000 } as const;
const pad = (n: number) => String(n).padStart(2, "0");

/** "co-sg" becomes "SG". */
export const companyCode = (companyId: string) => companyId.replace(/^co-/, "").toUpperCase();
/** Fiscal year 2026 becomes "2627". */
export const fiscalYearCode = (fy: number) => `${pad(fy % 100)}${pad((fy + 1) % 100)}`;

export type Refusal = { index: number; error: string };
export type PostResult =
  | { ok: true; posted: Journal[]; skipped: NewJournal[] }
  | { ok: false; refusals: Refusal[] };

/**
 * Posts journals all or nothing. A draft whose source key already has a journal is skipped (returned in `skipped`);
 * any other refusal stops the whole batch and nothing is written. Runs in the serial queue, with the
 * stores read fresh, so a double click posts once.
 */
export function postJournals(drafts: readonly NewJournal[], ctx: Ctx): Promise<PostResult> {
  return serial(async () => {
    if (!can(ctx.user, "money.post")) return { ok: false, refusals: [{ index: 0, error: "Only finance or the founder can post journals." }] };
    const [books, periods, journals, accounts, locations, locks] = await Promise.all([bookRepo.list(ALL), periodRepo.list(ALL), journalRepo.list(ALL), accountRepo.list(ALL), locationRepo.list(ALL), lockRepo.list(ALL)]);
    const chart = chartFrom(accounts.items);
    const storeIds = storeIdsOf(locations.items);
    const all: Journal[] = [...journals.items];
    const numbers = all.map((j) => j.number);
    const refusals: Refusal[] = [];
    const skipped: NewJournal[] = [];
    const ready: Journal[] = [];
    drafts.forEach((d, index) => {
      const refuse = (error: string) => void refusals.push({ index, error });
      const book = books.items.find((b) => b.companyId === d.companyId);
      if (!book) return refuse(`No book exists for ${d.companyId}.`);
      const problem = bookProblem(book) ?? validateJournal(d, book, chart, storeIds) ?? postingRefusal(periods.items, d.companyId, d.date) ?? lockRefusal(locks.items, d, book.name);
      if (problem) return refuse(problem);
      if (d.source === "manual" && !d.reversalOf) {
        const kept = d.lines.map((l) => chart.find((c) => c.code === l.account)!).find(isControlAccount);
        if (kept && !can(ctx.user, "journal.control")) return refuse(`Only the founder can post to ${kept.code} ${kept.name}.`);
        if (kept && !d.memo.trim()) return refuse(`Say why in the memo: ${kept.code} ${kept.name} is kept by the system.`);
      }
      if (d.reversalOf) {
        const original = all.find((j) => j.companyId === d.companyId && j.number === d.reversalOf);
        if (!original) return refuse(`${d.reversalOf} is not in this book, so it cannot be reversed.`);
        if (original.reversalOf) return refuse(`${original.number} is itself a reversal; it cannot be reversed.`);
        if (isReversed(original, all)) return refuse(`${original.number} is already reversed.`);
      }
      if (d.source !== "manual" && findBySource(all, d.source.key)) return void skipped.push(d);
      const period = periodOf(periods.items.filter((p) => p.companyId === d.companyId), d.date)!;
      const number = nextJournalNumber(companyCode(d.companyId), fiscalYearCode(period.fiscalYear), numbers);
      numbers.push(number);
      const journal = { ...d, number, periodId: period.id };
      all.push(journal);
      ready.push(journal);
    });
    if (refusals.length > 0) return { ok: false, refusals };
    const posted: Journal[] = [];
    for (const j of ready) {
      await rawJournalRepo.createWithId(j.number, j);
      posted.push(j);
    }
    return { ok: true, posted, skipped };
  });
}
