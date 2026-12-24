import { can } from "../access";
import { isRealDate } from "../dates";
import type { Actor } from "../procurement/requisition";
import { periodOf, type Period } from "./calendar";

export type CloseFacts = {
  /** Local date today, YYYY-MM-DD. */
  today: string;
  /** Source events in the period not yet posted. */
  pending: number;
  /** Draft journals dated in the period. */
  drafts: number;
  /** Open posting exceptions in the period. */
  exceptions: number;
  /** Placeholder journals in the period while a setting is still unconfirmed. */
  placeholders: number;
  /** The book has an opening-balance journal that is not reversed. Absent: the opening row is left out. */
  openingPosted?: boolean;
  /** Why the foreign payables still need revaluing; empty when done. Absent: the revaluation row is left out (E24 R8). */
  revaluationProblems?: string[];
  /** The company's bank accounts with an imported statement. Absent: the bank row is left out (E23 R10). */
  banks?: { name: string; reconciledTo?: string }[];
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type CloseItem = { key: "order" | "ended" | "posted" | "drafts" | "exceptions" | "settings" | "revaluation" | "opening" | "bank"; label: string; done: boolean; problems: string[] };

/** One Done / To do row per close check, in the order shown to the user. */
export function closeChecklist(period: Period, all: readonly Period[], facts: CloseFacts): CloseItem[] {
  const row = (key: CloseItem["key"], label: string, problems: string[]): CloseItem => ({ key, label, done: problems.length === 0, problems });
  const order = all
    .filter((p) => p.companyId === period.companyId && p.start < period.start && p.status !== "closed")
    .map((p) => `Close ${p.id} first; it is still open.`);
  const items = [
    row("order", "Earlier months are closed", order),
    row("ended", "The month has ended", facts.today <= period.end ? [`${period.id} has not ended; it ends on ${period.end}.`] : []),
    row("posted", "Everything is posted to the books", facts.pending > 0 ? [`${plural(facts.pending, "source event is", "source events are")} not posted yet.`] : []),
    row("drafts", "No draft journals are waiting", facts.drafts > 0 ? [`${plural(facts.drafts, "draft journal is", "draft journals are")} still unposted.`] : []),
    row("exceptions", "No posting exceptions are open", facts.exceptions > 0 ? [`${plural(facts.exceptions, "posting exception is", "posting exceptions are")} still open.`] : []),
    row("settings", "Adviser settings are confirmed", facts.placeholders > 0 ? [`${plural(facts.placeholders, "journal uses", "journals use")} a setting the adviser has not confirmed.`] : []),
  ];
  if (facts.revaluationProblems !== undefined) items.push(row("revaluation", "Foreign payables are revalued", facts.revaluationProblems));
  if (facts.openingPosted !== undefined) items.push(row("opening", "Opening balances are posted", facts.openingPosted ? [] : ["The opening balances are not posted yet."]));
  if (facts.banks !== undefined) {
    const behind = facts.banks.filter((b) => b.reconciledTo === undefined || b.reconciledTo < period.end);
    items.push(row("bank", "Bank accounts are reconciled", behind.map((b) => `${b.name} is not reconciled to ${period.end}.`)));
  }
  return items;
}

/** Plain sentences saying why this period cannot close; empty when it can. */
export function closeBlockers(period: Period, all: readonly Period[], facts: CloseFacts): string[] {
  return closeChecklist(period, all, facts).flatMap((i) => i.problems);
}

/** One sentence when the period cannot be reopened, else undefined. Reopening is for the founder. */
export function reopenProblem(period: Period, all: readonly Period[], reason: string, user: Actor): string | undefined {
  if (!can(user, "period.reopen")) return "Only the founder can reopen a period.";
  if (period.status !== "closed") return `${period.id} is not closed.`;
  if (!reason.trim()) return "Say why the period is being reopened.";
  const later = all.find((p) => p.companyId === period.companyId && p.start > period.start && p.status === "closed");
  if (later) return `${later.id} is closed after it; reopen that one first.`;
  return undefined;
}

/** One sentence when a posting on `date` is refused, else undefined. */
export function postingRefusal(periods: readonly Period[], companyId: string, date: string): string | undefined {
  if (!isRealDate(date)) return "Give the posting date as YYYY-MM-DD.";
  const p = periodOf(periods.filter((x) => x.companyId === companyId), date);
  if (!p) return `No period covers ${date}.`;
  if (p.status === "closed") return `${p.id} is closed; nothing can be posted on ${date}.`;
  return undefined;
}
