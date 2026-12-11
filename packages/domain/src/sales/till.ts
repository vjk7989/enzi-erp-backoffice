export const TENDER_METHODS = ["cash", "card", "store-credit", "points"] as const;
export type TenderMethod = (typeof TENDER_METHODS)[number];
export type Amounts = Record<TenderMethod, number>;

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
};

export type TillResult<T> = ({ ok: true } & T) | { ok: false; error: string };

/** What a session needs to know about a sale. */
export type SessionSale = { sessionId: string; tenders: readonly { method: TenderMethod; amount: number }[]; changeGiven: number };

const r2 = (n: number) => Math.round(n * 100) / 100;
const zero = (): Amounts => ({ cash: 0, card: 0, "store-credit": 0, points: 0 });

export function openSession(
  sessions: readonly TillSession[],
  i: { id: string; storeId: string; at: string; by: string; float: number },
): TillResult<{ session: TillSession }> {
  if (!Number.isFinite(i.float) || i.float < 0 || r2(i.float) !== i.float) return { ok: false, error: "Enter the float in rupees and paise, zero or more" };
  if (sessions.some((s) => s.storeId === i.storeId && s.status === "open")) return { ok: false, error: "This store already has an open till session" };
  return { ok: true, session: { id: i.id, storeId: i.storeId, openedAt: i.at, openedBy: i.by, float: i.float, status: "open" } };
}

/** Cash = float + cash tenders - change; card = card tenders; credit and points are non-cash totals. */
export function expectedAmounts(session: Pick<TillSession, "id" | "float">, sales: readonly SessionSale[]): Amounts {
  const out = zero();
  out.cash = session.float;
  for (const s of sales.filter((x) => x.sessionId === session.id)) {
    for (const t of s.tenders) out[t.method] += t.amount;
    out.cash -= s.changeGiven;
  }
  for (const m of TENDER_METHODS) out[m] = r2(out[m]);
  return out;
}

export function closeSession(
  session: TillSession,
  sales: readonly SessionSale[],
  i: { counted: Amounts; at: string; by: string; reason?: string },
): TillResult<{ session: TillSession }> {
  if (session.status !== "open") return { ok: false, error: "Only an open till session can be closed" };
  for (const m of TENDER_METHODS) {
    const c = i.counted[m];
    if (!Number.isFinite(c) || c < 0 || r2(c) !== c) return { ok: false, error: `Enter the counted ${m} in rupees and paise, zero or more` };
  }
  const expected = expectedAmounts(session, sales);
  const off = TENDER_METHODS.some((m) => r2(i.counted[m] - expected[m]) !== 0);
  const reason = i.reason?.trim();
  if (off && !reason) return { ok: false, error: "Counted and expected differ: give a reason" };
  return {
    ok: true,
    session: {
      ...session,
      status: "closed",
      closedAt: i.at,
      closedBy: i.by,
      counted: i.counted,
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
