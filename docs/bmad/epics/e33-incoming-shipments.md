# Epic E33: Incoming shipments

Status: **approved by the founder 2026-12-27 with the default answers.** 11 stories, 22 points (S=1, M=2, L=3). This file is also the build spec (ADR-242).

**Goal.** See what is on its way, when it should arrive and which papers are missing. When goods or a customer's parcel are lost or damaged, record the claim, its value and the money that came back.

## 1. What we have and what is missing
| Have today (checked in the code) | Missing |
|---|---|
| An order can be marked "Shipped"; each line has a due date | What left, how much, how it travels, when it should land |
| Arrivals at the gate: vehicle, carrier, 7 paper tick boxes, packing-list paste and carton scan (`warehouse/arrival.ts`, `packing-list.ts`) | Everything before the gate. All 7 papers are asked for even on a truck within India |
| Receipts with shipped, received and damaged quantities; "Carrier claim: none, claimed, settled, written off" (`procurement/receipt.ts`) | A claim has no value, no party, no money received |
| "Shipped" on a receipt is filled with everything still on the order (`receipt-form.tsx:134`, `receipts/data.ts:126`) | A part delivery therefore looks short. The shipment knows the real number |
| Landed costs, posted and split to stock and cost of sales (E31) | Nothing: not touched here |
| Customer parcels: shipped, tried, coming back (RTO), refund as store credit with a credit note | A parcel the courier lost can never be ended, and the customer cannot be refunded |

## 2. What you will be able to do
1. Create an incoming shipment from one or more orders of a supplier, with quantities, carrier and planned dates.
2. Record when it left, landed, and cleared customs; move a planned date and see from what to what.
3. Tick the papers. Customs cannot be marked cleared without the bill of entry.
4. Open one "Expected arrivals" list: what is on its way, what is late, and what is due but not shipped.
5. Record the arrival from the shipment, with papers and shipped quantities already filled in.
6. Raise a claim for short, damaged or lost goods, with a suggested value, and record what was recovered. The money posts to the books.
7. Mark a customer's parcel as lost, refund the customer at once, and claim from the courier.

**Left out, and why**
| Left out | Why |
|---|---|
| Legs, hubs, route templates, forwarder and broker screens, carrier tracking | Too heavy for a simple console, or needs a server |
| Stock "in transit" for incoming goods, title transfer | Goods enter stock and books at receipt today. Changing that rewrites costing for a small gain |
| A list of cartons and rolls per shipment | The packing list on the arrival does this |
| File uploads of papers | Demo only. Ticks and the bill of entry number are enough |
| A receivable when a claim is raised | The money is not certain until it arrives (FQ3) |
| Claims for delay, several part payments on one claim | One payment ends a claim |
| Claims on transfers between our own places | They already end as found, claimed or written off. A recovery can be posted from the bank line to 4200 |
| Undo of "lost" when a parcel turns up later | Rare. If it comes back to us, use a stock adjustment |

## 3. Rules
| # | Rule | Source |
|---|---|---|
| R1 | One shipment has one supplier, one buying company, one currency and one delivery place. It may hold lines of several orders; an order may be split over shipments | V1 RULE-B4-01, simplified |
| R2 | Only orders that can take a delivery. Quantity on the way plus received may not pass ordered plus tolerance | V1 RULE-B4-01; our `lineMaxReceivable` |
| R3 | Steps: departed, landed, cleared, arrives. Landed and cleared exist only when the supplier's country differs from the delivery place's country | V1 RULE-B4-09, simplified |
| R4 | A planned date may not be before the step before it. A real date is never in the future and never before the step before it; steps go in order | V1 RULE-B4-09 to 11 |
| R5 | Every date change is written in the history, from and to | V1 RULE-B4-09 |
| R6 | "Arrives" gets its real date from the arrival at the gate, never typed twice | Orchestrator |
| R7 | Papers: within a country, commercial invoice, packing list and transport paper. Across a border, all seven | V1 RULE-B4-16; discovery 5.5 |
| R8 | "Cleared" is refused without the bill of entry and its number: import tax credit depends on it. Other missing papers only warn | V1 RULE-B4-16 |
| R9 | The first departure moves a goods order that is confirmed or in production to "Shipped". Work orders and part-received orders keep their status | Today's status rules |
| R10 | A shipment counts as received when each of its orders has a posted receipt from it and no arrival is waiting | Orchestrator |
| R11 | A shipment that never comes is marked lost, with a reason, only after departure and before any arrival. Its quantity is then free to ship again. A shipment that has not left can be cancelled | V1 RULE-B4-14 |
| R12 | A claim is against the carrier, insurer or courier. A claim on the supplier stays a debit note or goods return | Ours today; avoids asking twice |
| R13 | Suggested value: short plus damaged quantity × order rate after discount. For a parcel: its invoice total. The user may change it | V1 RULE-B4-14, C4-31 |
| R14 | One claim for each receipt, lost shipment or parcel, unless the earlier one was closed without money | V1 RULE-B4-14 at G2 |
| R15 | Recovered money is above zero and never above the claimed value. It ends the claim. Closing without money needs a reason and posts nothing | V1 DEC-485 |
| R16 | A claim never changes stock | V1 RULE-B4-14 |
| R17 | A parcel can be marked lost after it was shipped and before it is delivered or back with us, with a reason | V1 RULE-C4-31 |
| R18 | The refund does not wait for the claim | V1 RULE-C4-31 |

**Who may do it** (no new rights). Shipment: `po.transition` (sourcing, founder). Arrival: `receipt.post`, as today. Raise a claim on a receipt or shipment: `invoice.match`, as today. Mark a parcel lost and claim it: `shipment.update`. Refund: `salesReturn.manage`. Record money or close a claim: `money.post`.

## 4. Money
Only one new entry, on the day the money arrives, in the claimant company's book. It uses existing accounts: 1100 Bank and 4200 Penalty and claims income.

**Example A, goods short.** Singapore orders 500 kg at EUR 20; 480 kg arrive. EUR to SGD is 1.45 on every date; no tax.
| When | Entry | New? |
|---|---|---|
| Receipt | Dr 1310 13,920.00 · Cr 2100 13,920.00 | as today |
| Finance accepts the full invoice, because we owe it | Dr 2100 13,920.00 · Dr 5100 580.00 · Cr 2000 14,500.00 | as today |
| Claim raised, EUR 400 | nothing | |
| Carrier pays EUR 350 | **Dr 1100 507.50 · Cr 4200 507.50** | **new** |

The loss of 580.00 is already in 5100. After the recovery the net loss is 72.50.

**Example B, parcel lost.** One garment sold online for ₹2,100, of which ₹100 is IGST. It cost ₹700. No points used.
| When | Entry | New? |
|---|---|---|
| Shipped | Dr 2300 2,100 · Cr 4010 2,000 · Cr 2220 100, and Dr 5000 700 · Cr 1300 700 | as today |
| Lost and refunded as store credit | Dr 4050 2,000 · Dr 2220 100 · Cr 2400 2,100 (the usual credit note) | as today |
| Stock | no movement, so the ₹700 stays in 5000 as the loss | |
| Courier pays ₹1,800 | **Dr 1100 1,800 · Cr 4200 1,800** | **new** |

When the bank statement shows this money, match it to this entry. Do not post the bank line to 4200 a second time. The Claims page says so.

## 5. Stories and stubs
`STD` below means: `cd ../.. && pnpm --filter @enzi/domain lint && pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. Each verify starts at the worktree root. Thin route files, seeds and tests do not count toward the five files.

### E33.1 Shipment rules (L, 3)
**Files:** `packages/domain/src/warehouse/incoming.ts` (new), `warehouse/arrival.ts` (two optional fields).
```ts
export const IncomingShipmentSchema = z.object({
  ...recordFields,
  number,                       // ISH-000001 (SHP is taken by customer parcels)
  supplierId, companyId, currency, deliverToId,
  mode,                         // "road" | "sea" | "air"
  crossBorder: z.boolean(),     // worked out when created (R3)
  carrier: z.string(), transportNo: z.string().optional(), billOfEntryNo: z.string().optional(),
  lines,                        // { poId, poLineId, qty }[] at least one
  dates,                        // { departed: Step; landed?: Step; cleared?: Step; arrives: { planned } }   Step = { planned, actual? }
  documents,                    // the same seven booleans as an arrival
  status,                       // "open" | "lost" | "cancelled"; the rest is worked out
  history,
});
// ArrivalSchema gains shipmentId?: string and crossBorder?: boolean. Old rows stay valid.

/** Papers this trip needs: 3 within a country, all 7 across a border (R7). */
export function requiredDocuments(crossBorder: boolean): readonly DocumentKey[]
// missingDocuments(arrival) uses it when the arrival has crossBorder; without it, all seven as today.

/** Still on its way for one order line: shipped less what came through that shipment; 0 once received, lost or cancelled. */
export function onTheWay(s: IncomingShipment, poLineId: string, arrivals, receipts): number
/** What can still be put on a shipment: `offer` = ordered - cancelled - received - on the way; `max` adds the tolerance (R2). */
export function shippable(line: PoLine, shipments, arrivals, receipts): { offer: number; max: number }
export function createIncoming(input, ctx, data): Result<NewIncomingShipment>          // R1 to R4
export type IncomingState = "planned" | "on-the-way" | "landed" | "cleared" | "at-the-gate" | "received" | "lost" | "cancelled";
/** The state people read, worked out from dates, arrivals and receipts (R10). Never stored. */
export function incomingState(s, arrivals, receipts): IncomingState
/** Moves a planned date (R4, R5). Refused for a step that already has its real date. */
export function moveDate(s, step, planned: string, ctx, today): Result<Patch>
/** Records a real date. "cleared" needs the bill of entry ticked and its number (R8). */
export function recordStep(s, step: "departed" | "landed" | "cleared", on: string, ctx, today): Result<Patch>
export function setPapers(s, documents, billOfEntryNo: string | undefined, transportNo: string | undefined, ctx): Result<Patch>
/** "lost" after departure and before any arrival; "cancelled" before departure. Reason needed (R11). */
export function endIncoming(s, to: "lost" | "cancelled", reason: string, ctx, arrivals): Result<Patch>
/** One list for the warehouse: open shipments, and order quantities due with no shipment. Earliest first; `daysLate` from the planned arrival or the due date. */
export function expectedArrivals(i: { shipments; arrivals; receipts; pos; today: string }): ExpectedRow[]
// ExpectedRow = { kind: "shipment" | "not-shipped"; id; number; supplierId; deliverToId; expectedOn; daysLate; state?; missing: string[] }
```
*Examples:* a line of 400 kg with 5% tolerance, 250 on another shipment, none received: offer 150, max 170; 171 is refused. Shipment of 250, receipt of 240 through it: on the way 0 and the state is received. Planned arrival yesterday, no arrival: 1 day late.

**AC:** 1. All three examples exact. 2. Orders of another supplier, company, currency or place are refused with a sentence each. 3. Steps out of order, in the future or before the last step are refused. 4. "Cleared" without the bill of entry or its number is refused. 5. An old arrival without the new fields reads as before. 6. A lost shipment's quantity can be shipped again.
**Verify:** `cd packages/domain && npx vitest run src/warehouse --maxWorkers=1 && STD`
**Needs:** nothing.

### E33.2 Shipment list and menu (M, 2)
**Files:** web `buying/shipments/{data.ts,list.tsx}` (new), `shell/nav.ts`, `shell/links.ts`; route `/buying/shipments`, seed of 4.
- Kind `incoming-shipments`; menu line "Incoming shipments" under Buying. Repository like `warehouse/arrivals/data.ts`.
- List: number, supplier, orders, how, planned arrival, state, missing papers. Chips: On the way, Late, At the gate, Received, All.
- Seed on orders already "Shipped" (such as PO-IN-000213 and PO-SG-000003) and one planned. No totals, numbers or statuses of existing seeds change.

**AC:** 1. Chip counts match the rows. 2. Designer, quality, finance and auditor see the list without buttons. 3. Existing arrival and order seed tests pass unchanged.
**Verify:** `cd apps/web && npx vitest run src/modules/buying/shipments src/modules/warehouse/arrivals src/shell --maxWorkers=1 && STD`
**Needs:** .1.

### E33.3 Shipment form and page (M, 2)
**Files:** `buying/shipments/{form.tsx,detail.tsx,data.ts}`, `buying/purchase-orders/po-detail.tsx` (link and "Plan a shipment"); routes `new`, `view`.
```ts
/** Records the departure, then moves orders to "Shipped" (R9). Re-reads everything in one queue; an order that cannot move is left and named in the toast. */
export function departIncoming(id: string, on: string, ctx: Ctx, today: string): Promise<Result<IncomingShipment> & { notMoved: string[] }>
```
- Form: choose the supplier, tick order lines (quantity filled with `offer`), carrier, how, planned dates. `?po=` starts from one order.
- Page: dates with real dates beside them, papers, lines with shipped, received and still coming, history, "Mark lost", "Cancel".

**AC:** 1. Two orders of one supplier on one shipment. 2. A double click saves once. 3. A confirmed order becomes Shipped once; a part-received or work order keeps its status. 4. Every refusal shows its sentence and writes nothing. 5. Once goods of the shipment stand at the gate, its planned arrival date can no longer be moved (checked in `data.ts` with fresh arrivals; `moveDate` cannot know it). Papers can still be completed.
**Verify:** `cd apps/web && npx vitest run src/modules/buying/shipments src/modules/buying/purchase-orders --maxWorkers=1 && STD`
**Needs:** .2.

### E33.4 Arrival and receipt from a shipment (M, 2)
**Files:** `warehouse/arrivals/arrival-form.tsx`, `buying/receipts/receipt-form.tsx`, `buying/receipts/data.ts`, `buying/shipments/detail.tsx`; `warehouse/incoming.ts` (one function).
```ts
/** What a receipt from this arrival should expect per order line: the quantity still on the way; undefined without a shipment (then as today). */
export function expectedFrom(arrival: Pick<Arrival, "poId" | "shipmentId">, s: IncomingShipment | undefined, arrivals, receipts): Map<string, number> | undefined
```
- "Record arrival" on the shipment, one button per order: carrier, transport number, bill of entry and papers come filled in; vehicle and cartons are typed.
- "Shipped" on the receipt starts from `expectedFrom` in the form and in the handheld Finish step (`receipts/data.ts:126`), not from everything left on the order.
- The claim card (E33.7) is shown on a lost shipment.

*Example:* 1,000 m ordered, 400 shipped, 390 received: short 10, not 610.

**AC:** 1. The example, in the form and on the handheld. 2. An arrival without a shipment works exactly as today. 3. After the receipt the shipment reads Received. 4. A second truck for the rest can still be recorded.
**Verify:** `cd apps/web && npx vitest run src/modules/warehouse src/modules/buying/receipts src/modules/buying/shipments src/modules/handheld/receive-goods --maxWorkers=1 && STD`
**Needs:** .3, .7, .8.

### E33.5 Expected arrivals and reminders (M, 2)
**Files:** web `warehouse/expected/expected-page.tsx` (new), `attention/{warehouse-items.ts,engine.ts,use-attention.ts}`, `shell/nav.ts`; one kind each in `domain/activity.ts` and `needs-attention.tsx`; route.
- Warehouse > Expected arrivals: `expectedArrivals` with place filter and CSV export. Rows open the shipment or the order.
- This story also adds the menu lines "Expected arrivals" and Money > "Claims".
- Needs attention: one item per late shipment for the owner of its order; one per landed shipment with papers missing.
- "Claim from the carrier" goes away once a claim exists (or an old claim status is set).

**AC:** 1. A late shipment shows once and goes when the arrival is recorded. 2. An order fully on its way is not also shown as "not shipped". 3. The claim item goes when a claim is raised and stays gone if that claim is closed without money: closing is a decision. 4. A shipment due today is not late.
**Verify:** `cd apps/web && npx vitest run src/modules/attention src/modules/warehouse src/shell --maxWorkers=1 && STD`
**Needs:** .2, .7.

### E33.6 Claim rules and posting (M, 2)
**Files:** `packages/domain/src/finance/claim.ts` (new).
```ts
export const ClaimSchema = z.object({
  ...recordFields, number,      // CLM-000001
  source,                       // { type: "receipt" | "incoming-shipment" | "parcel"; id }
  companyId, against: z.string(), about: z.string(),
  currency, value,              // major units, at most 2 decimals, above zero
  status,                       // "open" | "recovered" | "closed"
  recovered: z.object({ amount, on, ref: z.string().optional() }).optional(),
  closeReason: z.string().optional(), history,
});
/** Quantity × order rate after discount, rounded to 2 decimals per line. Short and damaged for a receipt, everything for a lost shipment (R13). */
export function goodsClaimValue(lines: { poLineId: string; qty: number }[], pos): number
export function raiseClaim(input, ctx, all): Result<NewClaim>                         // R12 to R14; right depends on the source
export function recoverClaim(c, i: { amount: number; on: string; ref?: string }, ctx, today): Result<Patch>  // R15; not in the future, not before the claim was raised
export function closeClaim(c, reason: string, ctx): Result<Patch>
/** Dr 1100 / Cr 4200 in the claimant's book at the rate of the day the money came; the bank line keeps the foreign amount. Key claim-recovery:<id>. Refuses without a rate. Pattern: `postRefund`, vendor-credit.ts:110. */
export function postClaimRecovery(a: { claim: Claim; rates; books }): PostResult
```
**AC:** 1. Both money examples to the cent. 2. More than the claimed value, zero, or a future date is refused. 3. A second claim is refused while one is open or recovered, allowed after one was closed. 4. An open or closed claim has no journal. 5. A missing rate gives "Add the EUR→SGD rate for …".
**Verify:** `cd packages/domain && npx vitest run src/finance --maxWorkers=1 && STD`
**Needs:** nothing.

### E33.7 Claims page and posting (L, 3)
**Files:** web `money/claims/{data.ts,list.tsx,claim-card.tsx}` (new), `money/posting.ts`; route `/money/claims`.
- List: number, against, source link, value, recovered, age, status; chips Open, Recovered, Closed; export; totals per currency, never added across currencies.
- `ClaimCard({ source, suggestion })`: raise, record money, close. Used by the receipt, shipment and parcel pages.
- `posting.ts` adds source `claim-recovery`, dated on the day the money came, with a link back.

**AC:** 1. One journal per recovery, also after posting twice. 2. A closed period gives an exception with its reason, as for other sources. 3. Finance and founder see the money buttons; others do not. 4. The note about matching the bank line shows after recovery.
**Verify:** `cd apps/web && npx vitest run src/modules/money/claims src/modules/money/posting --maxWorkers=1 && STD`
**Needs:** .6.

### E33.8 Claim from a receipt or a parcel (S, 1)
**Files:** `buying/receipts/{receipt-detail.tsx,data.ts}`, `procurement/receipt.ts`, `selling/shipments/shipment-detail.tsx`.
- The claim card replaces the four-step claim status on a receipt that is short or damaged, and shows on a lost parcel with its invoice total.
- `setClaim`, `canSetClaim`, `NEXT_CLAIMS` and `useSetClaim` go; their tests move to the new rules. The `claim` field stays readable on old rows. No seeded receipt has one.

**AC:** 1. Receipt GRN-000018 (303 shipped, 300 good, 1 damaged) suggests 3 pieces at the order rate. 2. An old "claimed" row shows its text and can still get a claim with a value. 3. No claim card when nothing is short or damaged.
**Verify:** `cd packages/domain && npx vitest run src/procurement src/stock --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/buying/receipts src/modules/selling/shipments src/modules/handheld --maxWorkers=1 && STD`
**Needs:** .7, .9, .10.

### E33.9 Lost parcel rules (M, 2)
**Files:** `sales/shipment.ts`, `sales/customer-return.ts`, `policy.ts` (one row); label lines in web `shipments-list.tsx`, `returns-list.tsx`.
```ts
// SHIPMENT_STATUSES gains "lost"; RETURN_TYPES gains "lost".
// policy "selling.lostAfterDays": "Parcel may be lost after (days without news)", default 10, min 1, max 60
/** From shipped, out for delivery, undelivered or coming back. The reason is required (R17). No movement, no message. */
export function markLost(s: Shipment, reason: string, ctx: OrderCtx): ShipmentStep
/** The return behind a lost parcel's refund: type "lost", status "inspected" at once, no stock movement. `refund` then works unchanged, like an RTO. */
export function startLost(order: ReturnOrder, i: { id: string; lines: readonly ReturnLine[] }): Step<{ ret: CustomerReturn } & OrderPatch>
/** Days since the last history entry of a parcel still under way; undefined for the other states. */
export function daysWithoutNews(s: Shipment, today: string): number | undefined
```
**AC:** 1. Refused for a parcel not yet shipped, delivered or back with us. 2. The refund gives the same store credit, credit note lines and points as an RTO of the same lines. 3. No stock movement is ever written. 4. The pieces cannot be returned a second time.
**Verify:** `cd packages/domain && npx vitest run src/sales src/policy --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/selling src/data/policies --maxWorkers=1 && STD`
**Needs:** nothing.

### E33.10 Lost parcel screens (M, 2)
**Files:** `selling/customer-returns/{actions.ts,return-detail.tsx}`, `selling/shipments/shipment-detail.tsx`, `attention/selling-items.ts`; one kind each in `domain/activity.ts` and `needs-attention.tsx`.
- "Mark as lost" with a reason. One queued step saves the return and the parcel, like `rto()` in `actions.ts`, then links to the return where support refunds.
- The return page says "Lost by the courier, nothing comes back" and offers the refund, then the usual exchange for a new order.
- Needs attention: "No news for 12 days: ask the courier" for support, from the policy's day on. It goes when news is recorded or the parcel is marked lost.

**AC:** 1. A double click makes one return. 2. Refund works before and without any claim. 3. Books match example B, with 5000 unchanged by the loss. 4. Changing the policy changes the reminder at once.
**Verify:** `cd apps/web && npx vitest run src/modules/selling src/modules/attention src/modules/money/posting --maxWorkers=1 && STD`
**Needs:** .9.

### E33.11 E2e and gate (S, 1)
**Files:** `apps/web/e2e/e33-incoming-shipments.spec.ts` (new). Dates pinned as in `e2e/money-stock-ic.spec.ts`.
One run: sourcing plans a shipment across a border; "cleared" is refused, then works with the bill of entry; it is on Expected arrivals; the warehouse records the arrival and receives short; finance raises the claim, records the money and posts; the journal is Dr 1100 / Cr 4200. Then support marks a parcel lost and refunds it.
**Verify:** `cd apps/web && pnpm build && pnpm e2e e33-incoming-shipments stock-levels-receipts warehouse-inbound selling-web-return --workers=1`, then the epic gate.
**Needs:** all.

## 6. Order
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | .1 (3) | .6 (2) | .9 (2) |
| 2 | .2 (2) | .7 (3) | .10 (2) |
| 3 | .3 (2) | .8 (1) | .5 (2) |
| 4 | .4 (2) | | |
| 5 | | | .11 (1) |
| Points | 9 | 6 | 7 |

No two stories of one wave share a file. A holds the shipment files in order, so its queue is longer. About 10 to 20 focused edge tests per story; the money stories need them most.

## 7. ADR candidates
1. Incoming goods stay out of stock and books until receipt; a shipment is a plan with dates, not a stock place.
2. A claim is recognised when the money arrives (Dr 1100 / Cr 4200), not when raised. It replaces the claim status on receipts.
3. A lost parcel is refunded through a return of type "lost" that never moves stock; its cost stays in cost of sales.
4. The papers asked for depend on crossing a border; only the bill of entry blocks a step.

## 8. Questions for the founder (the default is used unless you say otherwise)
| # | Question | Default |
|---|---|---|
| FQ1 | Can one shipment hold several orders of the same supplier? | Yes, with one company, currency and delivery place |
| FQ2 | Which missing papers must stop work? | Only the bill of entry stops "cleared". The others warn |
| FQ3 | **Ask the accountant.** When does a claim count as income? | When the money arrives |
| FQ4 | **Ask the accountant.** For goods or parcels lost, must GST credit already taken be given back, and may the credit note reduce the output GST? | The credit note reduces output GST as for any refund. Nothing is given back automatically |
| FQ5 | What do we claim from the courier for a lost parcel? | The amount on the customer's invoice; it can be changed. The courier's contract may allow less |
| FQ6 | What does the customer get for a lost parcel? | A full refund as store credit at once, usable for a new order |
| FQ7 | After how many days without news is a parcel possibly lost? | 10, changeable on the Policies page. It is V1's figure, not your confirmed one |

A wrong default is costly for **FQ4** (tax) and **FQ3** (reported income).
