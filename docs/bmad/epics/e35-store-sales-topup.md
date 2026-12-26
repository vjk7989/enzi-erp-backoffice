# Epic E35: Store and sales top-up

Status: **approved by the founder 2026-12-27 with the default answers.** 8 stories, 14 points. This file is also the build spec (ADR-242).

**Goal.** The till explains every rupee that goes in or out, we can see which styles and stores really make money, each store has a monthly target, new points cannot be spent before the goods could still come back, and customer service can say sorry with a small, limited store credit.

## 1. What we have and what is missing
| Have today | Missing |
|---|---|
| Till sessions with a float, a count at close, a reason for a difference, a finance review and a bank deposit | Cash taken out for tea or a courier, or sent to the bank during the day, shows as a shortage |
| Store P&L from the books, sales by channel, standard against actual cost | Margin by style. The store P&L cannot say which style earns it |
| Sales per channel for today and the last 7 days | No target to compare with |
| Points earned, spent, reversed on a return, and expiring after 12 months | Points can be spent the minute they are earned, then the goods come back |
| Store credit from returns and cancelled orders | No way to give a small credit as an apology |

## 2. What you will be able to do
1. Record cash in and cash out on the open till, with a reason and a note.
2. Close the till with those movements already in the expected cash, and in the books.
3. See margin by style, by place or by month, and export it.
4. Set a sales target per store and for the website each month, and see how far along each one is.
5. See which points a customer can use now and which are still waiting.
6. Give a customer goodwill store credit up to a limit, with a reason.

**Left out:** staff wages from the till, photos of petty cash bills, approval of each cash movement, a separate safe; margin by colour, size or batch; targets per person, per style or per week, target versions, commission; a minimum number of points or a maximum share of a bill paid with points (V1 RULE-D4-22, never asked for here); goodwill points, expiry of store credit, an approval step above the limit.

## 3. Rules
| # | Rule | Source |
|---|---|---|
| R1 | Cash in and out needs an open till, a reason from the list, an amount above zero and a note. Entries are never edited: money that comes back is its own entry | V1 RULE-D3-28; orchestrator |
| R2 | Expected cash = float + cash sales - change + cash in - cash out | V1 RULE-D3-28 |
| R3 | Cash out may not be more than the expected cash above the float. The float stays for change | Orchestrator: the till-close posting refuses cash below the float |
| R4 | The movements post with the till close, in the same journal. They have no journal of their own | Orchestrator: one source, nothing half posted |
| R5 | Net sales = taxable value of invoices less credit notes, without GST. Cost = what the goods cost on the day they left, less what came back, with the same function that posts cost of sales | V1 RULE-E1-49; ADR-238 |
| R6 | A return counts where the goods came back, as in the Store P&L | Existing posting (`posting.ts:286`) |
| R7 | One target per place and calendar month. Sold so far = invoices less credit notes, including GST, the same figure as on the Selling overview | V1 RULE-A2-28 |
| R8 | Earned points can be used from the day after the return window ends. The window starts on the day of a till sale, or on the day a web order is fully delivered | V1 RULE-D4-19; policy `selling.returnWindowDays` |
| R9 | Waiting points still belong to the customer: they stay in the balance, on the liability account and in the expiry count. Only spending waits | V1 RULE-D4-19 |
| R10 | Goodwill credit needs a reason. All goodwill to one customer in 30 days, today included, stays within a limit (policy, ₹1,000) | V1 RULE-D4-09 |
| R11 | Goodwill is an expense on the day it is given. It is not a sale, so it carries no GST; GST is charged in full on what is bought with it | Orchestrator, adviser to confirm (FQ6) |

**Who may do it** (no new rights): cash in and out: `pos.sell` at one's own store. Margin: whoever sees Money. Targets: everybody with Selling reads, `policy.manage` (founder) sets. Goodwill: `salesReturn.manage` (founder, customer service).

## 4. Money: accounts and journals
Two new system accounts, appended to `STARTER_CHART`: **6010 Goodwill to customers** and **6210 Store petty expenses**, both operating expenses.

**Reasons.**
| Reason | Way | Other account |
|---|---|---|
| Small store expense | out | 6210 |
| Sent to the bank | out | 1110 Cash in transit |
| Change brought in | in | 1110 |
| Unspent money returned | in | 6210 |

**Worked example, Bandra.** Float 5,000. Cash sales 12,600 including 5% GST. Change brought in 1,000. Courier 350. Sent to the bank 8,000. Counted 10,240.
- The sales have already posted: Dr 1120 12,600 / Cr 4000 12,000, Cr 2200 300, Cr 2210 300.
- Expected = 5,000 + 12,600 + 1,000 - 350 - 8,000 = **10,250**; short by 10.
- Till close, one journal: **Dr 1110 12,240 · Dr 6210 350 · Dr 6200 10 / Cr 1120 12,600.** 1110 = counted above float 5,240 + to the bank 8,000 - brought in 1,000.
- The bank deposit for this session is therefore 12,240: Dr 1100 / Cr 1110. 1120 and 1110 both end at zero.
- A petty expense takes no GST credit. A bill with our GSTIN on it belongs in Money > Direct expenses.

**Goodwill ₹500.** Dr 6010 500 / Cr 2400 500. Later she buys a shirt for 1,050 with 500 credit and 550 cash: Dr 2400 500, Dr 1120 550 / Cr 4000 1,000, Cr 2200 25, Cr 2210 25 (existing posting, unchanged).

**Points.** No posting changes. Dr 6000 / Cr 2410 stays on the day they are earned.

## 5. Stories and stubs
S=1, M=2, L=3. `D/` = `packages/domain/src/`, `M/` = `apps/web/src/modules/`. "+ dstd" = `pnpm --filter @enzi/domain lint`; "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Run from the worktree root under a light slot. About 10 to 20 edge tests per story.

### E35.1 Cash in and out: rule and posting (M, 2)
**Files:** `D/sales/till.ts` (`openSession`, `expectedAmounts:38`, `closeSession`), `D/finance/post-selling.ts:148-167`, `D/finance/books.ts` (two accounts), `M/selling/till/data.ts` (schema line 49, new hook), `M/money/store-money/data.ts:48,78` (`cashMinor`, `inTransit`).
```ts
export const TILL_CASH_REASONS = {
  "expense":          { way: "out", label: "Small store expense",    account: "6210" },
  "to-bank":          { way: "out", label: "Sent to the bank",       account: "1110" },
  "change":           { way: "in",  label: "Change brought in",      account: "1110" },
  "expense-returned": { way: "in",  label: "Unspent money returned", account: "6210" },
} as const;
export type CashMove = { at: string; by: string; reason: keyof typeof TILL_CASH_REASONS; amount: number; note: string };
// TillSession gains cashMoves?: CashMove[]. Optional, so old sessions stay valid and no version changes.

/** One cash movement on an open session. Refuses: till not open; amount not above zero in rupees and paise; no note; out above the
 *  free cash (R3); more returned than this session's expenses so far. */
export function addCashMove(session: TillSession, sales: readonly SessionSale[], move: CashMove): TillResult<{ session: TillSession }>
/** Net rupees per reason; all zero for a session without movements. */
export function cashMoveTotals(session: Pick<TillSession, "cashMoves">): Record<keyof typeof TILL_CASH_REASONS, number>
/** Cash of this session that ends up on the way to the bank, in rupees: counted - float + to-bank - change. May be negative. One rule for the
 *  till-close journal and the deposit, so 1110 always clears. */
export function cashForBank(session: Pick<TillSession, "counted" | "float" | "cashMoves">): number
```
Steps in `postTillClose`: 1. expected and counted against the float stay checked as today. 2. Till cash to clear = expected - float - in + out (this is the cash from sales) → Cr 1120. 3. `cashForBank` → Dr 1110 (Cr when negative). 4. Expenses less money returned → Dr 6210. 5. Difference → 6200 as today. 6. Work in paise; a session without movements gives exactly today's journal.
Hook: `useCashMove()(sessionId, { reason, amount, note })`, through `serialised`, with `canSellAt`; it reads the session and sales fresh.

**AC:** 1. The worked example gives exactly those lines. 2. Without movements every journal is as before. 3. With 5,000 float and 300 of cash sales, 301 out is refused and 300 is allowed. 4. Change brought in 1,000, expense 800, no sales: Dr 6210 800 / Cr 1110 800, and the deposit list can still include this session. 5. A double click records one movement. 6. 6210 carries the store. 7. Count pins of the starter chart go from 40 to 42.
**Refuses when:** "Only ₹300.00 can be taken out; the float stays in the till."
**Verify:** `cd packages/domain && npx vitest run src/sales src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/selling/till src/modules/money/store-money src/modules/money/chart --maxWorkers=1` + dstd + std
**Deps:** none.

### E35.2 Cash in and out: screens (S, 1)
**Files:** `M/selling/till/{cash-dialog.tsx (new), till-page.tsx, close-dialog.tsx, session-view.tsx}`.
- "Cash in or out" beside "Close the till" opens one dialog: reason, amount, note, Save. The dialog says how much can be taken out.
- The close dialog lists the movements under the expected cash. The session page shows them with time and person, for the finance review.

**AC:** 1. Expected cash in the close dialog includes the movements. 2. The refusal sentence shows in the dialog and nothing is saved. 3. A session without movements looks as before. 4. Finance sees them on the session page; the auditor too, without buttons.
**Verify:** `cd apps/web && npx vitest run src/modules/selling/till --maxWorkers=1` + std
**Deps:** E35.1.

### E35.3 Goodwill store credit: rule and posting (M, 2)
**Files:** `D/sales/store-credit.ts`, `D/policy.ts` (one row), `D/finance/post-selling.ts:126` (`postCreditIssueWithoutNote`), `M/selling/customers/data.ts` (schema line 54, new hook).
```ts
// CreditEntry gains goodwill?: { reason: string; by: string }. The kind stays "issue", so balance and spending work unchanged.
// policy "selling.goodwillCap": "Goodwill credit per customer in 30 days (₹)", default 1000, min 0, max 100000
/** What may still be given today: the cap less goodwill issued from today-29 to today. Never below zero. */
export function goodwillLeft(entries: readonly CreditEntry[], customerId: string, today: string): number
/** A goodwill issue with its own number as reference, or a sentence: no right, no reason, bad amount, above what is left. */
export function issueGoodwill(entries, i: { customerId; amount; reason; number; today }, user): CreditResult
```
- Number `GW-000001`, next after the highest reference that starts with GW-. It must be unique: the posting key is `credit-issue:<ref>`.
- `postCreditIssueWithoutNote` debits 6010 when `entry.goodwill` is set, else 2300 as today. The runner does not change.
- `useGiveGoodwill()` checks and writes inside one queue, on fresh reads.

*Example:* 600 on 1 Dec and 300 on 20 Dec: on 26 Dec 100 is left; on 31 Dec 700 is left, because 1 Dec is then outside the 30 days (2 to 31 Dec).

**AC:** 1. Both example answers exact. 2. 100.01 with 100 left is refused and writes nothing. 3. Credit from returns never counts towards the limit. 4. The journal is Dr 6010 / Cr 2400, and the store credit check in Money > Reports still agrees. 5. Changing the policy counts at once. 6. A double click gives one credit.
**Refuses when:** "Only ₹100.00 goodwill can still be given to this customer in 30 days."
**Verify:** `cd packages/domain && npx vitest run src/sales src/finance src/policy --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/selling/customers src/modules/money/reports src/modules/settings --maxWorkers=1` + dstd + std
**Deps:** E35.1 (account 6010, same posting file).

### E35.4 Customer page, till and order form show it (M, 2)
**Files:** `M/selling/customers/{goodwill-dialog.tsx (new), customer-detail.tsx:158}`, `M/selling/till/till-page.tsx:169`, `M/selling/orders/order-form.tsx:143`.
- Customer page: "Balance 426 points · 300 can be used now · 126 from 17 Dec". A web order still on its way says "after delivery".
- Till and order form offer only usable points and show the waiting ones as a hint.
- "Give goodwill credit" on the store credit card: amount, reason, and what is left of the limit. Goodwill rows show the reason.

**AC:** 1. The till cannot offer more than the usable points. 2. No waiting points: no hint. 3. Store staff see no goodwill button. 4. The dialog shows the domain's refusal.
**Verify:** `cd apps/web && npx vitest run src/modules/selling/customers src/modules/selling/till src/modules/selling/orders --maxWorkers=1` + std
**Deps:** E35.2, E35.3, E35.5.

### E35.5 Points wait until the return window ends (M, 2)
**Files:** `D/sales/loyalty.ts` (new functions; `redeem:66`), `D/sales/pos-sale.ts:193`, `M/selling/customers/points.ts` (new), `M/selling/till/data.ts` (`sell`), `M/selling/orders/data.ts:174`.
```ts
/** The day the return window starts for these points; null while the order is not fully delivered. */
export type PointStart = (e: PointEntry) => string | null;
/** Points earned and not reversed, per order reference, whose window is still open today or has not started (R8). `from` is the first day they can be used. */
export function waitingPoints(entries, customerId: string, today: string, startOf: PointStart): { ref: string; points: number; from: string | null }[]
/** balance() less waitingPoints(), never below zero. balance() itself does not change (R9). */
export function usablePoints(entries, customerId: string, today: string, startOf: PointStart): number
// redeem gains a last optional argument startOf; with it, the check is usablePoints instead of balance. SaleContext gains pointStart?: PointStart.

/** M/selling/customers/points.ts: a till reference starts on its own day; a web order on its last delivery day, once every shipment is delivered
 *  or came back; an order we do not have (old demo entries) on the entry's day. */
export function pointStartFrom(orders, shipments): PointStart
```
*Example:* window 15 days, 300 old points, 126 earned at the till on 1 Dec. A return is accepted up to 16 Dec, so the 126 can be used from **17 Dec**. On 10 Dec: balance 426, usable 300. Half comes back on 5 Dec: 63 reversed, balance 363, usable still 300.

**AC:** 1. The example is exact for 16 and 17 Dec. 2. An order paid but not delivered: its points wait, with no date. 3. Two shipments: the window starts at the second delivery. 4. Till and web both refuse waiting points. 5. Balance, expiry and the 2410 check are as before. 6. Window 0 days: usable the next day. 7. Changing the return window counts at once.
**Refuses when:** "Only 300 points can be used now; 126 more after the return window."
**Verify:** `cd packages/domain && npx vitest run src/sales src/finance/liabilities --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/selling --maxWorkers=1` + dstd + std
**Deps:** E35.1 (same `till/data.ts`).

### E35.6 Monthly sales targets (M, 2)
**Files:** `D/sales/target.ts` (new), `M/selling/targets/{data.ts,page.tsx}` (new) with a thin route, `apps/web/src/shell/nav.ts` (one line), `M/selling/reports/selling-overview.tsx`.
```ts
export const SalesTargetSchema // recordFields + place (a CHANNELS key), month "YYYY-MM", amount in rupees above zero; id = `${month}:${place}`
/** Percent of the target reached, one decimal, and what is still to sell (never below zero). Null without a target. */
export function progress(target: number | undefined, sold: number): { pct: number; left: number } | null
```
- One page: choose the month; a row per store and the website with target, sold so far, percent and still to sell. The founder types targets in place and saves once; empty removes a target. "Copy last month" fills the empty ones.
- Sold so far comes from `salesByChannel` (`aggregate.ts:44`), not a new sum.
- The Selling overview tile gains "62% of December's target".

*Example:* target 5,00,000, sold 3,10,000 → 62.0%, 1,90,000 left. Sold 5,20,000 → 104.0%, 0 left.

**AC:** 1. Both examples. 2. Credit notes lower the figure; it may be negative. 3. Only the founder sees inputs. 4. Saving twice never makes two targets for one place and month. 5. No target: no percent on the overview.
**Verify:** `cd packages/domain && npx vitest run src/sales/target --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/selling/targets src/modules/selling/reports src/shell --maxWorkers=1` + dstd + std
**Deps:** none.

### E35.7 Margin report (M, 2)
**Files:** `D/finance/margin.ts` (new), `M/money/reports/{margin.tsx (new), page.tsx}`.
```ts
export type MarginRow = { key: string; pieces: number; salesMinor: number; costMinor: number | null; marginMinor: number | null; marginPct: number | null; standardPieces: number };
/** Net sales, cost and margin in a period by style, place or month (R5, R6). `events` is costEvents(...).events, which posting also uses. */
export function marginRows(i: { invoices; notes; returns; movements; events; styles; from; to; by: "style" | "place" | "month"; place?: string }): { rows: MarginRow[]; total: MarginRow }
```
Steps: 1. Sales: invoice lines dated in the period, plus; credit note lines, minus; in paise. The style comes from `parseSkuId(skuId)`, the place from the invoice's till sale store or "Website", or from the return's location for a credit note. 2. Cost: `sale` rows with a till or web reference and `sale-return` rows of customer returns, by local day; `cogs(events, sku, qty, "co-in", day, styles)` each, returns negative. 3. Cost unknown for any row: cost and margin of that line are empty, never zero, and the total says how many lines are left out. 4. Sort by margin, lowest last.
- A new tab in Money > Reports: period, group by, place, export. Pieces costed at the standard cost are marked "at standard cost".
- Under the table: "Late landed cost and stock losses are in the P&L, not here."

*Example:* 10 tees at 1,050 (taxable 10,000), cost 320 each, one comes back: sales 9,000, cost 2,880, margin 6,120, **68.0%**.

**AC:** 1. The example is exact. 2. The total equals 4000 + 4010 - 4050 and the `cogs` and `cogs-return` journals of the same period when everything is posted. 3. A web order returned in a store counts there. 4. Goods invoiced in one month and shipped in the next split over both months, as in the books. 5. Zero sales: percent is a dash. 6. Store and customer service cannot open it.
**Verify:** `cd packages/domain && npx vitest run src/finance/margin --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money/reports --maxWorkers=1` + dstd + std
**Deps:** none.

### E35.8 E2e and gate (S, 1)
**File:** `apps/web/e2e/e35-store-sales.spec.ts` (new), clock fixed. The founder sets a target for Bandra. The store opens the till with 5,000, sells to a member for cash, takes out 350 for a courier and closes with the right count. The points show as waiting; 17 days later they can be used. Customer service gives 500 goodwill, and 600 more is refused. Finance posts new events, sees 6210 and 6010, and opens the margin report.
**Verify:** heavy ticket: `cd apps/web && pnpm e2e e2e/e35-store-sales.spec.ts e2e/selling-till.spec.ts e2e/selling-web-return.spec.ts e2e/money-posting.spec.ts e2e/money-roles.spec.ts --workers=1`. Then the epic gate.
**Deps:** all.

## 6. Order and balance
| Wave (no shared files inside a wave) | A | B | C |
|---|---|---|---|
| 1 | E35.1 (2) | E35.6 (2) | E35.7 (2) |
| 2 | E35.2 (1) | E35.3 (2) | E35.5 (2) |
| 3 | E35.4 (2) | - | - |
| 4 | - | E35.8 (1) | - |

A 5, B 5, C 4 = 14. Shared by other epics: `posting.ts` is not touched; `books.ts`, `policy.ts` and `nav.ts` are, so merge before E25+E26.

## 7. ADR candidates
- Till cash movements live on the session and post inside the till-close journal; petty expenses have their own system account 6210 and take no GST credit.
- Waiting points are worked out from the return window each time, not stored as a state. The liability is booked on the day they are earned.
- Goodwill is an expense (6010) when given, limited per customer over 30 days, with no approval path above the limit.
- Margin uses the posting cost function per movement, so it agrees with the books and not with the standard cost.

## 8. Questions for the founder
| # | Question | Default |
|---|---|---|
| FQ1 | May staff take out more than the cash above the float? | No; bring change in first |
| FQ2 | Does cash sent to the bank need a second person? | No; finance sees it on the review |
| FQ3 | Targets with or without GST? | With GST, the figure stores already see on the overview |
| FQ4 | Who sets targets? | Only you |
| FQ5 | How much goodwill per customer? | ₹1,000 in 30 days, given by customer service or you; changeable on the Policies page |
| FQ6 | Adviser: goodwill credit is an expense with no GST when given? | Yes, until confirmed |
| FQ7 | Points of a web order wait from delivery, not from payment? | Yes; the return window starts at delivery |

No default here is costly to change later. FQ6 matters only if the adviser disagrees; the past entries would then be corrected by journal.

## 9. Found while planning: posting faults that exist today (not in these stories)
Read in the code, not reproduced. All have one cause: the posting key names the order, not the event, so a second event on the same order is treated as already posted.
1. **Cost of sales of a second shipment.** `sales/shipment.ts:194` writes every shipment with the order's id; `money/posting.ts:330` skips the group when `cogs:<order>:<owner>` exists. If shipment 1 is posted before shipment 2 leaves, the cost of shipment 2 never posts.
2. **Store credit of a second partial cancel.** `orders/data.ts` (`issue(..., order.number, ...)`) and `posting.ts:291`.
3. **Points reversed by a second partial return.** `posting.ts:294`, key `points:<ref>:reverse`.

These change profit, 2400 and 2410. Suggest one fix story in E38, before E35.7, so that the margin report agrees with the books.
Also: the Membership rules page saves values that no rule reads (`customers/data.ts:81`). E35 does not change that.
