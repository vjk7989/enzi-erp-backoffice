# Epic E34: Buying and making top-up

Status: **approved by the founder 2026-12-27 with the default answers.** 8 stories, 14 points (S=1, M=2, L=3). This file is also the build spec (ADR-242).

**Goal.** Order at least what the supplier sells, know why an order changed, know the factory's new finish date, see how much fabric each roll wasted, and bring leftover material home.

## 1. What we have and what is missing
| Have today (checked in the code) | Missing |
|---|---|
| Price lists with "From quantity" (a price step) and lead days (`procurement/price-list.ts`) | The smallest quantity a supplier sells. Suggested buys can propose less than that |
| Changing a sent order saves a revision with old and new rate, quantity and discount (`amendOrder`, `purchase-order.ts:482`). Cancelling and being late already ask why | No reason for a change. A moved due date leaves no trace of the old date |
| Production plan with a date per stage, late days and late reasons (`production/order.ts:374-415`) | No new date. An order stays "late" with nothing to look forward to |
| Close-out: used and left per material against plan; cost moves to the garments (`close-out.ts`) | No waste, nothing per roll |
| Leftover stays in stock at the factory. Only a write-off brings material back | No list of it, and no way home after a normal close-out |

**A fault this epic fixes.** An order whose fabric was issued by roll cannot be closed or written off. The material reaches the factory with its roll number (`work-order.ts:39-40`), but close-out and write-off take it out without one (`close-out.ts:109`, `write-off.ts:59-63`). The ledger keeps rolls apart (`ledger.ts:89` `keyOf`), so it refuses with "Not enough stock". Found by reading the code, not by running it; the first test of E34.5 must show it. The demo data issues no rolls, which is why nobody met it.

## 2. What you will be able to do
1. Enter the smallest order a supplier accepts. Suggested buys rise to it and say so; the order form warns below it.
2. Say why whenever a sent order is changed, and see each reason beside the old and new values, dates included.
3. Record a new finish date for production, with a reason. The first date stays for the scorecard.
4. Close an order roll by roll: used, wasted and left, with fabric per piece against the tech pack.
5. See all our material left at factories and bring it back to a warehouse.

**Left out, and why**
| Left out | Why |
|---|---|
| Rounding up to whole packs or full rolls | Not asked. The quantity can be typed (FQ2) |
| Smallest order on quotes | The price list is what buying uses |
| Supplier confirming a change again; full copy of every revision | Needs a supplier portal; old and new values are enough |
| Moving every stage date with the finish date | Late stages already show; one new finish date is what people plan with |
| A separate loss entry for normal cutting waste | Normal waste is part of the cost of the garments, as today (FQ4) |
| Waste while production runs; pieces per roll | Factories report at the end, and pieces are not counted by roll |
| Selling or giving leftover to the factory | You have not decided this (V1 question 4.3). Bringing it back covers the need |
| Bringing material back from another country | That is an import. It needs customs papers and a change of owner |

## 3. Rules
| # | Rule | Source |
|---|---|---|
| R1 | The smallest order is kept on the price list row, in the material's unit. If several rows are in force, the largest counts. It is separate from "From quantity" | V1 RULE-B1-03 |
| R2 | A suggestion below it is raised to it. The rate is then read for the raised quantity | Review 4, B1-03 |
| R3 | Buying less is allowed, with a warning; a suggested quantity changed by hand needs its reason, as today | Orchestrator: suppliers make exceptions |
| R4 | Changing an order after it left draft needs a reason from a list; "Other" needs a note. Drafts need none | V1 RULE-B1-18 |
| R5 | A changed due date is recorded like a changed rate or quantity. It alone never sends an order back for approval | V1 RULE-B1-18; approval rule unchanged |
| R6 | A new finish date needs a reason, is not before today, not the same as the date in force, and at most 365 days after the first one | V1 RULE-B3-14 |
| R7 | The date in force decides "late" for ex-factory and its reminder. The scorecard keeps the first date | V1 RULE-B3-14 |
| R8 | For each roll and for loose material: used + wasted + left = what is there. Wasted is part of what is consumed | V1 RULE-B3-10 |
| R9 | Fabric per piece = used ÷ good pieces received, 3 decimals, beside the tech pack's figure. Information only | V1 RULE-B3-10 |
| R10 | Used plus wasted leaves stock and becomes the cost of the garments. Same accounts and amount as today | ADR-047; `postCapitalisation` |
| R11 | Material still held for an open order cannot be brought back | V1 RULE-B3-26, stricter |
| R12 | Brought-back material keeps its roll and owner, and is ready at once, as after a write-off (FQ5) | `write-off.ts:56-64` |
| R13 | Only to our own warehouse, store or office in the factory's country | Orchestrator: customs |

**Who may do it** (no new rights). Price list: `priceList.manage`. Order change: `po.raise`, prices still founder only. New date, close-out and bringing back: `production.manage` (sourcing, founder).

## 4. Money
Nothing new posts. One example, to show that the books do not change.

400 m issued at an average of ₹312: roll 1 has 250 m, roll 2 has 150 m. 300 good pieces came in. The tech pack says 1.30 m per piece, so 390 m was planned.
| | Used | Wasted | Left | Total |
|---|---|---|---|---|
| Roll 1 | 240 | 5 | 5 | 250 |
| Roll 2 | 142 | 3 | 5 | 150 |
| **Both** | **382** | **8** | **10** | **400** |

- Per piece: 382 ÷ 300 = **1.273 m** against 1.30. Waste: 8 ÷ 390 = **2.1%**. Against plan: 390 of 390, 0%.
- Closing: **Dr 1300 121,680 · Cr 1310 121,680** (390 × 312), the entry the app makes today for 390 m consumed.
- Bringing 10 m back: no entry. Its 3,120 stays in 1310; only the place changes.

## 5. Stories and stubs
`STD` below means: `cd ../.. && pnpm --filter @enzi/domain lint && pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Each verify starts at the worktree root. Thin route files, seeds and tests do not count toward the five files.

### E34.1 Smallest order quantity (M, 2)
**Files:** `procurement/price-list.ts`, `procurement/suggested-buy.ts`, web `buying/price-lists/{price-list-form.tsx,price-list-detail.tsx}`.
```ts
// PriceListSchema gains moq?: number (above zero). Old rows stay valid.
/** The smallest quantity this supplier sells of this material on `date`: the largest among the rows in force; undefined when none has one (R1). */
export function supplierMoq(lists: readonly PriceListEntry[], supplierId: string, materialId: string, date: string): number | undefined
// suggestBuys: need -> whole unit as today -> supplier -> max(need, moq) -> rate at the raised quantity.
// SuggestedBuy gains moq?: number. `why` ends with "Raised from 320 to the supplier's smallest order of 500 m."
```
*Example:* position 180, maximum 500, need 320. Smallest order 500 gives 500; 300 leaves 320; none leaves 320.
- One seed row gets a smallest order, on a material whose suggested quantity no test or e2e checks.

**AC:** 1. The example's three cases. 2. The raise can reach a cheaper price step, and the rate shows it. 3. An expired or future row does not count. 4. No supplier, no raise. 5. Existing suggestion tests pass unchanged.
**Verify:** `cd packages/domain && npx vitest run src/procurement --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/buying/price-lists src/modules/buying/suggested-buys --maxWorkers=1 && STD`
**Needs:** nothing.

### E34.2 Smallest order on screens (S, 1)
**Files:** `buying/suggested-buys/suggested-buys.tsx`, `procurement/suggested-po.ts`, `buying/purchase-orders/po-form.tsx`.
- Suggested buys: when another supplier is picked or a smaller quantity typed, show "Below the supplier's smallest order of 500 m". The draft order's note gets the same sentence.
- Order form: the same hint under the quantity with a button "Order 500". Shown only when the line uses the material's own unit and it is a goods order. Saving is never blocked.

**AC:** 1. The hint follows the supplier now chosen. 2. The button fills the quantity, and the rate only when it was empty, as today. 3. No hint in another unit.
**Verify:** `cd packages/domain && npx vitest run src/procurement/suggested --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/buying/suggested-buys src/modules/buying/purchase-orders --maxWorkers=1 && STD`
**Needs:** .1.

### E34.3 A reason on every order change (M, 2)
**Files:** `procurement/purchase-order.ts`, `buying/purchase-orders/{po-form.tsx,po-detail.tsx}`; e2e specs that change a sent order (`price-lock`, `approvals`, `wave-g-buying`: check which do).
```ts
export const CHANGE_REASONS = ["supplier-asked", "need-changed", "price-agreed", "date-moved", "correction", "other"] as const;   // + labels
/** Why the change cannot be saved: no reason, or "Other" without a note. Same shape as `cancelProblem`. */
export function changeProblem(why: { reason?: ChangeReason; note?: string } | undefined): string | null
// AmendmentSchema gains reason? and note?. amendOrder also records "Line 1 due date" when it changes.
/**
 * The only way the app saves an edit. A draft goes straight to amendOrder. Otherwise it throws changeProblem's sentence,
 * calls amendOrder, then writes the reason on this revision's amendments and in the history line.
 */
export function changeOrder(po, edited, why, user, at, rules, kindOf?, overBudget?): PurchaseOrder
```
- `changeOrder` wraps `amendOrder`, so its 47 calls in existing tests stay as they are.
- Form: "Why is it changing?" above Save, only after draft. Order page: reason beside each change.
- When the order goes back for approval, the approver sees the reason in the history.

*Example:* due date 12 Dec to 20 Dec, supplier asked, gives revision 1, "Line 1 due date: 2026-12-12 to 2026-12-20, Supplier asked", and no new approval.

**AC:** 1. The example. 2. No reason, or Other without a note, writes nothing. 3. A draft asks for nothing. 4. Same approval outcome as before for the same amounts. 5. A change of notes or terms only keeps its reason in the history.
**Verify:** `cd packages/domain && npx vitest run src/procurement --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/approvals --maxWorkers=1 && STD`
**Needs:** .2 (same form).

### E34.4 New finish date for production (M, 2)
**Files:** `production/order.ts`, web `making/production-orders/{data.ts,detail.tsx,list.tsx}`, `attention/making-items.ts`.
```ts
// ProductionOrderSchema gains revisions?: { exFactory, from, reason, note?, by, at }[], oldest first. plan.exFactory never changes.
/** The finish date in force: the last revision, else the plan. */
export const exFactoryNow = (o: Pick<ProductionOrder, "plan" | "revisions">): string
/** Records a new finish date with a late reason (R6). Refused on a closed order. */
export function reviseFinish(o, i: { exFactory: string; reason: LateReason["reason"]; note?: string }, ctx, today): Result<Pick<ProductionOrder, "revisions" | "history">>
// lateStages uses exFactoryNow for "exFactory" only; other stages stay on the plan. scorecard.ts is not touched.
```
- The page shows "28 Dec, now 6 Jan: Material delay" and a "New finish date" button. The list shows the date in force.
- The order's own due date does not move by itself. The page links to the order to change it there.

*Example:* plan 28 Dec, revised to 6 Jan. On 2 Jan ex-factory is not late; on 7 Jan it is 1 day late. Packed on 5 Jan is still late on the scorecard, by 8 days.

**AC:** 1. The example. 2. Yesterday, the same date, 366 days after the plan, and a missing reason are refused; 365 is taken. 3. Orders without revisions behave as before. 4. The reminder's text names the new date.
**Verify:** `cd packages/domain && npx vitest run src/production --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/making src/modules/attention --maxWorkers=1 && STD`
**Needs:** nothing.

### E34.5 Close and write off by roll (L, 3)
**Files:** `production/close-out.ts`, `production/write-off.ts`, `production/order.ts` (saved rows), web `making/production-orders/data.ts`, `making/wip/data.ts`.
```ts
// closeOut.rows gain lotId? and wasted?; closeOut gains pieces?. Old closed orders stay valid; `consumed` still means used + wasted.
export type FactoryStock = { materialId: string; lotId?: string; qty: number };        // ready, at the factory, our owner
/** What this order can draw on: its issued rolls in the order they were issued, then loose material. Never more than is there now. */
export function orderStock(po: Pick<PurchaseOrder, "issues">, stock: readonly FactoryStock[], materialId: string): FactoryStock[]
/** Takes `qty` from those rows in order; undefined when they do not hold it. Fills the defaults and the write-off. */
export function takeFrom(rows: readonly FactoryStock[], qty: number): FactoryStock[] | undefined
/** closeOut: rows are now { materialId, lotId?, consumed, wasted? }. Each is checked against its own roll, and one movement per roll carries lotId. */
/** Fabric per piece and waste (R9). perPiece is undefined with no pieces, wastePct with nothing consumed. */
export function materialUse(rows, materialId: string, pieces: number): { used: number; wasted: number; perPiece?: number; wastePct?: number }
```
Steps in `closeOut`: 1. today's checks. 2. wasted is 0 or more and at most consumed. 3. the same material and roll only once. 4. consumed at most what that roll holds. 5. every ENZI material has at least one row. 6. movements with the roll number.
- `onHandAtFactory` becomes a list of `FactoryStock`. Existing close-out and write-off tests change only how they pass it; no assertion changes.
- The write-off keeps its screen (one figure per material) and uses `takeFrom` first for what comes back, then for what is written off.

**AC:** 1. First a failing test: an order issued by roll closes, and another is written off, through the real ledger check. 2. The worked example exact: movements 245 and 145 m, 10 m left on the right rolls. 3. Capitalisation is the same journal as for one row of 390 m. 4. Orders without rolls give the same movements as before. 5. A roll shared by two orders is never overdrawn.
**Verify:** `cd packages/domain && npx vitest run src/production src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/making src/modules/money/posting --maxWorkers=1 && STD`
**Needs:** .4 (same files).

### E34.6 Close-out screen by roll (S, 1)
**File:** `making/production-orders/close-out.tsx`.
- One row per roll, then loose material: there, used, wasted, left (worked out). Under each material: used per piece against the tech pack, waste %.
- Filled in from plan as today, with waste 0. A closed order shows what was saved; old ones show no waste.

**AC:** 1. The worked example on screen. 2. Without rolls it looks as today plus one waste column. 3. Left can never be typed. 4. A refusal names the roll.
**Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders --maxWorkers=1 && STD`
**Needs:** .5.

### E34.7 Leftover at factories (M, 2)
**Files:** `production/leftover.ts` (new), `stock/roll.ts`, web `making/leftovers/{data.ts,page.tsx}` (new), `shell/nav.ts`; route.
```ts
export type LeftoverRow = { factoryId: string; locationId: string; materialId: string; lotId?: string; ownerId: string; onHand: number; held: number; free: number };
/**
 * Ready material at each factory. `held` is what its open orders were issued, at most what is there; `free` is the rest (R11).
 * Open: its production order is not closed, or it has none and the work order is not received, closed or cancelled.
 */
export function leftovers(i: { movements; suppliers; pos; productionOrders }): LeftoverRow[]
/** Transfer out at the factory and in, ready, at our place; refType "leftover-return" (R12, R13). */
export function bringBack(row: LeftoverRow, i: { qty: number; toLocationId: string; note?: string }, ctx, places): Result<NewMovement[]>
// roll.ts: rollRows looks for a roll at the place of its last leftover return, else at the receipt's place. Today it would read "Used up".
```
- Making > "Leftover at factories": factory and material filters, export, "Bring back" with quantity and place. Re-read in one queue before writing.
- A roll that comes back can be issued again.

*Example:* 60 m there, 50 m of it issued to an open order: 10 free; 11 is refused with "Only 10 m is free; the rest is for PO-…".

**AC:** 1. The example. 2. The roll shows its new place and length, and can be issued again. 3. A place in another country is not offered and is refused. 4. Nothing posts, and stock value is unchanged. 5. A double click moves it once.
**Verify:** `cd packages/domain && npx vitest run src/production/leftover src/stock --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/making/leftovers src/modules/stock/rolls src/shell --maxWorkers=1 && STD`
**Needs:** nothing.

### E34.8 E2e and gate (S, 1)
**Files:** `apps/web/e2e/e34-buying-making-topup.spec.ts` (new). Dates pinned as in `e2e/money-stock-ic.spec.ts`.
One run: a suggestion rises to the smallest order; a sent order's date changes with a reason; fabric is received in two rolls and issued to a factory; the finish date moves; the order is closed with waste per roll; the leftover comes back and the roll shows it.
**Verify:** `cd apps/web && pnpm build && pnpm e2e e34-buying-making-topup e11-suggested-buys price-lock approvals wave-g-buying e17-e18-production e19-wip-cost-sheet --workers=1`, then the epic gate.
**Needs:** all.

## 6. Order
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | .1 (2) | .4 (2) | .7 (2) |
| 2 | .2 (1) | .5 (3) | |
| 3 | .3 (2) | .6 (1) | |
| 4 | | | .8 (1) |
| Points | 5 | 6 | 3 |

No two stories of one wave share a file. A holds the order form and B the production files, so neither is split. With two developers, A also takes .7 and .8 (8 against 6).

**With E33:** both epics touch `shell/nav.ts`, `po-detail.tsx`, `attention/` and `money` tests. Build E34 first or after, not side by side. E34 first is better: it is smaller and fixes the close-out fault.

## 7. ADR candidates
1. The smallest order lives on the price list, raises suggestions and only warns on orders.
2. The first ex-factory date is never overwritten; revisions drive "late", the scorecard keeps the first date.
3. Close-out and write-off work per roll. Normal waste stays in the cost of the garments.
4. Leftover comes back by direct movement, ready at once, only within the country.

## 8. Questions for the founder (the default is used unless you say otherwise)
| # | Question | Default |
|---|---|---|
| FQ1 | May someone order less than the supplier's smallest quantity? | Yes, with a warning |
| FQ2 | Round up to whole packs or rolls too? | No |
| FQ3 | If the order's due date is moved, is the supplier's on-time score measured on the new date? | Yes, as today; the old date and reason stay visible |
| FQ4 | **Ask the accountant.** Is cutting waste part of the garment's cost? | Yes, all of it, as today. Unusual waste would need a loss entry |
| FQ5 | Must leftover fabric be inspected when it comes back? | No, it is ready at once, as after a write-off |
| FQ6 | What happens to leftover at a factory (V1 question 4.3)? | It stays ours at the factory until someone brings it back |

A wrong default is costly for **FQ4** (profit and stock value) and, less so, **FQ5** (bad fabric used again).
