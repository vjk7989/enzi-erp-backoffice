export const TENDER_METHODS = ["cash", "card", "upi", "store-credit", "points"] as const;
export type TenderMethod = (typeof TENDER_METHODS)[number];
export type Amounts = Record<TenderMethod, number>;

export const TILL_CASH_REASONS = {
  expense: { way: "out", label: "Small store expense", account: "6210" },
  "to-bank": { way: "out", label: "Sent to the bank", account: "1110" },
  change: { way: "in", label: "Change brought in", account: "1110" },
  "expense-returned": { way: "in", label: "Unspent money returned", account: "6210" },
} as const;
export type CashMove = { at: string; by: string; reason: keyof typeof TILL_CASH_REASONS; amount: number; note: string };

export type TillSession = {
  id: string;
  storeId: string;
  openedAt: string;
  openedBy: string;
  float: number;
  status: "open" | "closed" | "reviewed";
  closedAt?: string;
  closedBy?: string;
  counted?: Amounts;
  expected?: Amounts;
  differenceReason?: string;
  reviewNote?: string;
  reviewedBy?: string;
  cashMoves?: CashMove[];
};

export type TillResult<T> = ({ ok: true } & T) | { ok: false; error: string };

/** What a session needs to know about a sale. */
export type SessionSale = { sessionId: string; tenders: readonly { method: TenderMethod; amount: number }[]; changeGiven: number };

const r2 = (n: number) => Math.round(n * 100) / 100;
const zero = (): Amounts => ({ cash: 0, card: 0, upi: 0, "store-credit": 0, points: 0 });

export function openSession(
  sessions: readonly TillSession[],
  i: { id: string; storeId: string; at: string; by: string; float: number },
): TillResult<{ session: TillSession }> {
  if (!Number.isFinite(i.float) || i.float < 0 || r2(i.float) !== i.float) return { ok: false, error: "Enter the float in rupees and paise, zero or more" };
  if (sessions.some((s) => s.storeId === i.storeId && s.status === "open")) return { ok: false, error: "This store already has an open till session" };
  return { ok: true, session: { id: i.id, storeId: i.storeId, openedAt: i.at, openedBy: i.by, float: i.float, status: "open" } };
}

/** The cash that may be taken out now: what is expected above the float (R3). */
export function freeCash(session: Pick<TillSession, "id" | "float" | "cashMoves">, sales: readonly SessionSale[]): number {
  return Math.max(0, r2(expectedAmounts(session, sales).cash - session.float));
}

/** One cash movement on an open session. Refuses: till not open; amount not above zero in rupees and paise; no note; out above the
 *  free cash (R3); more returned than this session's expenses so far. */
export function addCashMove(session: TillSession, sales: readonly SessionSale[], move: CashMove): TillResult<{ session: TillSession }> {
  if (session.status !== "open") return { ok: false, error: "Cash can move only while the till is open" };
  if (!Number.isFinite(move.amount) || move.amount <= 0 || r2(move.amount) !== move.amount) return { ok: false, error: "Enter the amount in rupees and paise, above zero" };
  const note = move.note.trim();
  if (!note) return { ok: false, error: "Write a note" };
  if (TILL_CASH_REASONS[move.reason].way === "out") {
    const free = freeCash(session, sales);
    if (move.amount > free) {
      const text = free.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return { ok: false, error: `Only ₹${text} can be taken out; the float stays in the till.` };
    }
  }
  const totals = cashMoveTotals(session);
  if (move.reason === "expense-returned" && move.amount > r2(totals.expense - totals["expense-returned"])) {
    return { ok: false, error: "More than this session's expenses cannot come back" };
  }
  return { ok: true, session: { ...session, cashMoves: [...(session.cashMoves ?? []), { ...move, note }] } };
}

/** Net rupees per reason; all zero for a session without movements. */
export function cashMoveTotals(session: Pick<TillSession, "cashMoves">): Record<keyof typeof TILL_CASH_REASONS, number> {
  const out = { expense: 0, "to-bank": 0, change: 0, "expense-returned": 0 };
  for (const x of session.cashMoves ?? []) out[x.reason] = r2(out[x.reason] + x.amount);
  return out;
}

/** Cash of this session that ends up on the way to the bank, in rupees: counted - float + to-bank - change. May be negative. One rule for the
 *  till-close journal and the deposit, so 1110 always clears. */
export function cashForBank(session: Pick<TillSession, "counted" | "float" | "cashMoves">): number {
  const t = cashMoveTotals(session);
  return r2((session.counted?.cash ?? 0) - session.float + t["to-bank"] - t.change);
}

/** Cash = float + cash tenders - change + cash in - cash out; card and UPI = their tenders; credit and points are non-cash totals. */
export function expectedAmounts(session: Pick<TillSession, "id" | "float" | "cashMoves">, sales: readonly SessionSale[]): Amounts {
  const out = zero();
  out.cash = session.float;
  for (const s of sales.filter((x) => x.sessionId === session.id)) {
    for (const t of s.tenders) out[t.method] += t.amount;
    out.cash -= s.changeGiven;
  }
  for (const x of session.cashMoves ?? []) out.cash += TILL_CASH_REASONS[x.reason].way === "in" ? x.amount : -x.amount;
  for (const m of TENDER_METHODS) out[m] = r2(out[m]);
  return out;
}

export function closeSession(
  session: TillSession,
  sales: readonly SessionSale[],
  i: { counted: Omit<Amounts, "upi"> & { upi?: number }; at: string; by: string; reason?: string },
): TillResult<{ session: TillSession }> {
  if (session.status !== "open") return { ok: false, error: "Only an open till session can be closed" };
  const expected = expectedAmounts(session, sales);
  /** UPI settles with the bank and is never counted by hand: a missing count equals the expected. */
  const counted: Amounts = { ...i.counted, upi: i.counted.upi ?? expected.upi };
  for (const m of TENDER_METHODS) {
    const c = counted[m];
    if (!Number.isFinite(c) || c < 0 || r2(c) !== c) return { ok: false, error: `Enter the counted ${m} in rupees and paise, zero or more` };
  }
  const off = TENDER_METHODS.some((m) => r2(counted[m] - expected[m]) !== 0);
  const reason = i.reason?.trim();
  if (off && !reason) return { ok: false, error: "Counted and expected differ: give a reason" };
  return {
    ok: true,
    session: {
      ...session,
      status: "closed",
      closedAt: i.at,
      closedBy: i.by,
      counted,
      expected,
      ...(off && reason ? { differenceReason: reason } : {}),
    },
  };
}

export function reviewSession(session: TillSession, note: string, by: string): TillResult<{ session: TillSession }> {
  if (session.status !== "closed") return { ok: false, error: "Only a closed till session can be reviewed" };
  const n = note.trim();
  if (!n) return { ok: false, error: "Write a review note" };
  return { ok: true, session: { ...session, status: "reviewed", reviewNote: n, reviewedBy: by } };
}
