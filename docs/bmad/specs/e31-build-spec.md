# E31 build spec: algorithms and function stubs

For the Sonnet developers and the Opus test writer. AC, files and verify commands are in `docs/bmad/epics/e31-stock-money-fixes.md`; **this file says which logic to use.** Where they differ, this file wins.

**How to use it**
1. Find your story. Create each function with the signature and the comment given here first, then fill it in.
2. Do not invent a rule. If a case is not covered, stop and ask the orchestrator in your report.
3. Smallest change that meets the AC. No new options, no new dependency.
4. Reuse: `allocateUnits`, `convertUnits`, `cogs`, `averageCosts`, `stateChange`, `validateMovementBatch`, `balances`, `onHand`, `can`, `historyEntry`.
5. Money is whole minor units (paise, cents). Quantities have at most 3 decimals; use `round3`. Never compare floats without rounding.
6. Refusals are plain sentences returned as `{ ok: false, error }` or `{ refusal }`. Follow the style of the file you are in.

Rule sources are in brackets: V1 = ENZI-ERP-V1.

---

## E31.1 Send a goods return
`packages/domain/src/stock/ledger.ts`
```ts
// Add "supplier-return" at the END of MOVEMENT_KINDS. It must not go below zero (not in EXEMPT).
/** Stock leaving for the supplier. `qty` is positive; the row is written negative, from the exact state, bin and roll given. */
export function supplierReturnOut(i: Common & { qty: number; state: "ready" | "held" | "rejected" }): NewMovement
```
`packages/domain/src/procurement/return-note.ts`
```ts
// RETURN_STATUSES becomes ["raised", "sent", "acknowledged", "settled"].
// ReturnNoteSchema gains: sent: z.object({ on: isoDate, locationId: z.string().min(1) }).optional()

/** One stock row that may leave: one SKU, state, bin and roll at one place. */
export type SendRow = { skuId: string; state: "ready" | "held" | "rejected"; binId?: string; lotId?: string | null; have: number; qty: number };

/** Rows the user can pick from, prefilled up to the quantity raised.
 *  Order: rejected, held, ready; then no bin before a bin; then SKU, bin, roll by name.
 *  Fill each note line in turn: take min(still needed, have) from each row. */
export function sendRows(note, skuIdsByLine: readonly (readonly string[])[], ledger, locationId: string, ownerId: string): SendRow[]

/** Checks and builds the send. Writes nothing. */
export function sendReturn(note, rows: readonly SendRow[], i: { ownerId: string; locationId: string; skuIdsByLine }, ctx: Ctx):
  Result<{ patch: Pick<ReturnNote, "status" | "lines" | "sent" | "history">; movements: NewMovement[] }>
```
**`sendReturn`, in this order**
1. No `return.raise` right: refuse.
2. Type is not `goods-return`, or status is not `raised`: refuse.
3. A line has no `materialId`: refuse, naming the line.
4. Any row with `qty < 0`, not finite, or above `have`: refuse. Drop rows with 0.
5. Per line, `sentQty` = sum of the rows of its SKUs. Above the raised quantity: refuse. All lines zero: refuse.
6. `lines` = the raised lines with `qty = sentQty`, without lines at zero. Rates and tax do not change.
7. History: "… sent GRT-000003 back to the supplier." If short, add "40 raised, 35 sent."
8. One `supplierReturnOut` per row, `refType: "return-note"`, `refId: note.id`, `at: ctx.at`.

If two note lines share a SKU, fill the first line first.

`acknowledgeReturn`: a goods return needs `sent`; other types still go from `raised`. Pass `type` in.

`apps/web/src/modules/buying/returns/data.ts`: `sendReturnNow(noteId, rows, locationId, ctx)`
- One queue, like `recordSupplierCreditNow`. Read the note and ledger fresh.
- Owner = the order's company. If the goods were cleared to ENZI India on a Singapore order, there is no `co-sg` stock: refuse with "These goods were cleared to ENZI India, so they cannot go back on this order."
- **Half-saved send:** if the ledger already has `supplier-return` rows with this `refId`, do not write movements. Rebuild the sent quantities from those rows and only update the note.
- Otherwise append all movements in one batch, then update the note.

*V1: RULE-B2-29. We also allow held and ready stock.*

## E31.2 Send dialog
- Opens from "Mark as sent". Place defaults to the receipt's place, else the first place that has any of the stock.
- Table: item, size, state, bin, roll, have, send. Prefill from `sendRows`. Changing the place reloads the rows.
- Under the table: "35 of 40 raised". Show the refusal sentence in the dialog; keep it open.
- No stock at this place: "There is no stock of these goods here. Choose another place." Disable the button.

## E31.3 Post a sent return
`postDebitNote` gains optional `costMinor?: Record<string, number>` (inventory account → cost in book currency). Give it only for a goods return that has `sent`.

**Sent goods return**
```
date   = note.sent.on
credit = book value of the note total (goods + tax) at the note-date rule used today
tax    = the tax part of credit (allocateUnits, as today)
cost   = sum over supplier-return movements of cogs(events, skuId, qty, company, date)
Dr payable     credit
  Cr 1400      tax
  Cr inventory cost
  5100         credit - tax - cost      (positive: Cr 5100; negative: Dr 5100; zero: no line)
```
- Payable, 1250 and 2500 legs are as in the current code. Memo: "GRT-000003 sent".
- Cost comes from the movements (`refType "return-note"`, `refId` = note id), not from the note lines.
- Any SKU without a cost: `{ refusal }` naming it. Never fall back to the order rate.
- `posting.ts`: a goods return posts when `sent` exists (statuses sent, acknowledged, settled). Without `sent` it follows today's rule and amounts. Source key stays `debit-note:<id>`.

*Example.* Raised 10 at ₹105 with 5% tax; average ₹110. Credit 1,102.50. Dr 2500 1,102.50; Cr 1400 52.50; Cr 1300 1,100.00; Dr 5100 50.00.

*Bigcapital credits inventory at the credit note's price; we do not, because stock would then differ from the books.*

## E31.4 Replenishment counts open transfers
`suggestions(...)` gains a last optional argument `transfers: readonly Transfer[] = []`. Copy the arithmetic from `procurement/store-split.ts` (`takenFrom`); do not write a third version. Move that helper to `stock/transfer.ts` and use it in both files if it stays that simple.
```
asked(store, sku) = open transfers FROM this warehouse TO this store, same owner:
                    requested -> line.qty ; picked -> picked quantity
need              = max - ready - max(0, on the way) - asked
free(sku)         = max(0, availableToSend - requested quantities leaving the warehouse, same owner)
```
- A row appears only when ready < min (unchanged) and need > 0.
- Use `free` everywhere `availableToSend` is used now, including `similarTo`.
- `Suggestion` gains `asked: number`. Reason: "3 ready, 2 on the way and 5 already asked for, minimum …".
- On Create, read the transfers fresh and compute again. If a chosen row changed, stop and say "Stock or transfers changed. Check the list again."
- *V1 RULE-C3-06 starts at "stock plus incoming ≤ minimum". We keep "ready below minimum", as approved in E10.*

## E31.5 Control accounts
```ts
// finance/bank-account.ts: export the existing list, used by both callers.
export const CONTROL_ACCOUNTS: readonly string[]
/** Inventory accounts and the control list: only the system, or the founder with a reason, posts here. */
export const isControlAccount = (a: Pick<ChartAccount, "code" | "subType">): boolean
```
- New action `journal.control`, area money, founder only: "Post to control accounts".
- `postJournals`: when `source === "manual"` **and** no `reversalOf` **and** any line hits a control account: refuse without the right; with it, refuse when the memo is blank. Name the account code and name.
- First check how opening balances set `source`. If they are `"manual"`, find what marks them and exempt them. Report what you found.
- Form: hide control accounts from people without the right. For the founder, show "This account is kept by the system. Say why you are changing it."
- `bankPostAccounts` keeps its result exactly.

## E31.6 Reject a supplier invoice
```ts
// INVOICE_STATUSES gains "rejected" at the end. SupplierInvoiceSchema gains rejectReason?: string.
/** Final. Allowed from draft, matched, difference, or on hold from one of those. */
export function rejectInvoice(invoice: SupplierInvoice, reason: string, ctx: Ctx): Result<InvoicePatch>
/** Every invoice that still counts: not rejected. */
export const countedInvoices = <T extends { status?: InvoiceStatus }>(all: readonly T[]): T[]
```
**Order of checks:** right `invoice.decide` → paid → approved, or on hold with `heldFrom` "approved" → already rejected → blank reason. On hold with no `heldFrom` counts as draft.
- The approved sentence: "This invoice is approved and in the books; ask the supplier for a credit note."
- Skip rejected ones **inside** `matchInvoice`, `invoicedByLine` and `duplicateRefProblem`, so all callers are right. `duplicateRefProblem`'s `existing` gets an optional `status`; check `service-bill.ts` passes it.
- `rejectInvoiceNow` in `invoices/data.ts`: update the invoice, `syncPoInvoiced`, then for each other invoice of the order in `matched` or `difference`, compute the match again and save the new status with a history line only when it changed. Never touch approved, paid, held or draft ones.
- A bill recorded without an order made its own service order (`fromBill`). When its last counted invoice is rejected, that order is cancelled with it; an order somebody raised is never touched.
- The invoice register keeps showing a rejected invoice's billed amount with its status; its difference is 0 and it is in no total.
- *V1: RULE-E1-12 and DEC-307.*

## E31.7 Inspection queue takes transfers
- `ReleaseInput` becomes `{ …; source: { type: "receipt" | "transfer"; id: string } }`. Change every caller; keep no second way.
- `releaseStock` writes `refType: source.type`, `refId: source.id`. Allowed state changes do not change.
- `useRelease`: update a receipt only when the source is a receipt. For a transfer, add one history line to the transfer: "Inspection · 3 to ready · 1 to rejected".
- Transfer cards: group movements with `refType "transfer"` and state `awaiting-inspection` or `held` by transfer id, balance above zero. Bin moves carry another `refType`, so take the quantity as min(transfer's own balance, the place's balance in that state).
- The card shows the transfer number, the store it came from and the date received.

## E31.8 Store returns wait for inspection
```ts
/** Where received pieces land: store to warehouse waits for inspection, everything else is ready. */
export const landingState = (from: PlaceKind, to: PlaceKind): "awaiting-inspection" | "ready"
```
- Used in `receiveTransfer` and in `resolveTransfer` for "found" pieces. The caller passes the kinds of the two places; use the place type the app already has.
- Do not start before E31.7 is merged.
- *V1: RULE-C3-27.*

## E31.9 One set of cost events
`costEvents(i: ValuationInputs)` in `money/landed-costs/data.ts` becomes the only builder. It returns `{ events, problems, customs }`.
```
1. receipts            (as now)
2. posted landed costs (as now; the FULL share of each SKU, never the split from E31.10)
3. customs transfers, oldest first: pair co-sg out with co-in in (move the pairing from posting.ts)
     already posted -> transferIn value = the debit in the posted customs-transfer-in journal
     not posted     -> postCustomsTransfer(pair, events so far); value = its co-in debit
4. conversions         (as now, after customs)
customs = one row per pair { tid, label, date, result } for posting.ts to add as sources
```
- `posting.ts` calls it, deletes `costEventsOf`, and loads `landedCosts` in `loadPostingData`.
- Several pairs can share a reference and SKU (one clearance from two bins; clearances without a receipt). `customsPairs(movements)` in `finance/intercompany.ts` does the pairing for posting, stock value and the intercompany screen, and names each pair: the SKU, then `SKU#2`, `SKU#3`, oldest first (ADR-243).
- Why the posted value: a posted entry is never restated (ADR-059), so the later cost must follow what was really posted.
- **Before editing any existing test number,** list each one in your report with old value, new value and the sum that gives it.

## E31.10 Split late landed cost
`packages/domain/src/finance/post-buying.ts`
```ts
/** Shares of one SKU's landed cost: what stays in stock and what is already gone. Whole minor units; the three add up to `amount`. */
export function splitLanded(amount: number, q: number, held: number, customsOut: number):
  { inventory: number; customs: number; sold: number }
// postLandedCost gains optional split?: (payerCompanyId, chargeIndex, amountInBook) => { inventory; customs; sold }
```
**`splitLanded`** (all quantities in thousandths, as whole numbers)
```
if q <= 0            -> all inventory
keep  = min(max(held, 0), q)
gone  = q - keep
cust  = min(customsOut, gone)
[inventory, customs, sold] = allocateUnits([keep, cust, gone - cust], amount)
```
**Inputs per payer book and SKU, on posting date D**
- `q`: pieces in `receipt` and `transferIn` events of that company up to D.
- `held` (garments): sum of that owner's ledger quantity, every state, where
  - opening, receipt and in-place rows count when dated ≤ D;
  - sale, sale-return, adjustment, count-correction, conversion, supplier-return and owner-change rows count when dated **before D, or already posted** (their journal key exists).
- `held` (materials): `q - customsOut`. Used fabric stays in inventory.
- `customsOut`: owner-change pieces out of this company, by the same "before D or already posted" rule.

**Journal, per charge**
1. Convert the charge to book currency (as now).
2. Share it over the SKUs with the existing `allocate` result, using `allocateUnits`.
3. Split each SKU share with `splitLanded` and add up the three parts.
4. Dr inventory account (inventory), Dr 5010 (customs), Dr 5000 (sold), Cr 2150 or 2160 (whole amount). Leave out zero lines.
- Import IGST that can be recovered is not split. If it is confirmed as not recoverable, treat it as cost and split it.
- `postLandedCostNow` and `pendingPostings` must build the split with **one shared function**.
- Form line before posting: "₹300 goes to cost of sales, because 30 of the 100 received are gone." (paise shown when there are any)

*Check:* 100 at ₹100, 30 sold, freight ₹1,000 → Dr 1300 700, Dr 5000 300, Cr 2150 1,000. After 10 more sales at ₹110, inventory is ₹6,600 = 60 × ₹110.
*V1: the same "units still held" method (fn10), but it has not built the sold share.*

## E31.11 Epic e2e
As in the epic plan. Pin dates the way `e2e/money-stock-ic.spec.ts` does.

---

## E31.12 Average cost counts what has left (ADR-244)
**Fault.** `averageCosts` handles `issue` events, but `costEvents` never makes any, so goods that left still weigh on the average.
Buy 10 at ₹100, 5 leave, buy 10 at ₹130: the books hold ₹1,800, but stock is valued at 15 × ₹115 = ₹1,725. Right: 15 × ₹120.

**Rules**
1. On one day, order is: arrivals with a cost (receipts, customs transfers, conversions), then late landed cost, then everything else (rule 2). So goods leaving on a day are costed at that day's average, arrivals included, as today.
2. Every movement row counts except cost arrivals: `receipt`, and `owner-change` / `conversion` rows with qty above zero. The rest is netted per owner, SKU and local day. Moves inside one owner net to zero and make no event.
3. Net below zero is an `issue`. Net above zero is a `stock-in` (customer return, stock found, opening stock): it joins at the average and does not change it.
4. Stock that came in before the SKU had any cost is *uncosted*. It leaves first and never changes the average. This matches "held" in E31.10.
5. Late landed cost adds only the share of the pieces still held: `value × min(costed qty held, received) ÷ received`. The rest went to cost of sales or customs (E31.10). With nothing received yet the whole amount waits, as now.
6. `cogs` for a day leaves out that same day's `issue` and `stock-in` events, so a sale is not lowered by itself.
7. Posted journals are never restated (ADR-059). Only new entries and the stock value screens change.
8. "Standard vs actual" keeps comparing everything bought, so it leaves `issue` and `stock-in` out. Otherwise sold-out styles would vanish from it.

`packages/domain/src/finance/valuation.ts`
```ts
// CostEvent gains: | (Base & { kind: "stock-in"; qty: number })

/** Quantity-only events: they change how much is held, not what a purchase cost. */
export const isQuantityEvent = (e: CostEvent): boolean

// averageCosts: state per SKU also holds `received` (sum of receipt and transferIn qty); a separate map holds uncosted qty.
//   stock-in: average known -> qty += q, value += average x q; else uncosted += q
//   issue:    take from uncosted first; the rest exactly as the present issue branch
//   landed:   received > 0 -> value += share(valueMinor, received, min(qty, received)); else value += valueMinor
// cogs: pass on only this SKU's events, less the quantity events dated `date` (also saves work: every posting calls it)
```
`packages/domain/src/finance/post-stock.ts` (beside `dayOf`)
```ts
/** What left or came back without a cost of its own, one event per owner, SKU and day (rules 2 and 3). */
export function quantityEvents(movements: readonly Movement[]): CostEvent[]   // seq from 1,000,000: after every other event of the day
```
`apps/web/src/modules/money/landed-costs/data.ts`
```ts
// costEvents: start with events = quantityEvents(i.movements), so customs transfers and conversions are costed right too
/** Average of everything ever costed in, sold or not: for "Standard vs actual" (rule 8). */
export function purchaseAverages(i: ValuationInputs, companyId: string, asOf: string): Record<string, SkuCost>
```
`stock-value.tsx`: "Standard vs actual" uses `purchaseAverages`. Nothing else on the screen changes.

**Examples** (rupees)
| Case | Result |
|---|---|
| 10 at 100; 5 leave; 10 at 130 | 15 held, 1,800, average 120 |
| 10 at 100; all sold; 2 come back; 10 at 130 | 12 held, 1,500, average 125 |
| 50 uncosted; 10 at 100; 30 sold; 10 at 130 | 20 costed, 2,300, average 115 |
| 100 at 100; 30 sold; freight 1,000 | 70 held, 7,700, average 110 |
| 10 at 100 and two sales of 5 on the same day | each sale costs 500 |

**Not included:** splitting used fabric's late freight (its journal keeps it in 1310, an open accountant question, so 1310 can sit above the fabric value by that share); valuing opening stock at a purchase cost; restating old journals; a new screen.
*Source: ADR-059 (moving average per company and SKU); orchestrator for rules 4 to 6.*

## Decisions already made (do not ask again)
| Topic | Decision | By |
|---|---|---|
| Stock leaves when goods are sent | Yes | founder default FQ1 |
| Cost difference on a return | Account 5100 (accountant to confirm) | FQ2 |
| Good stock may be returned | Yes | FQ3 |
| Control accounts | Founder only, with a reason | FQ4 |
| Reject an approved invoice | No; credit note | FQ5 |
| Reuse a rejected invoice's number | Yes | FQ6 |
| Who passes store returns | Quality control or the founder | FQ7 |
| Late freight on goods already gone | Expense it in the month posted (accountant to confirm) | FQ8 |
| Pieces that count as gone | All that are no longer held | orchestrator |
| Restate posted cost of sales | Never | ADR-059 |
