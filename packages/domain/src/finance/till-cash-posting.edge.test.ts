// E35.1 edges: cash in and out inside the till-close journal (R2, R4, epic section 4). Every expected amount is worked out by hand.
import { describe, expect, it } from "vitest";

import type { TaxInvoice } from "../sales/invoice";
import type { Sale } from "../sales/pos-sale";
import { addCashMove, cashForBank, closeSession, openSession, type Amounts, type CashMove, type SessionSale, type TillSession } from "../sales/till";
import type { Book } from "./books";
import { trialBalance, validateJournal, type Journal, type NewJournal } from "./journal";
import { postDeposit, postPosInvoice, postTillClose, type Posting } from "./post-selling";
import { storePnl, tagStore } from "./statements";

const DAY = "2026-12-14";
const STORE = "loc-store-bandra";
const book: Book = { companyId: "co-in", currency: "INR", fiscalStartMonth: 4, status: "active", settings: [] };
const RANGE = { companyId: "co-in", from: DAY, to: DAY };
type Reason = CashMove["reason"];
type Move = [Reason, number];
type Counted = Partial<Amounts> & { cash: number };

const draftOf = (p: Posting | undefined): NewJournal => {
  if (!p || !("draft" in p)) throw new Error(`expected a draft, got ${JSON.stringify(p)}`);
  expect(validateJournal(p.draft, book)).toBeUndefined(); // balances, whole paise, no negative or empty line
  return p.draft;
};
/** "account:rupees", a credit is negative. */
const amounts = (d: NewJournal) => d.lines.map((l) => `${l.account}:${(l.debit - l.credit) / 100}`);

/** A session through the real steps: open, move cash, close. */
function closed(i: { float?: number; tenders?: Partial<Record<"cash" | "card" | "upi", number>>; moves?: Move[]; counted: Counted; id?: string }): TillSession {
  const id = i.id ?? "s1";
  const sales: SessionSale[] = [{ sessionId: id, tenders: Object.entries(i.tenders ?? {}).map(([method, amount]) => ({ method: method as "cash", amount })), changeGiven: 0 }];
  const opened = openSession([], { id, storeId: STORE, at: `${DAY}T04:00:00.000Z`, by: "A", float: i.float ?? 5000 });
  if (!opened.ok) throw new Error(opened.error);
  let s = opened.session;
  for (const [reason, amount] of i.moves ?? []) {
    const r = addCashMove(s, sales, { at: `${DAY}T06:00:00.000Z`, by: "A", reason, amount, note: "n" });
    if (!r.ok) throw new Error(`${reason} ${amount}: ${r.error}`);
    s = r.session;
  }
  const res = closeSession(s, sales, { counted: { card: 0, "store-credit": 0, points: 0, ...i.counted }, at: `${DAY}T14:00:00.000Z`, by: "A", reason: "counted twice" });
  if (!res.ok) throw new Error(res.error);
  return res.session;
}
const post = (i: Parameters<typeof closed>[0]) => amounts(draftOf(postTillClose(closed(i))));
const balances = (drafts: readonly NewJournal[]) => Object.fromEntries(trialBalance(drafts as Journal[], RANGE).map((r) => [r.code, r.closing]));

describe("worked example (AC 1, 6)", () => {
  const session = closed({ tenders: { cash: 12600 }, moves: [["change", 1000], ["expense", 350], ["to-bank", 8000]], counted: { cash: 10240 } });
  const close = tagStore(draftOf(postTillClose(session)), STORE);

  it("expects 10,250 and posts exactly the four lines, with the store on 6210 and 6200 only", () => {
    expect(session.expected!.cash).toBe(10250);
    expect(close.lines).toEqual([
      { account: "1110", debit: 1224000, credit: 0 },
      { account: "6210", debit: 35000, credit: 0, locationId: STORE },
      { account: "6200", debit: 1000, credit: 0, locationId: STORE },
      { account: "1120", debit: 0, credit: 1260000 },
    ]);
  });

  it("with its sales and its deposit of 12,240 the trial balance agrees, 1110 and 1120 are zero and the store P&L carries both costs", () => {
    const invoice = { id: "i1", number: "BD/1", date: DAY, totals: { taxable: 12000, cgst: 300, sgst: 300, igst: 0, total: 12600 } } as unknown as TaxInvoice;
    const sale = { tenders: [{ method: "cash", amount: 12600 }], changeGiven: 0 } as unknown as Sale;
    expect(cashForBank(session)).toBe(12240);
    const all = [
      tagStore(draftOf(postPosInvoice(invoice, sale)), STORE),
      close,
      draftOf(postDeposit({ id: "DEP-1", storeId: STORE, amount: cashForBank(session), on: DAY })),
    ];
    // each on its normal side: 12,240 + 350 + 10 = 12,000 + 300 + 300
    expect(balances(all)).toEqual({ "1100": 1224000, "1110": 0, "1120": 0, "2200": 30000, "2210": 30000, "4000": 1200000, "6200": 1000, "6210": 35000 });
    const col = (key: string) => storePnl(all as Journal[], RANGE, [STORE]).find((c) => c.key === key)!.pnl;
    expect(col(STORE)).toMatchObject({ revenue: 1200000, expenses: 36000, result: 1164000 });
    expect(col("none")).toMatchObject({ revenue: 0, expenses: 0 });
  });
});

describe("one reason at a time", () => {
  // Float 5,000 and cash sales of 1,000 every time, counted right: 1120 always gives up the 1,000 of the sales.
  it.each<[string, Move[], number, string[]]>([
    ["expense 200.25: 799.75 is left for the bank", [["expense", 200.25]], 5799.75, ["1110:799.75", "6210:200.25", "1120:-1000"]],
    ["200 to the bank: 800 left + 200 sent", [["to-bank", 200]], 5800, ["1110:1000", "1120:-1000"]],
    ["200 change in: 1,200 left - 200 brought", [["change", 200]], 6200, ["1110:1000", "1120:-1000"]],
    ["expense 300, 200 back: 100 is spent", [["expense", 300], ["expense-returned", 200]], 5900, ["1110:900", "6210:100", "1120:-1000"]],
    ["expense 300 returned in full: no 6210 line", [["expense", 300], ["expense-returned", 300]], 6000, ["1110:1000", "1120:-1000"]],
  ])("%s", (_, moves, cash, want) => {
    expect(post({ tenders: { cash: 1000 }, moves, counted: { cash } })).toEqual(want);
  });
});

describe("movements together with differences", () => {
  // 5,000 + 1,000 + 300 - 120.35 - 400 = 5,779.65 expected
  const moves: Move[] = [["change", 300], ["expense", 120.35], ["to-bank", 400]];

  it("cash 9.50 short with card 4 over: 6200 is 5.50", () => {
    // 1110 = 770.15 + 400 - 300 = 870.15; 870.15 + 120.35 + 4 + 5.50 = 1,000
    expect(post({ tenders: { cash: 1000, card: 500 }, moves, counted: { cash: 5770.15, card: 504 } })).toEqual(["1110:870.15", "6210:120.35", "1130:4", "6200:5.5", "1120:-1000"]);
  });

  it("cash 20 over with UPI 10 short: 6200 is a credit of 10", () => {
    // 1110 = 799.65 + 400 - 300 = 899.65; 899.65 + 120.35 = 1,020 = 1,000 + 10 + 10
    expect(post({ tenders: { cash: 1000, upi: 250 }, moves, counted: { cash: 5799.65, upi: 240 } })).toEqual(["1110:899.65", "6210:120.35", "1120:-1000", "1130:-10", "6200:-10"]);
  });
});

describe("more change brought in than is left over (AC 4)", () => {
  const moves: Move[] = [["change", 1000], ["expense", 800]];

  it("credits 1110 with 800, and with 850 when the count is also 50 short", () => {
    expect(post({ moves, counted: { cash: 5200 } })).toEqual(["6210:800", "1110:-800"]);
    expect(post({ moves, counted: { cash: 5150 } })).toEqual(["6210:800", "6200:50", "1110:-850"]);
  });

  it("change that is still in the till at close leaves nothing to post", () => {
    const s = closed({ moves: [["change", 1000]], counted: { cash: 6000 } });
    expect([postTillClose(s), cashForBank(s)]).toEqual([undefined, 0]);
  });
});

describe("sessions stored before this story (AC 2)", () => {
  // As in the store: no cashMoves at all.
  const old = (counted: Counted, expected: Counted): TillSession => {
    const zero = { cash: 0, card: 0, upi: 0, "store-credit": 0, points: 0 };
    return { id: "s0", storeId: STORE, openedAt: `${DAY}T04:00:00.000Z`, openedBy: "A", float: 2000, status: "reviewed", closedAt: `${DAY}T14:00:00.000Z`, closedBy: "A", counted: { ...zero, ...counted }, expected: { ...zero, ...expected } };
  };
  it.each<[string, Counted, Counted, string[], number]>([
    ["counted right", { cash: 5799 }, { cash: 5799 }, ["1110:3799", "1120:-3799"], 3799],
    ["9.01 short", { cash: 5789.99 }, { cash: 5799 }, ["1110:3789.99", "6200:9.01", "1120:-3799"], 3789.99],
    ["all of the takings missing", { cash: 2000 }, { cash: 2100 }, ["6200:100", "1120:-100"], 0],
    ["cash 5 over, card 2 short", { cash: 2105, card: 98 }, { cash: 2100, card: 100 }, ["1110:105", "1120:-100", "1130:-2", "6200:-3"], 105],
  ])("%s: the same journal and the same cash for the bank, also with an empty list", (_, counted, expected, want, bank) => {
    for (const s of [old(counted, expected), { ...old(counted, expected), cashMoves: [] }]) {
      expect(amounts(draftOf(postTillClose(s)))).toEqual(want);
      expect(cashForBank(s)).toBe(bank);
    }
  });
});

it("a mixed month of 60 sessions: every journal balances, and after one deposit 1110 and 1120 are zero", () => {
  const drafts: NewJournal[] = [];
  let salesP = 0;
  let pettyP = 0;
  let offP = 0;
  let bankP = 0;
  for (let k = 0; k < 60; k++) {
    // whole paise throughout; the steps are coprime to 100 so all kinds of paise come up
    const [sale, change, expense, off] = [k % 6 === 0 ? 0 : 10_007 + k * 3_331, (k % 4) * 25_013, (k % 5) * 1_019, ((k % 7) - 3) * 113];
    const back = Math.floor(expense / 3);
    const room = sale + change - expense + back;
    if (room < 0) continue;
    const toBank = k % 3 === 0 ? room : Math.floor(room / 3);
    const left = room - toBank;
    const counted = Math.max(0, left + off);
    const list: Move[] = ([["change", change], ["expense", expense], ["expense-returned", back], ["to-bank", toBank]] as Move[]).filter(([, p]) => p > 0).map(([r, p]) => [r, p / 100]);
    // without the change first an expense could be above the free cash; `closed` throws then
    const s = closed({ id: `m${k}`, float: 1500.5, tenders: { cash: sale / 100 }, moves: list, counted: { cash: (150_050 + counted) / 100 } });
    const posting = postTillClose(s);
    if (posting) drafts.push(draftOf(posting));
    salesP += sale;
    pettyP += expense - back;
    offP += left - counted;
    bankP += counted + toBank - change;
  }
  expect(drafts.length).toBeGreaterThan(40);
  const cashSales = { companyId: "co-in", date: DAY, source: "manual", memo: "cash sales", by: "t", at: DAY, lines: [{ account: "1120", debit: salesP, credit: 0 }, { account: "4000", debit: 0, credit: salesP }] } as NewJournal;
  const b = balances([cashSales, ...drafts, draftOf(postDeposit({ id: "DEP-1", storeId: STORE, amount: bankP / 100, on: DAY }))]);
  expect(b).toEqual({ "1100": bankP, "1110": 0, "1120": 0, "4000": salesP, "6200": offP, "6210": pettyP });
  expect(bankP + offP + pettyP).toBe(salesP);
});
