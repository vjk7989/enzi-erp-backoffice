import { z } from "zod";

import { bankPostAccounts, type BankAccount } from "./bank-account";
import type { ChartAccount } from "./books";
import { isReversed, sourceKey, type Journal, type JournalLine, type NewJournal } from "./journal";
import { formatMinor } from "./money";

/** One stored statement line. */
export const BankLineSchema = z.object({
  id: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  accountId: z.string().min(1),
  importId: z.string().min(1),
  line: z.number().int(),
  date: z.iso.date(),
  description: z.string(),
  reference: z.string().optional(),
  /** Signed whole minor units: + money in, - money out. */
  amountMinor: z.number().int(),
  match: z
    .object({
      /** The journal numbers whose entries add up to the line. */
      journals: z.array(z.string().min(1)).min(1),
      by: z.string().min(1),
      at: z.string().min(1),
      /** The journal the match itself posted, which an undo reverses. */
      posted: z.string().optional(),
    })
    .optional(),
});
export type BankLine = z.infer<typeof BankLineSchema>;

/** What one journal does to a bank account. */
export interface BankEntry {
  journal: string;
  date: string;
  /** Signed whole minor units: + in, - out. */
  amountMinor: number;
  /** Absent for a manual journal. */
  source?: { type: string; id: string };
  memo: string;
}

/**
 * The account's entries (E23 R2): one per journal that moves its ledger code. Left out are journals before `startOn`,
 * opening balances and their reversals, and a journal with its reversal when neither is in `matched`.
 */
export function bankEntries(account: Pick<BankAccount, "companyId" | "ledgerCode" | "startOn">, journals: readonly Journal[], matched: ReadonlySet<string>): BankEntry[] {
  const own = journals.filter((j) => j.companyId === account.companyId);
  const inRange = own.filter((j) => j.date >= account.startOn);
  const byNumber = new Map(own.map((j) => [j.number, j]));
  const isOpening = (j: Journal | undefined) => j !== undefined && j.source !== "manual" && j.source.type === "opening-balance";
  // The other half of a reversed pair, when it is in range too.
  const partner = (j: Journal) =>
    j.reversalOf ? inRange.find((x) => x.number === j.reversalOf) : isReversed(j, inRange) ? inRange.find((x) => x.reversalOf === j.number) : undefined;

  return inRange.flatMap((j) => {
    if (isOpening(j) || (j.reversalOf && isOpening(byNumber.get(j.reversalOf)))) return [];
    const other = partner(j);
    if (other && !matched.has(j.number) && !matched.has(other.number)) return [];
    const amountMinor = j.lines.reduce((s, l) => (l.account === account.ledgerCode ? s + l.debit - l.credit : s), 0);
    if (amountMinor === 0) return [];
    const source = j.source === "manual" ? undefined : { type: j.source.type, id: j.source.id };
    return [{ journal: j.number, date: j.date, amountMinor, ...(source && { source }), memo: j.memo }];
  });
}

const WINDOW_DAYS = 3;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const near = (l: BankLine, e: BankEntry) => daysApart(l.date, e.date) <= WINDOW_DAYS;

/** Whether the line's description or reference holds the entry's source id as a whole token. */
function names(line: BankLine, entry: BankEntry): boolean {
  if (!entry.source) return false;
  const id = entry.source.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // A hyphen ends a token, so that the bank reference PMT-SG-0001-1 names run PMT-SG-0001.
  return new RegExp(`(?<![a-z0-9_])${id}(?![a-z0-9_])`, "i").test(`${line.description}\n${line.reference ?? ""}`);
}

/** Settlements of one payout date, and the payments of one run: each can reach the bank as one line. */
function groups(entries: readonly BankEntry[]): BankEntry[][] {
  const found = new Map<string, BankEntry[]>();
  for (const e of entries) {
    const key = e.source?.type === "settlement" ? `settlement ${e.date}` : e.source?.type === "payment" ? `payment ${e.source.id}` : undefined;
    if (key) found.set(key, [...(found.get(key) ?? []), e]);
  }
  return [...found.values()].filter((g) => g.length > 1);
}

export interface AutoMatch {
  matches: { lineId: string; journals: string[] }[];
  /** The lines left for the user, each with every open entry, nearest first: smallest amount gap, then days. */
  open: { lineId: string; suggestions: BankEntry[] }[];
}

/**
 * Proposes matches (E23 R5) and posts nothing. Give every stored line of the account: matched ones say which journals
 * are taken. A proposal is made only when it is the one choice for both the line and the entries.
 */
export function autoMatch(lines: readonly BankLine[], entries: readonly BankEntry[]): AutoMatch {
  const used = new Set(lines.flatMap((l) => l.match?.journals ?? []));
  let waiting = lines.filter((l) => !l.match);
  let free = entries.filter((e) => !used.has(e.journal));
  const matches: AutoMatch["matches"] = [];

  /** One rule: `candidates` gives the sets of entries that could be this line. */
  const pass = (candidates: (line: BankLine) => BankEntry[][]) => {
    const options = waiting.map((line) => ({ line, sets: candidates(line) }));
    const claims = new Map<string, number>();
    for (const { sets } of options) for (const e of sets.flat()) claims.set(e.journal, (claims.get(e.journal) ?? 0) + 1);
    for (const { line, sets } of options) {
      if (sets.length !== 1 || sets[0].some((e) => claims.get(e.journal) !== 1)) continue;
      matches.push({ lineId: line.id, journals: sets[0].map((e) => e.journal) });
    }
    const matched = new Set(matches.map((m) => m.lineId));
    const taken = new Set(matches.flatMap((m) => m.journals));
    waiting = waiting.filter((l) => !matched.has(l.id));
    free = free.filter((e) => !taken.has(e.journal));
  };
  const same = (line: BankLine) => free.filter((e) => e.amountMinor === line.amountMinor && near(line, e));

  pass((line) => same(line).filter((e) => names(line, e)).map((e) => [e]));
  pass((line) => same(line).map((e) => [e]));
  pass((line) => groups(free).filter((g) => g.reduce((s, e) => s + e.amountMinor, 0) === line.amountMinor && g.every((e) => near(line, e))));

  return {
    matches,
    open: waiting.map((line) => {
      const gap = (e: BankEntry) => Math.abs(line.amountMinor - e.amountMinor);
      return { lineId: line.id, suggestions: [...free].sort((a, b) => gap(a) - gap(b) || daysApart(line.date, a.date) - daysApart(line.date, b.date)) };
    }),
  };
}

/**
 * Checks a match the user chose (E23 R4, R6). `gap` is what the chosen entries leave of the line, to be posted to the
 * remainder account; 0 means nothing is posted.
 */
export function lineMatch(
  line: Pick<BankLine, "amountMinor">,
  entries: readonly BankEntry[],
  chosen: readonly string[],
  used: ReadonlySet<string>,
  remainder?: { account?: string; chart: readonly ChartAccount[] },
): { ok: true; gap: number } | { ok: false; error: string } {
  const refuse = (error: string) => ({ ok: false as const, error });
  if (new Set(chosen).size !== chosen.length) return refuse("An entry is chosen twice.");
  let sum = 0;
  for (const number of chosen) {
    if (used.has(number)) return refuse(`${number} is already matched on this account.`);
    const entry = entries.find((e) => e.journal === number);
    if (!entry) return refuse(`${number} is not an entry of this account.`);
    sum += entry.amountMinor;
  }
  const gap = line.amountMinor - sum;
  if (gap === 0) return { ok: true, gap };
  if (!remainder) return refuse(`The entries add up to ${formatMinor(sum, "INR")}, not the line's ${formatMinor(line.amountMinor, "INR")}.`);
  if (!remainder.account) return refuse("Choose an account for the remainder.");
  if (!bankPostAccounts(remainder.chart).some((c) => c.code === remainder.account)) return refuse(`A bank line cannot be posted to account ${remainder.account}.`);
  return { ok: true, gap };
}

/**
 * The journal for what a match leaves over (E23 R6): `gap` is signed, + money in. `n` counts the line's earlier
 * postings. A store is kept only on an India income or expense line.
 */
export function remainderDraft(
  line: Pick<BankLine, "id" | "date" | "description">,
  account: Pick<BankAccount, "companyId" | "ledgerCode">,
  gap: number,
  chosenAccount: Pick<ChartAccount, "code" | "type">,
  n: number,
  { by, at, storeId }: { by: string; at: string; storeId?: string },
): NewJournal {
  const amount = Math.abs(gap);
  const bank: JournalLine = { account: account.ledgerCode, debit: gap > 0 ? amount : 0, credit: gap > 0 ? 0 : amount };
  const tagged = storeId && account.companyId === "co-in" && (chosenAccount.type === "income" || chosenAccount.type === "expense");
  const other: JournalLine = { account: chosenAccount.code, debit: bank.credit, credit: bank.debit, ...(tagged && { locationId: storeId }) };
  return {
    companyId: account.companyId,
    date: line.date,
    source: { type: "bank-line", id: line.id, key: sourceKey("bank-line", line.id, String(n)) },
    memo: `Bank line: ${line.description}`,
    lines: gap > 0 ? [bank, other] : [other, bank],
    by,
    at,
  };
}
