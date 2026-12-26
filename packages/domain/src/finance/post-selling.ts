import { localToday } from "../dates";
import { LOYALTY_RULES } from "../sales/customer";
import type { CreditNote, TaxInvoice } from "../sales/invoice";
import type { PointEntry } from "../sales/loyalty";
import type { CreditEntry } from "../sales/store-credit";
import { WEB_OWNER_ID, type Order } from "../sales/order";
import { STORE_OWNER_ID, type Sale } from "../sales/pos-sale";
import { cashForBank, cashMoveTotals, type TillSession } from "../sales/till";
import { toMinor } from "./money";
import { sourceKey, type JournalLine, type NewJournal } from "./journal";

export type Posting = { draft: NewJournal } | { refusal: string };

/** A bank deposit of till cash (made in Money). */
export type Deposit = { id: string; storeId: string; amount: number; on: string };
/** One gateway settlement row; `ref` is a DEMO-PAY- order ref or a till session id. Amounts in rupees. */
export type SettlementRow = { ref: string; gross: number; fee: number; feeGst: number; net: number; payoutOn: string };

const CCY = "INR";
const BY = "posting";
const m = (rupees: number): number => toMinor(rupees, CCY);
/** The local calendar date of a timestamp; a plain date passes through. */
const day = (at: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(at) ? at : localToday(new Date(at)));

type Side = [account: string, minor: number];

/** Builds a draft from debit and credit sides; zero sides are dropped, a negative or unbalanced draft is refused. */
function build(
  companyId: string,
  date: string,
  src: { type: string; id: string; step?: string },
  memo: string,
  dr: readonly Side[],
  cr: readonly Side[],
): Posting {
  const lines: JournalLine[] = [];
  let debits = 0;
  let credits = 0;
  for (const [account, n] of dr) {
    if (n < 0) return { refusal: `${memo}: a debit to ${account} is negative.` };
    if (n > 0) lines.push({ account, debit: n, credit: 0 });
    debits += n;
  }
  for (const [account, n] of cr) {
    if (n < 0) return { refusal: `${memo}: a credit to ${account} is negative.` };
    if (n > 0) lines.push({ account, debit: 0, credit: n });
    credits += n;
  }
  if (debits !== credits) return { refusal: `${memo} does not balance: debits ${debits}, credits ${credits}.` };
  if (lines.length < 2) return { refusal: `${memo}: nothing to post.` };
  return {
    draft: { companyId, date, source: { type: src.type, id: src.id, key: sourceKey(src.type, src.id, src.step) }, memo, lines, by: BY, at: date },
  };
}

const gstSides = (t: { cgst: number; sgst: number; igst: number }): Side[] => [
  ["2200", m(t.cgst)],
  ["2210", m(t.sgst)],
  ["2220", m(t.igst)],
];

const pointsValue = (points: number): number => m(points * LOYALTY_RULES.pointValue);

/** POS tax invoice with its tenders. Tender amounts are rupees (points tenders are already points × value). */
export function postPosInvoice(invoice: TaxInvoice, sale: Sale): Posting {
  const memo = `POS invoice ${invoice.number}`;
  const by = { cash: 0, card: 0, upi: 0, credit: 0, points: 0 };
  for (const t of sale.tenders) {
    const k = t.method === "store-credit" ? "credit" : t.method;
    by[k] += m(t.amount);
  }
  const change = m(sale.changeGiven);
  const tendered = by.cash + by.card + by.upi + by.credit + by.points - change;
  if (tendered !== m(invoice.totals.total)) return { refusal: `${memo}: tenders after change (${tendered}) are not the invoice total (${m(invoice.totals.total)}).` };
  return build(
    STORE_OWNER_ID,
    invoice.date,
    { type: "pos-invoice", id: invoice.id },
    memo,
    [["1120", by.cash - change], ["1130", by.card + by.upi], ["2400", by.credit], ["2410", by.points]],
    [["4000", m(invoice.totals.taxable)], ...gstSides(invoice.totals)],
  );
}

/** Web order paid: gateway money to 1140, store credit to 2400, points to 2410; all held as customer advances. */
export function postWebPayment(order: Order): Posting {
  const p = order.payment;
  const gateway = m(p.amount);
  const credit = m(p.storeCredit);
  const points = pointsValue(p.points);
  return build(
    WEB_OWNER_ID,
    day(p.paidAt),
    { type: "web-payment", id: order.id },
    `Web payment ${order.number}`,
    [["1140", gateway], ["2400", credit], ["2410", points]],
    [["2300", gateway + credit + points]],
  );
}

/** Web tax invoice at shipment: the advance becomes sales. */
export function postWebInvoice(invoice: TaxInvoice): Posting {
  return build(
    WEB_OWNER_ID,
    invoice.date,
    { type: "web-invoice", id: invoice.id },
    `Web invoice ${invoice.number}`,
    [["2300", m(invoice.totals.total)]],
    [["4010", m(invoice.totals.taxable)], ...gstSides(invoice.totals)],
  );
}

const POINTS_ROUNDING_MINOR = 101; // one point (Rs 1) and one paisa

/**
 * Credit note: sales returns and GST output reversed against credit issued (rupees) and points restored (points).
 * As today. With `paidWithPoints`, a difference up to POINTS_ROUNDING_MINOR goes to 6000, on the side that balances:
 * points come back whole, money to the paisa (E38.16).
 */
export function postCreditNote(note: CreditNote, creditIssued: number, pointsRestored: number, paidWithPoints = false): Posting {
  const dr: Side[] = [["4050", m(note.totals.taxable)], ...gstSides(note.totals)];
  const cr: Side[] = [["2400", m(creditIssued)], ["2410", pointsValue(pointsRestored)]];
  const short = [...dr, ...cr.map(([a, n]): Side => [a, -n])].reduce((s, [, n]) => s + n, 0);
  if (paidWithPoints && Math.abs(short) <= POINTS_ROUNDING_MINOR) (short > 0 ? cr : dr).push(["6000", Math.abs(short)]);
  return build(STORE_OWNER_ID, note.date, { type: "credit-note", id: note.id }, `Credit note ${note.number}`, dr, cr);
}

/** Points a cancel gave back: Dr 2300 / Cr 2410. postPoints still gives nothing for "restore" (a return's points post with its note). */
export function postCancelledPoints(entry: PointEntry): Posting {
  if (entry.kind !== "restore") return { refusal: `Points ${entry.ref}: only a restore is posted here.` };
  const n = pointsValue(entry.points);
  return build(WEB_OWNER_ID, day(entry.at), { type: "points", id: entry.ref, step: entry.kind }, `Points restore ${entry.ref}`, [["2300", n]], [["2410", n]]);
}

/**
 * Store credit issued with no credit note: on a pre-dispatch cancel or RTO the advance becomes store credit (Dr 2300);
 * goodwill is an expense on the day it is given, with no GST (Dr 6010, ADR-255).
 */
export function postCreditIssueWithoutNote(entry: CreditEntry): Posting {
  if (entry.kind !== "issue") return { refusal: `Store credit ${entry.ref}: only an issue is posted here.` };
  const n = m(entry.amount);
  return build(WEB_OWNER_ID, day(entry.at), { type: "credit-issue", id: entry.ref }, `Store credit issued ${entry.ref}`, [[entry.goodwill ? "6010" : "2300", n]], [["2400", n]]);
}

/** Points earn and reverse only; redeem posts through tenders and restore through credit notes (no draft). */
export function postPoints(entry: PointEntry): Posting | undefined {
  if (entry.kind !== "earn" && entry.kind !== "reverse") return undefined;
  const n = pointsValue(entry.points);
  const earn = entry.kind === "earn";
  return build(
    STORE_OWNER_ID,
    day(entry.at),
    { type: "points", id: entry.ref, step: entry.kind },
    `Points ${entry.kind} ${entry.ref}`,
    [[earn ? "6000" : "2410", n]],
    [[earn ? "2410" : "6000", n]],
  );
}

/**
 * Till close: counted vs expected per method, the float stays in the till; differences go to 6200. The session's cash movements post
 * here too (ADR-254): cash from sales leaves 1120, the cash on the way to the bank is 1110, net petty expenses are 6210.
 * A session with nothing to move has nothing to post (undefined).
 * Expected cash below the float is refused. So is counted cash below it, unless the session has cash movements: then part of what was
 * taken out tops the float up again, and the entry still balances.
 */
export function postTillClose(session: TillSession): Posting | undefined {
  const memo = `Till close ${session.id}`;
  if (session.status === "open" || !session.counted || !session.expected || !session.closedAt) return { refusal: `${memo}: the session is not closed.` };
  const float = m(session.float);
  const counted = m(session.counted.cash) - float;
  const expected = m(session.expected.cash) - float;
  if (expected < 0 || (counted < 0 && !session.cashMoves?.length)) return { refusal: `${memo}: cash is below the float.` };
  const moved = cashMoveTotals(session);
  const petty = m(moved.expense) - m(moved["expense-returned"]);
  /** What the sales alone left above the float: the movements are not in 1120. */
  const fromSales = expected - m(moved.change) - m(moved["expense-returned"]) + m(moved["to-bank"]) + m(moved.expense);
  const bank = m(cashForBank(session));
  const dr: Side[] = [["1110", Math.max(0, bank)], ["6210", petty]];
  const cr: Side[] = [["1120", fromSales], ["1110", Math.max(0, -bank)]];
  let over = counted - expected;
  for (const k of ["card", "upi"] as const) {
    const d = m(session.counted[k]) - m(session.expected[k]);
    over += d;
    (d > 0 ? dr : cr).push(["1130", Math.abs(d)]);
  }
  // Over (counted above expected) credits 6200; short debits it.
  (over > 0 ? cr : dr).push(["6200", Math.abs(over)]);
  if (dr.every(([, n]) => n === 0) && cr.every(([, n]) => n === 0)) return undefined;
  return build(STORE_OWNER_ID, day(session.closedAt), { type: "till-close", id: session.id }, memo, dr, cr);
}

/** Till cash taken to the bank. */
export function postDeposit(deposit: Deposit): Posting {
  const n = m(deposit.amount);
  return build(STORE_OWNER_ID, deposit.on, { type: "deposit", id: deposit.id }, `Bank deposit ${deposit.id}`, [["1100", n]], [["1110", n]]);
}

/** A matched gateway settlement row: the clearing account (1140 web, 1130 till) is cleared for the gross. */
export function postSettlementRow(row: SettlementRow, clearingAccount: "1140" | "1130"): Posting {
  const memo = `Settlement ${row.ref}`;
  const [net, fee, feeGst, gross] = [m(row.net), m(row.fee), m(row.feeGst), m(row.gross)];
  if (net + fee + feeGst !== gross) return { refusal: `${memo}: net + fee + fee GST (${net + fee + feeGst}) is not the gross (${gross}).` };
  return build(
    STORE_OWNER_ID,
    row.payoutOn,
    { type: "settlement", id: row.ref },
    memo,
    [["1100", net], ["6100", fee], ["1400", feeGst]],
    [[clearingAccount, gross]],
  );
}
