# Epic E38: Leftover fixes

Status: **building 2026-12-26 on the founder's "finish all the remaining tasks", with the defaults of FQ1-FQ7; the built epic still goes to the founder for approval.** 16 stories, 25 points (S = 1, M = 2, L = 3). This file is also the build spec (ADR-242).

**Goal.** Close the open lines under "Phase 0 — Follow-ups" in `todo.md`. Each was checked against today's code first: 14 stories fix what is still wrong, section 5 lists what is already done or not worth building, and section 6 lists what needs a decision from you or the accountant.

Short paths: `D/` = `packages/domain/src/`, `W/` = `apps/web/src/`, `UI/` = `packages/ui/src/components/`.

## 1. What will be better
1. When the browser's storage is full, every screen says so. Today the till, returns, bank import and material issue say nothing.
2. Closing a dialog puts the keyboard back on the button that opened it, everywhere.
3. Table buttons and boxes stay in place while you type above the table.
4. A jobber bill is called a jobber bill when you pay it, and a late one appears on Needs attention.
5. A style's MRP cannot be cut below the price of a bundle that contains it.
6. The founding-member numbers really work, on the Policies page. The Membership rules page, which changed nothing, is gone.
7. Store split asks for the same quantities as Replenishment.
8. Goods on hold for two reasons show both. Rejected customer returns keep the customer's reason. Corrective actions can be found by search and are listed on their inspection.
9. Small ones: PO notes on the order page, the "Orders not shipped" tile opens the same orders it counts, item names instead of codes, a hint when the demo statement would be empty.

## 2. Rules
| # | Rule | Source |
|---|---|---|
| R1 | A save refused because storage is full shows one message, once, wherever it happens. Screens keep their own message next to the form | E37.2 follow-up |
| R2 | Closing a dialog, side panel or confirm box returns the focus to what had it before, if that is still on the page | E8 follow-up; WCAG 2.4.3 |
| R3 | An active bundle never costs more than the MRP of its items, whichever screen changes the MRP | E7; style import already does this (`D/product/style-import.ts:358-376`) |
| R4 | A policy may only hold a number read when something happens. A number read again for old records stays fixed: the value of a point (old journals) and the 12-month expiry (old points) | E36 "Safe on purpose"; ADR-240 |
| R5 | Asked for = transfers of the same owner; once picked, the picked quantity counts | E31.4 (`D/stock/levels.ts:107-109`) |
| R6 | Saving a change writes only the fields the person changed | E32 follow-up |
| R7 | Nothing here adds a posting, a right or a dependency, except .15 and .16, which post what was missed | orchestrator |

**Real risk today** (the rest is comfort): **money/legal** E38.5 (a sale above MRP is not allowed), **money** E38.4 (a late jobber bill goes unseen; the MSME pay-by date is part of its due date), **stock** E38.9 (a store gets too little or too much), **stock and money** E38.1 (a person repeats a sale that failed without a word).

## 3. Stories

### E38.1 A failed save is shown once, app-wide (M, 2) — stock and money risk
**Today:** `write` turns a full storage into a plain sentence and throws it (`W/data/local-store.ts:99-111`). Handlers with `try … finally` and no `catch` lose it: `W/modules/selling/till/{tender-dialog.tsx:60,return-dialog.tsx:70}`, `selling/customer-returns/{return-detail.tsx:68,return-form.tsx:53}`, `money/bank/import-page.tsx:131`, `making/production-orders/detail.tsx:134`. Others catch it and show a general sentence, for example `W/shell/form-screen.tsx:28`. `W/data/users.ts:42` and `W/modules/attention/today-state.ts:33` write to storage directly.
**Files:** `W/data/local-store.ts`, `W/data/providers.tsx`, `W/shell/form-screen.tsx`, `W/data/users.ts`, `W/modules/attention/today-state.ts`.
```ts
// local-store.ts
/** Called with the sentence each time storage refuses a write. Returns the function that stops listening. */
export function onStorageFull(fn: (message: string) => void): () => void
/** Today's `write`, now exported: tells the listeners, then throws as before, so no caller changes behaviour. */
export function write(s: Storage, key: string, value: string): void
// providers.tsx, in AppProviders: one effect. The fixed id keeps several refused writes to one message on screen.
useEffect(() => onStorageFull((m) => toast.error(m, { id: "storage-full" })), []);
```
- `form-screen.tsx`: when the error is the storage one (DOMException, name `QuotaExceededError`), leave out "Could not save. Try again."; the app-wide message is already there. All other errors stay as today.
- `users.ts` and `today-state.ts` call `write` instead of `setItem`.
- The audit line keeps failing silently (`local-store.ts:91-97`): it must never stop a save.
- Do not edit the individual screens.
- `apps/web/app/(handheld)/m/layout.tsx` gets a `<Toaster />`: without it no message can show on the handheld screens (added 2026-12-26).

**AC:** 1. With a full storage, each of these shows the sentence of `local-store.ts:99` once: till sale, till return, exchange, customer return, bank import, material issue to a factory. 2. A screen that has its own message still shows it. 3. `FormScreen` shows one message, not two. 4. Several refused writes in one action give one message. 5. Saving a user with a full storage shows it too. 6. A normal save shows nothing new.
**Not included:** undoing the first half of a save made of several writes (a till sale writes stock first, then the sale). That needs a real database (E37 section 4).
**Verify:** `pnpm --filter web exec vitest run src/data src/shell src/modules/selling/till src/modules/selling/customer-returns src/modules/money/bank src/modules/attention`

### E38.2 Dialogs give the focus back (M, 2)
**Today:** Radix returns the focus only to a `DialogTrigger`. Most dialogs open from state, so the focus falls to the page (`W/modules/money/chart/chart-page.tsx:96`). Two screens repair it by hand: `W/modules/settings/policies-page.tsx:17,45,85` and `W/modules/making/defects/report.tsx:146-149`.
**Files:** `UI/overlays.tsx` (`DialogContent` :22, `SheetContent` :54, `ConfirmDialog` :81), a new `UI/overlays.test.tsx`, the two screens above (remove the repair and its `opener` state).
```tsx
/**
 * Remembers what had the focus when the box opened, and gives it back on close.
 * Must be called in a component rendered INSIDE the Portal: the Portal renders its children only while open, so the
 * first render is the moment of opening and runs before anything in the box takes the focus.
 */
function useReturnFocus(onCloseAutoFocus?: (e: Event) => void): (e: Event) => void
```
Steps: 1. `const [opener] = useState(() => document.activeElement)`. 2. On close call the caller's handler; stop if it prevented the event. 3. If `opener` is an element that is still connected and is not the body: `e.preventDefault(); opener.focus()`. 4. Otherwise leave it to Radix, as today.

**AC:** 1. A dialog, a side panel and a confirm box opened from state return the focus to their button after Escape, Cancel and Save. 2. A dialog with a trigger works as before. 3. If the button is gone (its row was removed), nothing breaks. 4. A dialog whose field takes the focus on opening still returns it to the button. 5. Policies and the defect report pass their focus tests without their own code.
**Verify:** `pnpm --filter @enzi/ui test && pnpm --filter web exec vitest run src/modules/settings src/modules/making/defects src/modules/money/chart`

### E38.3 Table cells are not rebuilt on every render (S, 1)
**Today:** `flexRender(cell.column.columnDef.cell, …)` (`UI/data-table.tsx:251`; the same for headers at :170) treats a cell function as a component type. A screen that passes `columns={[…]}` inline makes a new function on each render, so React removes and rebuilds every cell: an input loses its text cursor and a button can be detached. Day close and Policies avoid it with `useMemo`.
**Files:** `UI/data-table.tsx`, its test.
```tsx
/** One stable component for every cell and header. It calls the column's function instead of using it as a component type, so a new function re-renders the cell and does not replace it. Hooks inside a cell function keep working. */
function Slot<C extends object>({ render, ctx }: { render: unknown; ctx: C }): React.ReactNode
// typeof render === "function" && !render.prototype?.isReactComponent ? render(ctx) : flexRender(render, ctx)
```
- Existing `useMemo` calls in screens stay; removing them is not part of this.
- Cell state now survives a render, so rows are tracked by their record's own `id` when all rows have a unique one (else by position, as before). An open box or busy button never passes to the next row when one is removed (added 2026-12-26).

**AC:** 1. With inline columns, a row's button is the same DOM node after the parent re-renders. 2. An input in a cell keeps focus and text while the parent re-renders. 3. New values still show. 4. Sorting, search, selection and text-only cells work as before.
**Verify:** `pnpm --filter @enzi/ui test`

### E38.4 Jobber bills when paying and when late (M, 2) — money risk
**Today:** the payment-run dialog prints "Invoice" for everything (`W/modules/money/payment-runs/make-dialog.tsx:101`). Needs attention builds its payables from supplier invoices only (`W/modules/attention/use-attention.ts:109-112`), so an overdue jobber bill raises nothing, although `usePayableInvoices` already knows it and its due date (`payment-runs/data.ts:92-133`).
**Files:** `D/finance/payables.ts`, `W/modules/money/payment-runs/{data.ts,make-dialog.tsx}`, `W/modules/attention/{use-attention.ts,money-items.ts}`.
```ts
// payables.ts
/** What to call this payable. A jobber bill has no order behind it (poId is empty). */
export const payableWord = (i: Pick<PayableInvoice, "poId">): "Jobber bill" | "Invoice"
```
- `data.ts`: export `payablesOf` as it is. `use-attention.ts` reads `jobberBillHooks` (add it to `loading` and to the memo's list) and passes `payablesOf(invoices, pos, bills, m.suppliers)`. `paymentsDue` already keeps only approved, unpaid documents that are not in a run.
- `money-items.ts:55-84`: title "{supplier} jobber bill JB-… is 3 days overdue"; link and button go to `/buying/jobber-bills` ("Open jobber bills"), because a bill has no page of its own. Invoices keep today's text, link and id.

**AC:** 1. The dialog names each kind correctly, with and without TDS. 2. An approved jobber bill due yesterday appears for finance; due today it does not. 3. It goes when a run holds it or it is paid; a draft bill never appears. 4. It turns critical after the policy's days. 5. For a small (MSME) jobber the earlier pay-by date is used. 6. Items for supplier invoices are unchanged.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/finance && pnpm --filter web exec vitest run src/modules/attention src/modules/money/payment-runs`

### E38.5 An MRP cut respects bundles in the style form too (M, 2) — money and legal risk
**Today:** the CSV import refuses an MRP that leaves an active bundle above the MRP of its items (`D/product/style-import.ts:358-376`). The style form saves it (`W/modules/stock/styles/style-form.tsx:168-181`).
**Files:** `D/product/bundle.ts`, `D/product/style-import.ts`, `W/modules/stock/styles/style-form.tsx`.
```ts
/**
 * The active bundles these MRP cuts leave priced above the MRP of their items, each with its sentence (the import's text, moved here).
 * Only bundles that hold an item of a cut style count, so an old problem elsewhere never blocks this save.
 */
export function bundlesAboveMrp(
  cuts: ReadonlyMap<string /* style id */, number /* new MRP */>,
  styles: readonly Style[],
  bundles: readonly Bundle[],
): { bundle: Bundle; styleIds: string[]; text: string }[]
```
Example: Run kit at ₹4,999 holds a Pace Tee (MRP ₹2,499) and a Flex Jogger (MRP ₹3,299), together ₹5,798. Cutting the tee to ₹1,700 gives ₹4,999: allowed. ₹1,699 gives ₹4,998: refused with "This MRP leaves bundle BND-RUN-KIT (Run kit) priced at ₹4,999.00, above the ₹4,998.00 MRP of its items."
(In the sample data the Tee trio, three tees for ₹5,999, would refuse the ₹1,700 cut too; the example is about the Run kit alone.)
- The form calls it only when an existing style's MRP goes down, with styles and bundles read fresh, and shows the sentence under MRP.

**AC:** 1. Exactly equal is allowed; one rupee less is refused and nothing is written. 2. Raising the MRP, or a style in no active bundle, saves as before. 3. A switched-off bundle does not block. 4. The import gives the same text as before, also with several cuts in one file. 5. Two bundles in trouble: both are named.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/product && pnpm --filter web exec vitest run src/modules/stock/styles src/modules/stock/bundles`

### E38.6 Defect types: two tabs do not undo each other (S, 1)
**Today:** `flip` sends the name, group and class this tab loaded earlier (`W/modules/making/defects/list.tsx:38`), and the edit dialog sends the old on/off state (`list.tsx:115`). `saveDefectType` writes them all (`defects/data.ts:23-32`), so a rename made in another tab is lost. Policies and rights do **not** have this fault: see section 5.
**Files:** `W/modules/making/defects/{data.ts,list.tsx}`.
```ts
/** Adds a type, or changes only the given fields of the one with `id`. The rules are checked on the stored row with the change applied. */
export async function saveDefectType(change: Input, user): Promise<Result<DefectType>>
export async function saveDefectType(change: Partial<Input>, user, id: string): Promise<Result<DefectType>>
```
- `flip` sends `{ active }`. The dialog sends only the fields that differ from what it opened with; when nothing differs it closes without saving. A type that no longer exists is refused with a sentence.

**AC:** 1. Rename in tab A, switch off in tab B: the new name stays and the type is off. 2. Switch off in A, rename in B: it stays off. 3. A repeated name is still refused. 4. Adding works as before.
**Verify:** `pnpm --filter web exec vitest run src/modules/making/defects`

### E38.7 Remove the Membership rules page (S, 1)
**Today:** the page saves point value, multiplier, expiry and founding members to its own store (`W/modules/selling/membership/rules-page.tsx:10-41`, `W/modules/selling/customers/data.ts:80-98`), and nothing reads that store: every rule reads `LOYALTY_RULES` (`D/sales/customer.ts:8-18`).
**Files:** delete `rules-page.tsx` and `apps/web/app/(console)/selling/membership/page.tsx`; edit `customers/data.ts` (remove `RulesSchema`, `RULES_ID`, `rulesRepo`, `rulesHooks`), `W/shell/nav.ts:144`, `D/access.ts:92` (`loyalty.manage`, used by this page only).
- A stored difference for the old right is harmless: `RightSchema.key` is any text (`D/access.ts:137`). Old saved numbers are ignored, as they always were.
- Tests about the page itself are removed; tests that list the menu or the rights lose one entry: `access-selling.edge`, `customers{,.edge}`, `selling-access.edge`, `warehouse-access.edge`, `wave-g-nav.edge`, `e2e/selling-roles.spec.ts:95,129`.

**AC:** 1. The menu, search and the role editor no longer show it. 2. Points, tiers and expiry work exactly as before. 3. A browser with old saved rules or an old right difference still loads. 4. Nothing unused is left.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/access && pnpm --filter web exec vitest run src/modules/selling/customers src/shell src/modules/settings && pnpm --filter web typecheck`

### E38.8 Two membership numbers become policies (S, 1), after E38.7
**Files:** `D/policy.ts`, `D/sales/loyalty.ts:62`, `D/sales/customer.ts:8-18,118`.
```ts
"selling.foundingPointsTimes": { label: "Founding members earn points times", hint: "2 means twice the points of other members.", unit: "times", default: 2, min: 1, max: 10 },
"selling.foundingMembers": { label: "Founding members at launch", hint: "The first members who join get the Founding tier.", unit: "members", default: 500, min: 0, max: 100000 },
```
- `earn` and `enrol` read `policy(...)`. Both numbers leave `LOYALTY_RULES`; `pointValue` and `expiryMonths` stay there, with a comment giving the reason (R4).
- Whole numbers only: a multiplier of 1.5 would give half points.
- Example: ₹2,500 paid by a founding member = 25 × 2 = 50 points; with the policy at 3, 75 points. The 50 points already earned stay 50.

**AC:** 1. With defaults no existing amount changes. 2. A new multiplier changes only later sales. 3. Lowering the member number changes no existing member; 0 gives no new founding members. 4. Both appear on the Policies page; tests that count 13 policies now count 15. 5. No posted journal changes.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/policy src/sales && pnpm --filter web exec vitest run src/modules/settings src/modules/attention src/modules/selling src/data/policies`

### E38.9 Store split counts transfers like Replenishment (S, 1) — stock risk
**Today:** `storeSplit` counts transfers of every owner, and the asked quantity of a transfer that was picked short (`D/procurement/store-split.ts:85,92`). Replenishment does both right, with code written inside `suggestions` (`D/stock/levels.ts:107-109`).
**Files:** `D/stock/levels.ts`, `D/procurement/store-split.ts`.
```ts
// levels.ts, moved out of `suggestions`
/** The owner's transfers with the quantity that still counts: asked, or picked once picked (R5). */
export function openTransfers(transfers: readonly Transfer[], ownerId: string): Transfer[]
```
- Need uses `takenFrom(openTransfers(...), …)`; what is free uses `freeToSend`, as in `suggestions`.
- Example: maximum 10, 2 ready, one own transfer asked 6 and picked 3, one of ENZI Singapore asks 5. Today the need is 10 − 2 − 11 = nothing. Correct: 10 − 2 − 3 = **5**.

**AC:** 1. The example is exact. 2. The same store and SKU gives the same asked quantity and the same free stock on both pages. 3. Requested transfers count in full, cancelled ones not at all. 4. Replenishment does not change.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/stock/levels src/procurement/store-split && pnpm --filter web exec vitest run src/modules/warehouse/store-split src/modules/stock/replenishment`

### E38.10 Dispatch sentences name the item (S, 1)
**Today:** "Put every picked piece of sku-pace-tee-ember-m into a carton…" (`D/stock/transfer.ts:180`; the same at `:187`).
**Files:** `D/stock/transfer.ts`, `W/modules/stock/transfers/transfer-detail.tsx:155`, `W/modules/warehouse/transfer-batches/data.ts:144`.
```ts
/** `nameOf` gives the item's name for the sentences; without it the code is shown. */
export function dispatchTransfer(t, ctx, stock, nameOf: (skuId: string) => string = (id) => id): Step
```
- The page passes its `skuName` (:62); the batch reads the styles once and passes `skuLabel`, as at `data.ts:83-85`.

**AC:** 1. Both screens show "Pace Tee · Ember · M" and no code. 2. Domain tests without a name function stay as they are. 3. The two web tests that expect the code (`dispatch-docs.edge.test.tsx:94`, `batch-steps.edge.test.ts:360`) now expect the name; the rest of each sentence is the same.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/stock/transfer && pnpm --filter web exec vitest run src/modules/stock/transfers src/modules/warehouse/transfer-batches`

### E38.11 Reasons: both holds, and customer returns (M, 2)
**Today:** `reasonFor` returns only the latest reason (`D/stock/receipt-stock.ts:105-117`), so 2 pieces on hold for shade and 1 for a stitch show one of them. Pieces rejected from a customer return carry no reason (`D/sales/customer-return.ts:197-202`), although each line has the customer's. The Inspection subtitle says "Garments" while rejected rolls are listed too (`W/modules/stock/inspection/inspection-queue.tsx:147`). Adjustments and counts already always carry a reason: see section 5.
**Files:** `D/stock/receipt-stock.ts`, `D/sales/customer-return.ts`, `W/modules/stock/inspection/{defect-dialog.tsx,inspection-queue.tsx}`, `W/modules/stock/rolls/roll-detail.tsx:64`.
```ts
/**
 * Replaces reasonFor. Every reason for the pieces still in this state, newest first, one entry per defect type.
 * Pieces that left the state are taken from the oldest reason first, as the defect report does (defect-report.ts:88-99).
 * `defectTypeId` is missing for rows from before E32: "No reason recorded".
 */
export function reasonsFor(movements, key): { defectTypeId?: string; note?: string; qty: number; at: string; by: string }[]
```
- Example: hold 2 "Shade difference", then hold 1 "Skipped stitch": two lines, "Skipped stitch (1)" and "Shade difference (2)". Pass 2: only "Skipped stitch" stays. With one reason the text is exactly today's, without a number.
- A roll shows the newest reason, as today.
- `inspect`: the rows into rejected and rework get `reason: "Customer return: Defect"`, from `RETURN_REASON_LABELS`; several reasons for one SKU are joined with a comma. No new question on the screen (FQ4).
- Subtitle: "Garments waiting for a quality check or on hold, and rejected goods still here. Passing moves garments to ready to sell."

**AC:** 1. The example is exact. 2. One reason reads as today. 3. Old rows still say "No reason recorded". 4. A rejected customer return shows its reason in the stock movements, from the back office and from the till. 5. The defect report and all quantities are unchanged.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/stock src/sales/customer-return src/production/defect-report && pnpm --filter web exec vitest run src/modules/stock/inspection src/modules/stock/rolls src/modules/selling/customer-returns`

### E38.12 Find corrective actions (S, 1)
**Today:** search covers inspections, not actions (`W/modules/search/search.ts:176`), and an inspection offers "Open corrective action" without showing those already open (`W/modules/making/inspections/detail.tsx:247-258`), so a second one is easily opened for the same fault.
**Files:** `W/modules/search/{search.ts,global-search.tsx}`, `W/modules/making/inspections/detail.tsx`.
- Search: group "Corrective actions" after Inspections, by number, under the same Making right; the second line is the status and the start of the problem; it links to `recordHref("actions", id)`.
- Inspection: a "Corrective actions" list (number as a link, status pill, due date) of those whose source is this inspection. Hidden when there are none. The button stays.

**AC:** 1. "CA-000001" finds the action; a role without Making does not see it. 2. The inspection lists its own actions only, also when it has since passed. 3. At most 5 results per group, as today.
**Verify:** `pnpm --filter web exec vitest run src/modules/search src/modules/making/inspections`

### E38.13 Three small screens (S, 1)
**Files:** `W/modules/buying/purchase-orders/po-detail.tsx`, `W/modules/attention/morning-numbers.tsx`, `W/modules/money/bank/import-page.tsx`.
1. **PO notes.** The detail panel (:747-775) gets "Notes" when there are any, with line breaks kept. The reasons of a suggested buy are part of the notes, so they show too. Today they are only in the form (:757) and in print.
2. **Orders not shipped.** The Today tile counts every order, but links to a report that starts at the last 30 days (`morning-numbers.tsx:21,55`; `selling/reports/reports-page.tsx:51`). Link it to `/selling/orders?chip=not-shipped`, as the Selling overview already does (`selling-overview.tsx:15`). That list has the same statuses and no dates.
3. **Demo statement.** When `loadDemo` (`import-page.tsx:108-118`) finds no open entry, leave the text box alone and show: "The books have no open entry for this account, so there is no demo statement yet. Post a settlement on Money > Store money first."

**AC:** 1. Notes show only when present, for goods orders, work orders and service orders. 2. The tile's number equals the rows behind its link, also with an order paid 40 days ago; the two tests that hold the old link change. 3. On a fresh demo the sentence shows; after a settlement is posted the statement loads and the sentence is gone.
**Verify:** `pnpm --filter web exec vitest run src/modules/buying/purchase-orders src/modules/attention src/modules/money/bank`

### E38.14 E2e and gate (S, 1)
One new file, `apps/web/e2e/e38-leftovers.spec.ts`: 1. finance sees an overdue jobber bill on Needs attention and pays it as "Jobber bill"; 2. an MRP cut below the Run kit is refused, one rupee higher is saved; 3. the founder sets the founding multiplier to 3 and the next till sale earns three times the points; 4. with storage writes refused, a till sale shows the message; 5. Escape in a dialog of the chart of accounts returns to its button.
**Verify:** `pnpm --filter web exec playwright test e38-leftovers selling-roles e32-quality-control e36-policies`, then the epic gate.

### E38.15 Later events of one order also reach the books (L, 3) — money risk
**Today:** the posting key names only the order, so once the first event is posted, a later one is never offered (`W/modules/money/posting.ts`).

| Event | Key today | Can it happen twice? | Two unposted | First posted, then a second |
|---|---|---|---|---|
| COGS of a web order | `cogs:<order id>:<owner>` (:330) | **Yes.** Selling > Shipments, or a manifest: each shipment writes sale rows with the order's id (`D/sales/shipment.ts:194`) | One journal, dated on the last shipment. With a month end between, all of it lands in the later month | **Lost** |
| Store credit without a credit note | `credit-issue:<ref>` (:291) | **Yes.** Selling > Orders, cancel some lines twice (`W/modules/selling/orders/data.ts:255`) | **Second lost now**: `finish` drops the same key without a word (:361), and it stays lost | **Lost** |
| Points taken back | `points:<order number>:reverse` (:294) | **Yes.** A second partial cancel or return, in the web shop or the till | **Second lost now**, as above | **Lost** |
| Points earned | `points:<ref>:earn` | No, once per order or sale. It uses the same code, so it follows the same rule | | |
| COGS return | `cogs-return:<return id>:<owner>` | No. Every return has its own id and is received once | | |

**Checked, no fault, no change:** receipt, supplier invoice, jobber bill, advance, landed cost, POS and web invoice, credit note, till close, conversion, stock adjustment and count each have a record of their own that posts once. Web payment: one per order. Debit note: sent or acknowledged once. Settlement and refund: refused once the credit is used (`D/finance/vendor-credit.ts:16,62`). Capitalisation and WIP write-off: only closing the order writes these rows, and a closed order is refused (`D/production/close-out.ts:84`, `write-off.ts:32`). WIP clearance: per order and bill. Customs: ADR-243.

#### Is ADR-243 enough? No
"First keeps today's key, later get #2, #3" needs today's key to mean "the first event". Here it does not:
- an old COGS journal may cover several shipments; counting would post the second one again;
- when the first cancel is refused (closed or locked month) or lies before the ledger start, today's key can belong to the **second** one; counting would post that again and never post the first.

So what an old journal covers is worked out from the journal itself. New journals never need this.

#### The rule
1. **Every new journal of these types carries its event:** today's key plus `:` and the event. For COGS the event is the time of the sale rows (`at`; one shipping action gives all its rows one time). For credit and points it is the entry's id. So a key means one event, for good, whatever the order of posting.
2. **An event is in the books when its own key is posted.**
3. **Today's key without an event is an old journal**, and is never written again. What it covers:
   - **COGS:** all sale rows of that order and owner recorded no later than the journal was made (`createdAt <= journal.at`) and dated no later than its date. The old code always posted the whole group or nothing.
   - **Credit and points:** exactly one entry, the first without its own key that has the same date and the same lines. The old code always posted one entry under the key. Two equal entries: one is covered, the other is offered; it does not matter which.
4. Everything else is offered, each event with its own date.

Why it is right: rule 2 is exact for all new journals. Rule 3 repeats what the old code did, from facts that never change (journals, ledger and entries are append-only). Posting changes only which keys exist, so a second run finds nothing. No stored data changes, so there is no migration.

#### Worked examples (average cost ₹800 a piece, one point = ₹1)
| Case | Result |
|---|---|
| **Both unposted.** 2 pieces ship on 30 Dec, 1 on 2 Jan | Two journals: 30 Dec Dr 5000 / Cr 1300 ₹1,600 and 2 Jan ₹800. Today: one of ₹2,400 on 2 Jan |
| **First posted under the old key**, 5 Dec 11:00, ₹1,600. The third piece ships on 8 Dec | One new journal, 8 Dec, ₹800 |
| **Same day.** Old journal made 5 Dec 11:00; the third piece ships 5 Dec 15:00 | Recorded after 11:00, so one new journal, 5 Dec, ₹800 |
| **Old combined journal** of ₹2,400, dated 8 Dec, made 9 Dec, for shipments on 5 and 8 Dec | Both covered; nothing is offered |
| **Two cancels of one order**, ₹1,000 and ₹500, both unposted | Two journals Dr 2300 / Cr 2400, ₹1,000 and ₹500. Today only ₹1,000 |
| **The same, but the ₹500 was posted under the old key**, because the month of the ₹1,000 was closed | The ₹500 is matched. The ₹1,000 is offered: still refused while its month is closed, posted once it is open |
| **Two returns on one day**, 30 and 30 points; one old journal of ₹30 | One new journal, Dr 2410 / Cr 6000 ₹30 |
| **Run again** after any of these | Nothing |

**Files (3, plus tests):** `D/finance/posted-events.ts` (new; `./finance/*` already exports it), `W/modules/money/posting.ts`, `W/modules/money/landed-costs/data.ts`.
```ts
// posted-events.ts
/**
 * The events that have no journal yet. The one rule for everything that can happen several times to one order.
 * `base` is the key from before E38.15, without an event: a journal with exactly that key is an old one, and `covers` says
 * which of the events still left it was made for. New journals always use `eventKey`, so they never need `covers`.
 */
export function openEvents<E extends { id: string }>(
  base: string, events: readonly E[], journals: readonly Journal[], covers: (old: Journal, left: readonly E[]) => readonly E[],
): E[]
// 1. drop events whose eventKey(base, e.id) is posted  2. if a journal has key === base, drop covers(old, left)  3. return the rest, in order

export const eventKey = (base: string, eventId: string): string => `${base}:${eventId}`;
/** The same draft under its event's key. source.id stays the order, so links and labels keep working. */
export function forEvent<D extends NewJournal>(draft: D, eventId: string): D

/** Old credit-issue and points journals: the first entry with the same date and lines, or none. */
export const coversOne = <E extends { draft: NewJournal }>(old: Journal, left: readonly E[]): readonly E[]

/**
 * Sale rows not yet in cost of sales, one item per order, owner and shipping action (rows with the same `at`), as openEvents gives them.
 * Used by posting AND by the landed-cost split, so both always agree on what is in the books.
 * Only rows with refType pos-sale or sales-order; old journals cover the rows recorded and dated up to them.
 */
export function openSales(movements: readonly Movement[], journals: readonly Journal[]): { id: string /* at */; refId: string; ownerId: string; rows: Movement[] }[]
```
- `posting.ts`: sale rows leave the stock groups loop and go through `openSales`, then `postCogs` and `forEvent`, with the store tag as today. Credit and points go through `openEvents`, not `add`; an entry whose posting is refused stays an exception. `creditEntries` and `pointEntries` are typed with their `id` (the stores already have it). Source and exception ids name the event (`<ref>:<event>`), so two waiting events of one order do not share a list key or an attention item. Label the COGS of a web order with its time when it has several.
- `landed-costs/data.ts:163-203`: `movementKey` no longer answers for sales; a sale of the posting day counts as gone when it is not in `openSales`. Build that set once per call.
- Do **not** change the posting rules or their keys in `D/finance/{post-stock,post-selling}.ts`; the event is added after them.

**Effect on other readers**
| Reader | Effect |
|---|---|
| Month close, module locks (`periods/{data,locks}.ts`) | No code change. They count pending drafts by date, so an event that was silently missing now shows as "not posted" in its own month |
| Months already closed | A missed event there is an exception until the month is reopened, or its amount is entered by hand; it does not stop other months. Post it once only |
| Ledger start | Each shipment is judged by its own date. A shipment before the start is opening history, also when a later one follows |
| Links, source labels, export | `source.type` and `source.id` do not change; the exported key is longer |
| Stock against the books, stored credit and points checks (`D/finance/liabilities.ts`) | Differences caused by missed events disappear after posting |
| Reversal | A reversal is a manual journal. The original keeps its key, so a reversed event is not offered again, as today. An old combined journal still covers all its shipments after a reversal |
| Late landed cost | Same-day sales are judged per shipment instead of per order |

**AC**
1. Every row of the examples table holds exactly: amount, date and number of journals.
2. Each of the three types: both unposted; first posted, then a second; two on one day, the second after the first was posted; run again gives nothing. Once with an old journal and once with only new ones.
3. An old combined COGS journal covers all its shipments, and a third shipment later that day is still offered.
4. A first event that is refused never hides or repeats the second.
5. Several sale rows of one shipment give one journal; two owners give two; two shipments of one order in one manifest give one.
6. Total posted COGS equals the sum of all sale rows at their own day's average.
7. Landed cost: the same-day sale rule holds for each shipment on its own, for old and new keys.
8. The seed, never posted, gives the same total per account as before. Only orders with several events have more journals.
9. No stored record is changed and no schema version moves.

**Existing tests:** fixtures of old journals need `at`, which every real journal has (`landed-split.test.ts:43`); entry fixtures need `id`; expectations of web-level keys or journal counts change only for these types. No amount may be weakened.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/finance && pnpm --filter web exec vitest run src/modules/money src/modules/attention src/modules/selling/orders src/modules/selling/shipments && pnpm --filter web typecheck`

**Wave 2, Dev D, right after .5.** No other story touches these files. Then .7 moves to wave 3 and .8 to wave 4, and .14 closes in wave 5. Points: A 5, B 5, C 5, D 7. **New totals: 15 stories, 22 points.**
**ADR candidate:** "A journal key names the event, not only its order"; it adds to ADR-243, which stays for customs.

**Found beside it, not in this story (propose E38.16, M, 2; it changes what posts):**
1. A web order paid partly with points and then cancelled before dispatch gives the points back, but only "earn" and "reverse" entries are posted (`posting.ts:293`). Nothing moves the value from 2300 to 2410.
2. Two returns of one order on one day: each credit note counts **all** points restored that day (`posting.ts:283`), so neither balances and both show as exceptions. This one is visible, not silent.

### E38.16 Points given back reach the books once (L, 3), after .15 — money risk
**Today**
1. **A cancel.** The payment of a web order puts everything in customer advances, points too (`D/finance/post-selling.ts:85-99`: Dr 1140, 2400, 2410 / Cr 2300). A cancel moves the money part back (`credit-issue`: Dr 2300 / Cr 2400). The points go back to the customer (`W/modules/selling/orders/data.ts:259-262`), but only "earn" and "reverse" are posted (`posting.ts:293`). Their value stays in 2300, **silently**.
2. **Two returns on one day.** A credit note takes every point given back for that order and customer that day (`posting.ts:283`), so neither balances. Both are refused and stay as exceptions. Points from a cancel that day are taken in the same way.
3. **A cancel and a return of one order** (found while checking 1). `forReturn` works with everything given back so far, but each side passes only its own past: the return leaves out cancels (`D/sales/customer-return.ts:242,248`), the cancel leaves out returns (`orders/data.ts:260`). The second one gives back too few points or none, takes back too few earned points, and its credit note cannot balance.
4. **Part of a point.** Points come back whole, money to the paisa. ₹1,000 paid with ₹900 and 100 points, ₹333.33 returned: ₹300.00 credit + 33 points = ₹333.00. The note is ₹0.33 short and is refused for good.

#### Rules
| # | Rule |
|---|---|
| R1 | Points given back by a cancel post **Dr 2300 Customer advances / Cr 2410 Points liability**, points × ₹1, India book, on the day of the entry. Source type `points` (selling lock), id = the order number, key `points:<order number>:restore:<entry id>` through `forEvent` (.15) |
| R2 | Points given back by a return post only inside its credit note, as today: Dr 4050 and GST / Cr 2400 and Cr 2410 |
| R3 | A "restore" entry belongs either to one return or to a cancel, never to both (below) |
| R4 | The points share of a cancel or return counts both what was cancelled and what was refunded before |
| R5 | A credit note of an order paid partly with points may differ by up to one point plus one paisa (₹1.01). The difference goes to 6000 Loyalty points expense. More than that is refused, as today; so is any difference when no points were used |

**Not counted twice:** `credit-issue` carries only the money part, R1 only the points part, and together they are what the payment put in 2300 for those pieces. `postCreditNote` never touches 2300 and never sees a cancel's entry (R3). No "restore" journal was ever posted before, so R1 meets no old key.

#### Which return an entry belongs to: no new field needed
A return and a cancel each write in a fixed order: store credit, then points, then (return only) the credit note. Each writes at most one "restore". The records already keep when they were written (`createdAt`), so for a return with a credit note:

> its entry is the **last** "restore" of that order and customer dated on the note's day and written no later than the note; and, when the return gave store credit, written no earlier than that credit.

If there is none, the return gave no points back. The rest are cancels, with one exception: when the latest store credit written up to the entry belongs to a return that has **no** credit note (a save that stopped half-way), the entry is an exception, "The credit note of this return is missing.", and is not posted as a cancel. Rows stored before this story have these times too, so the rule covers them. Equal times count as fitting, and the order of the list decides (all sample rows share one time).

An entry is posted as a cancel only when its reference is a **web order with cancelled pieces**. Any other entry left over (a till sale, or an order with nothing cancelled) is an exception with the same sentence: 2300 was never used for it.

#### Worked examples (one point = ₹1; GST left out)
| Case | Journals |
|---|---|
| Order ₹1,000 = ₹900 + 100 points, all cancelled | `credit-issue` Dr 2300 / Cr 2400 ₹900; **new** Dr 2300 / Cr 2410 ₹100. 2300 is back to 0 |
| The same, half cancelled | ₹450 and ₹50. ₹500 stays in 2300 for the invoice |
| The other half cancelled later | ₹450 and ₹50 again, each with its own key |
| Paid only with 1,000 points, all cancelled | No `credit-issue`; Dr 2300 / Cr 2410 ₹1,000 |
| Two returns of ₹300 and ₹200 on one day | Note 1: ₹300 = Cr 2400 ₹270 + Cr 2410 ₹30. Note 2: ₹200 = ₹180 + ₹20. Today both see 50 points and are refused |
| ₹500 cancelled in the morning, ₹500 returned in the afternoon | Cancel: 50 points, R1 ₹50. Return: ₹450 + 50 points (today 0), note balances |
| ₹333.33 returned | Dr 4050 ₹333.33 / Cr 2400 ₹300.00, Cr 2410 ₹33.00, Cr 6000 ₹0.33 |

#### Could a journal posted before be wrong?
- **Payments, `credit-issue`, earned and reversed points: no.** They are right; the cancel's points journal was only missing, and is now offered.
- **A credit note: in one rare case.** It posts only when it balances, so extra points normally stopped it. But a cancel and a return on one day could balance by accident: the return gave 0 points by fault 3, and the note took the cancel's 50. That journal is right for what the return **should** have given. After R1 posts the cancel, 2410 is ₹50 more than the customer's points, and the points check shows it. The customer is really owed those 50 points. Posted journals are not restated and past points are not changed by this story; the check names the amount.
- **Older entries with too few points** (fault 3) make a note that is still ₹50 short. It stays an exception: visible, and for a person to decide.

**Files (5, plus tests):** `D/finance/post-selling.ts`, `D/finance/posted-events.ts` (from .15), `D/sales/customer-return.ts`, `W/modules/money/posting.ts`, `W/modules/selling/orders/data.ts`.
```ts
// posted-events.ts
/** Splits an order's "restore" entries between its returns and its cancels, by the times they were written (R3). Works for old rows. */
export function splitRestores(i: {
  restores: readonly StoredPoint[];                      // PointEntry + id + createdAt, kind "restore"
  credits: readonly StoredCredit[];                      // CreditEntry + createdAt, kind "issue"
  cancelledOrders: ReadonlySet<string>;                  // numbers of web orders with cancelled pieces
  returns: readonly { id: string; orderNumber: string; customerId: string; creditNoteId?: string }[];
  notes: readonly { id: string; date: string; createdAt: string }[];
}): { byReturn: Map<string /* return id */, number /* points */>; cancels: StoredPoint[]; unfinished: StoredPoint[] }
// 1. returns with a note, oldest note first: take the last free entry that fits   2. entries after a return's credit without a note, or not in cancelledOrders -> unfinished   3. the rest -> cancels

// post-selling.ts
/** Points a cancel gave back: Dr 2300 / Cr 2410. postPoints still gives nothing for "restore" (a return's points post with its note). */
export function postCancelledPoints(entry: PointEntry): Posting
/** As today. With `paidWithPoints`, a difference up to POINTS_ROUNDING_MINOR goes to 6000, on the side that balances. */
export function postCreditNote(note, creditIssued, pointsRestored, paidWithPoints = false): Posting
const POINTS_ROUNDING_MINOR = 101; // one point (₹1) and one paisa

// customer-return.ts, refund(): the money refund keeps `before`; only the points get the cancelled value too
previouslyReturnedValue: r2(before + cancelledValue)   // cancelledQty x unitPrice over order.lines; 0 for a till sale

// orders/data.ts, cancel: previouslyReturnedValue = before + the refund.value of this order's refunded returns
```
- `posting.ts` calls `splitRestores` once. `paidWithPoints` is true when the web order's payment, or a points tender of the till sale, is above zero. A credit note without a return keeps today's path.
- `orders/data.ts` reads the returns inside the order queue, before it writes.
- The seed has no "restore" entry, so its journals do not change.

**AC**
1. Every row of the examples table is exact, and no journal posts the same entry twice.
2. After everything is posted, 2300 is 0 for an order that is fully cancelled, whether in one step or three, also for amounts that do not divide.
3. Two and three returns on one day each take their own points, also when the numbers are equal; a cancel between them does not disturb them.
4. Cancel then return, and return then cancel: together never more points than were spent, and exactly all of them when nothing is left of the order. Earned points are taken back in the same way.
5. The till: two partial returns of one sale on one day both post.
6. ₹1.01 off with points is posted with a 6000 line; ₹1.02 off, or one paisa off without points, is refused as today.
7. Entries stored before this story follow AC 1 and 3. A half-saved return, or a left-over entry of a till sale, is an exception, not a cancel.
8. Posting twice adds nothing. A closed or locked month shows the cancel's points as an exception. An amount already posted does not change.
9. The points check (2410 against customers' points) shows no difference after a cancel, apart from expired points, as today.

**Known limit:** when part of an order is cancelled and the rest is shipped, up to ₹1 of rounding can stay in 2300 for that order, because the cancel gives whole points.

**More accepted limits (26 Dec, from the edge tests):** a return that gave back neither store credit nor points takes the points of an earlier cancel of the same order and day, so that cancel's amount stays in 2300 (only orders saved before this story, or a line priced at ₹0); two returns with different points saved in the same millisecond swap their points, and both credit notes then show as exceptions; a half-saved return paid only with points, on an order with cancelled pieces, posts as a cancel.
**Verify:** `pnpm --filter @enzi/domain exec vitest run src/finance src/sales && pnpm --filter web exec vitest run src/modules/money src/modules/selling && pnpm --filter web typecheck`
**Wave 3, Dev D, after .15, next to .7** (no shared files; .8 comes later). Points: D 10. **Totals: 16 stories, 25 points.** To balance, .7 and .8 can go to Dev C, whose .14 waits for them anyway: C 7, D 8.
**ADR candidate:** "Points given back by a cancel leave customer advances; a part-point difference goes to loyalty expense."
**For the accountant** (default: yes): may differences up to ₹1.01 on a credit note go to 6000 Loyalty points expense?

## 4. Order
| Wave | Dev A | Dev B | Dev C | Dev D |
|---|---|---|---|---|
| 1 | .1 (2) | .2 (2) | .4 (2) | .5 (2) |
| 2 | .6 (1) | .3 (1) | .9 (1) | .15 (3) |
| 3 | .11 (2) | .12 (1), .13 (1) | .10 (1), .7 (1) | .16 (3) |
| 4 | | | .8 (1) | |
| 5 | | | .14 (1) | |
| Points | 5 | 5 | 7 | 8 |

Dependencies: .8 after .7 (the page's store is built from the numbers .8 removes); .14 after all. No two stories in one wave touch the same file. .2 and .3 stay with one developer because both change `packages/ui`. About 5 to 10 edge tests for a 1-point story and 10 to 20 for a 2-point story.

**Docs only, by the orchestrator, no story:** E8 R5 (`e8-chart-of-accounts.md:48`): replace "Bring back always allowed." with "Bring back is allowed, except under a retired heading: bring the heading back first." The code already does this (`D/finance/chart.ts:114`).

**ADR candidates:** (1) a full storage is reported by the storage layer, not by each screen; (2) membership: the page goes, two numbers become policies, the point value and expiry stay fixed because old records read them again.

## 5. Not built
**Already done; mark `[x]`:**
| Follow-up | Where it is |
|---|---|
| Supplier scorecard rules (B1-34) | On time in full, QC pass, claims and lead-time variance: `D/procurement/supplier-performance.ts:24-68`; used at `W/modules/buying/reports/aggregate.ts:24` |
| Late PO attention item (B1-21) | `W/modules/attention/engine.ts:255-285`, kind `late-po` |
| Lead days on the price list | `D/procurement/price-list.ts:18`. The MOQ round-up half moves to E34 |
| Landed cost on a garment line without sizes posts but is left out of cost | It can no longer post: `landedSplit` refuses with the same check the cost uses (`W/modules/money/landed-costs/data.ts:191-192`), and both ways of posting call it (`data.ts:328-329`, `W/modules/money/posting.ts:259-260`). A receipt without sizes is refused too (`D/procurement/receipt.ts:142`) |
| Policies and rights write back old values with two tabs | A policy save writes one limit (`W/data/policies.ts:41-55`); a rights save applies only the ticks to what is stored now (`W/modules/settings/role-edit.tsx:58-76`). Only defect types had the fault (E38.6) |
| Adjustments and counts without a reason | Adjustments always store one (`D/stock/adjustment.ts:52-69`); counts cover ready stock only and store one (`D/stock/count.ts:23,137-153`) |

**Close without building** (the default; see FQ5 to FQ7):
| Follow-up | Why |
|---|---|
| One batch deciding two items of the same SKU from bins | No screen can send such a batch: the queue sends one item (`inspection-queue.tsx:40`) and the receipt one per place, owner and state (`stock/inspection/data.ts:46-50`). Fix it together with a "decide all" button, if you ever want one |
| Today count downloads 143 KB | It loads after the page is ready (`W/shell/sidebar.tsx:24`) and only once per visit. The count needs every module's data to be right |
| Demo: PO-IN-000224 says "materials issued" | Only the sample data is odd; the app corrects the status on the first report. A change breaks 11 tests |
| Demo: GRN-000012 has no stock movements | Sample data only, and not alone: 15 of the 17 posted sample receipts have no movements of their own. Adding them breaks stock and cost tests. Receipts posted in the app do move stock |

## 6. Needs the founder or accountant (not in this epic)
1. **Supplier returns on the statement and aging** (ADR-217): the books lower what we owe, the statement does not. Either every return counts as a credit, or only a credit or debit note does. Also check that a return plus a debit note for the same goods does not count twice.
2. **Late freight on fabric that was partly used:** the cost stays in stock (buy 100 m, use 40 m, then ₹1,000 freight: ₹400 has no stock behind it).
3. **Import IGST that cannot be recovered:** posted to inventory, but not in the average cost.
4. **Rounding on returns paid partly with points** (E38.16): differences up to ₹1.01 on a credit note go to 6000 Loyalty points expense. Default: yes.
5. **CI actions to the Node 24 versions:** needs your OK and an ADR (R7).

## 7. Questions for the founder (the default is used unless you say otherwise)
| # | Question | Default |
|---|---|---|
| FQ1 | Keep a Membership rules page? | No. The founding multiplier (2) and the number of founding members (500) move to Policies and start to work. Numbers saved on the old page were never used and are not carried over |
| FQ2 | May the value of a point (₹1) or the expiry (12 months) be changed on screen? | No. Both would change old records: posted loyalty amounts and points people already have |
| FQ3 | An MRP cut that puts a bundle above its items' MRP: refuse or warn? | Refuse, as the import does. Lower the bundle price first |
| FQ4 | Must staff choose a defect type when rejecting a customer return? | No. The customer's own reason is kept with the goods |
| FQ5 | The Today count: keep it exact, or show the last known number to save 143 KB? | Keep it exact |
| FQ6 | Correct the two oddities in the sample data? | No |
| FQ7 | Fix the same-SKU batch now, although no screen uses it? | No, only together with a "decide all" button |
