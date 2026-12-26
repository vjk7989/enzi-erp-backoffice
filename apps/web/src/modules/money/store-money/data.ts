import { createEntityHooks } from "@/src/data/entity-hooks";
import { createLocalRepository } from "@/src/data/local-store";
import settlementsSeed from "@/src/data/seed/money/settlements.json";

import { localToday } from "@enzi/domain/dates";
import { can } from "@enzi/domain/access";
import { findBySource, sourceKey, type Journal, type NewJournal } from "@enzi/domain/finance/journal";
import { toMinor } from "@enzi/domain/finance/money";
import { postDeposit, postSettlementRow, type Deposit } from "@enzi/domain/finance/post-selling";
import { matchRows, parseSettlementCsv, type MatchedRow } from "@enzi/domain/finance/settlement";
import type { Ctx } from "@enzi/domain/procurement/requisition";
import { cashForBank } from "@enzi/domain/sales/till";
import { z } from "zod";

import { serial } from "../../making/tech-packs/data";
import { orderRepo } from "../../selling/orders/data";
import { sessionRepo, type SessionRow } from "../../selling/till/data";
import { journalRepo, postJournals } from "../data";

const ALL = { pageSize: 10_000 } as const;
const stamps = { id: z.string().min(1), createdAt: z.string(), updatedAt: z.string() };
const pad6 = (n: number) => String(n).padStart(6, "0");
const rupees = (minor: number) => minor / 100;

const DepositSchema = z.object({ ...stamps, storeId: z.string().min(1), sessionIds: z.array(z.string()).min(1), amount: z.number().positive(), on: z.string(), by: z.string() });
export type DepositRecord = z.infer<typeof DepositSchema>;

const RowSchema = z.object({ ref: z.string(), gross: z.number(), fee: z.number(), feeGst: z.number(), net: z.number(), payoutOn: z.string() });
const MatchedRowSchema = z.union([
  RowSchema.extend({ status: z.literal("matched"), clearing: z.enum(["1140", "1130"]) }),
  RowSchema.extend({ status: z.literal("unmatched"), reason: z.string() }),
]);
const SettlementSchema = z.object({ ...stamps, importedBy: z.string(), importedAt: z.string(), fileName: z.string().optional(), rows: z.array(MatchedRowSchema) });
export type SettlementRecord = z.infer<typeof SettlementSchema>;

export const depositRepo = createLocalRepository<DepositRecord>({ name: "money-deposits", schema: DepositSchema, seed: [], version: 1 });
export const depositHooks = createEntityHooks("money-deposits", depositRepo);
export const settlementRepo = createLocalRepository<SettlementRecord>({
  name: "money-settlements",
  schema: SettlementSchema,
  seed: settlementsSeed as unknown as Omit<SettlementRecord, "createdAt" | "updatedAt">[],
  version: 1,
});
export const settlementHooks = createEntityHooks("money-settlements", settlementRepo);

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** The cash a closed session has on the way to the bank, in paise; negative when more change was brought in than is left over. */
const cashMinor = (s: Pick<SessionRow, "counted" | "float" | "cashMoves">) => toMinor(cashForBank(s), "INR");

export type DayCloseRow = {
  session: SessionRow;
  day: string;
  posted: boolean;
  deposit?: string;
  /** Counted minus expected, per method, in rupees. */
  difference: { cash: number; card: number; upi: number };
  /** Cash on the way to the bank (`cashForBank`), in paise; may be negative. */
  cash: number;
  inTransit: boolean;
};

/** Closed sessions with their difference, posted state (a till-close journal exists) and whether their cash is still in transit. */
export function dayClose(sessions: readonly SessionRow[], journals: readonly Journal[], deposits: readonly DepositRecord[]): DayCloseRow[] {
  return sessions
    .filter((s) => s.status !== "open" && s.closedAt && s.counted && s.expected)
    .map((session) => {
      const { counted, expected } = session;
      const diff = (k: "cash" | "card" | "upi") => rupees(toMinor(counted![k], "INR") - toMinor(expected![k], "INR"));
      const posted = findBySource(journals, sourceKey("till-close", session.id)) !== undefined;
      const deposit = deposits.find((d) => d.sessionIds.includes(session.id))?.id;
      return {
        session,
        day: localToday(new Date(session.closedAt!)),
        posted,
        deposit,
        difference: { cash: diff("cash"), card: diff("card"), upi: diff("upi") },
        cash: cashMinor(session),
        inTransit: posted && !deposit && cashMinor(session) !== 0, // a negative one is deposited together with others
      };
    })
    .sort((a, b) => b.day.localeCompare(a.day) || a.session.storeId.localeCompare(b.session.storeId));
}

/**
 * Records a bank deposit of the chosen sessions' cash and posts it. The deposit record is written first inside the serial queue
 * (so a double click, or a session in two deposits, is refused) and removed again if the journal is refused.
 */
export async function recordDeposit(i: { sessionIds: readonly string[]; on: string }, ctx: Ctx): Promise<Outcome<{ deposit: DepositRecord }>> {
  if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can record a bank deposit." };
  const made = await serial<Outcome<{ deposit: DepositRecord }>>(async () => {
    const [sessions, deposits, journals] = await Promise.all([sessionRepo.list(ALL), depositRepo.list(ALL), journalRepo.list(ALL)]);
    const chosen = [...new Set(i.sessionIds)].map((id) => sessions.items.find((s) => s.id === id));
    if (chosen.length === 0) return { ok: false, error: "Choose at least one session." };
    let minor = 0;
    for (const s of chosen) {
      if (!s) return { ok: false, error: "A chosen session does not exist." };
      const done = deposits.items.find((d) => d.sessionIds.includes(s.id));
      if (done) return { ok: false, error: `${s.id} is already in deposit ${done.id}.` };
      if (!findBySource(journals.items, sourceKey("till-close", s.id))) return { ok: false, error: `${s.id} has no posted till close yet.` };
      if (s.storeId !== chosen[0]!.storeId) return { ok: false, error: "A deposit covers one store." };
      minor += cashMinor(s);
    }
    if (minor <= 0) return { ok: false, error: "There is no cash above the float to deposit." };
    const n = Math.max(0, ...deposits.items.map((d) => Number(d.id.replace("DEP-", "")) || 0)) + 1;
    const deposit = await depositRepo.createWithId(`DEP-${pad6(n)}`, { storeId: chosen[0]!.storeId, sessionIds: chosen.map((s) => s!.id), amount: rupees(minor), on: i.on, by: ctx.user.id });
    return { ok: true, deposit };
  });
  if (!made.ok) return made;
  const { deposit } = made;
  const forPost: Deposit = { id: deposit.id, storeId: deposit.storeId, amount: deposit.amount, on: deposit.on };
  const posting = postDeposit(forPost);
  const res = "refusal" in posting ? undefined : await postJournals([posting.draft], ctx);
  if (!res?.ok) {
    await depositRepo.remove(deposit.id);
    return { ok: false, error: res ? res.refusals.map((r) => r.error).join(" ") : (posting as { refusal: string }).refusal };
  }
  return made;
}

const draftsOf = (rows: readonly MatchedRow[]): Outcome<{ drafts: NewJournal[] }> => {
  const drafts: NewJournal[] = [];
  for (const r of rows) {
    if (r.status !== "matched") continue;
    const made = postSettlementRow(r, r.clearing);
    if ("refusal" in made) return { ok: false, error: made.refusal };
    drafts.push(made.draft);
  }
  return { ok: true, drafts };
};

/** Refs a settlement has already matched: they cannot be matched or posted again. */
const settledRefs = (all: readonly SettlementRecord[]) => new Set(all.flatMap((s) => s.rows.filter((r) => r.status === "matched").map((r) => r.ref)));

/** Imports a settlement file: matches rows, stores the settlement (STL-), posts matched rows all or nothing. */
export async function importSettlement(i: { text: string; fileName?: string }, ctx: Ctx): Promise<Outcome<{ settlement: SettlementRecord; posted: number }>> {
  if (!can(ctx.user, "money.post")) return { ok: false, error: "Only finance or the founder can import a settlement." };
  const parsed = parseSettlementCsv(i.text);
  if (!parsed.ok) return parsed;
  let drafts: NewJournal[] = [];
  const made = await serial<Outcome<{ settlement: SettlementRecord }>>(async () => {
    const [orders, sessions, existing] = await Promise.all([orderRepo.list(ALL), sessionRepo.list(ALL), settlementRepo.list(ALL)]);
    const rows = matchRows(parsed.rows, { orders: orders.items, tillSessions: sessions.items, settledRefs: settledRefs(existing.items) });
    const built = draftsOf(rows);
    if (!built.ok) return built;
    drafts = built.drafts;
    const n = Math.max(0, ...existing.items.map((s) => Number(s.id.replace("STL-", "")) || 0)) + 1;
    const settlement = await settlementRepo.createWithId(`STL-${pad6(n)}`, { importedBy: ctx.user.id, importedAt: ctx.at, fileName: i.fileName, rows });
    return { ok: true, settlement };
  });
  if (!made.ok) return made;
  const res = await postJournals(drafts, ctx);
  if (!res.ok) {
    await settlementRepo.remove(made.settlement.id);
    return { ok: false, error: res.refusals.map((r) => r.error).join(" ") };
  }
  return { ok: true, settlement: made.settlement, posted: res.posted.length };
}

/** Posts the matched rows of a stored settlement that have no journal yet (the seeded one, or after a closed period reopens). */
export async function postSettlement(s: SettlementRecord, ctx: Ctx): Promise<Outcome<{ posted: number }>> {
  const built = draftsOf(s.rows);
  if (!built.ok) return built;
  const res = await postJournals(built.drafts, ctx);
  return res.ok ? { ok: true, posted: res.posted.length } : { ok: false, error: res.refusals.map((r) => r.error).join(" ") };
}

/** A settlement row is posted when its journal (key settlement:<ref>) exists. */
export const rowPosted = (journals: readonly Journal[], ref: string) => findBySource(journals, sourceKey("settlement", ref)) !== undefined;
