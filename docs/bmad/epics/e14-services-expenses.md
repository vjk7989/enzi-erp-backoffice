# Epic E14: Services and expenses: service orders, bills without a PO, direct expenses

Status: inception done (2026-12-19). Founder approval pending. Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track B (Buying), third epic. ADR range 160-189. E12 used ADR-164 to ADR-168, so this epic uses **ADR-169 to ADR-172** (`docs/tracks/track-B-buying.md:5,14`).
Initiative row: `docs/bmad/initiative-back-office.md:69`. Size is **M**, it depends on E8 (on main), and it absorbs Bigcapital BC-4 plus Ginesys gap rows B12-B14, X10 and F4 (`docs/benchmark/census/ginesys/gap-matrix.md:100-102,174,187,243`). The plan has **5 stories and 12 points**, which fits inside M.
Founder answers that apply (`initiative-back-office.md` §5):
- Q4 (which services ENZI buys, and whether sourcing raises a service PO first) has no answer yet. It gets labelled demo defaults (§2.5, §8).
- Q7: no new library. E14 adds no dependency.
- ADR-075 is binding:
  - service orders reuse the PO list, form and detail;
  - a bill without a PO is one form;
  - direct expenses get one list, one form and one detail page.
  The only domain rules protect money or tax: expense accounts, input GST, the approval limit on bills without a PO, the over-done check, and the posting balance.

**Line numbers** come from `main` at `26e7aafe`. E12 (`track/b-e12`, not yet merged) changes `purchase-order.ts` (`budgetId` at `:162`, and `submitOrSend`/`amendOrder` gain `overBudget`), `po-form.tsx` and `po-detail.tsx`. **E14 builds on `track/b-e14`, cut from `track/b-e12`.** Before each brief, the developer re-maps lines by symbol name.

## Cross-track files (ask before the stories that touch them)
| File | Owner area | E14 change | Story |
|---|---|---|---|
| `packages/domain/src/masters.ts:171-194` | shared domain master | Additive only. `MATERIAL_KINDS` gains `"service"`, and `MaterialSchema` gains the optional `expenseAccount` (4 digits). Stored rows still parse. | E14.1 |
| `packages/domain/src/finance/post-buying.ts:103-165` | finance domain (track F / main) | Additive branch in `postSupplierInvoice` for `po.kind === "service"`. The goods path stays byte-for-byte the same, and so do its tests. **`money/posting.ts` does not change**, because the runner already calls `postSupplierInvoice` with the PO (`posting.ts:182-189`). | E14.1 |
| `apps/web/src/data/seed/materials.json` | shared seed (E16 / making read it) | Append 3 service rows, 44 → 47 (§3.2). Spec edits are in §7. | E14.1 |
| `apps/web/src/modules/money/payables/page.tsx:64` and `payables/grni.tsx:22-30` | payables part of Money (track B for E13/E14, shared with F) | Additive: a header link "Direct expenses", and GRNI skips service orders. | E14.3, E14.5 |

**Not touched (checked):**
- `money/posting.ts`: the expense journal posts itself through `postJournals`, the same way the opening balances do (E9.3, `money/opening/data.ts:31-55`). The runner never sees the `expense` source type.
- `shell/nav.ts`: Expenses opens from Money › Payables. The E8 precedent `/money/books/chart` has no nav entry either.
- `shell/links.ts`: a local `expenseHref` follows the E9.3 precedent (`money/books/detail.tsx:93`).
- `production/*`.
- Receipt screens: `canReceive` changes only in the domain, and its callers stay as they are.

Optional one-liners to do later, outside E14:
- `posting.ts` `HREF_KIND` gains `expense: …`, so the journal detail links back to the expense.
- A nav "Expenses" entry. This changes `money-access.edge.test.tsx:36-47`.

**Main session rulings on the cross-track files (2026-12-19):** all four are approved, additive.
1. `post-buying.ts`: E18.2 (main) adds `postJobberBill` right after `postSupplierInvoice` and appends account 1330 at the end of `STARTER_CHART` in `books.ts` (39 system accounts, 47 seeded). The service branch goes inside `postSupplierInvoice` only. `track/b-e14` rebases onto main once E18.2 lands (main says when). If E14 adds an expense account, append it after 1330 and pin the counts to the true values then.
2. `masters.ts` / `materials.json`: production reads materials (E17.1 `productionNeeds`, suggested-buy "For production"). A "service" material must never appear as a BOM shortage or a suggested buy. The test writer covers this, and E14.1 also re-runs `src/modules/making`, `src/modules/buying/suggested-buys` and `packages/domain/src/production`.
3. E9.4 (main): `closePeriod` refuses until opening balances are posted. Any E14 test that closes a period posts opening balances in its setup (pattern: `periods.edge.test.tsx` `openBooks()`).
4. Payables and GRNI: no overlap.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Bigcapital purchases (`docs/benchmark/census/bigcapital/purchases.md:14-22,39-44`; AGPL, logic studied from our notes, no code copied) | A bill line without an item needs a description and an **expense account**. The bill posts "Cr A/P total; Dr inventory or the expense account per line; Dr input tax". **Expenses (direct, no A/P)**: the fields are payment account, date, ref, payee and category lines (expense account, amount, description), and the expense is published once. The rules are total > 0 and expense accounts must be the expense type. Publishing posts "Cr payment account; Dr each expense account". Edits are blocked once the expense is posted. |
| Ginesys gap matrix (`gap-matrix.md:100-102,174,187,243,299`) | B12 Service Order (cancel is an action), B13 Service Invoice ad hoc or against a document ("one bill form: from a service PO or with expense lines"), B14 Service Debit Note, F4 expenses without a bill ("rent, courier, staff claims with manager check"). F-Q4 is the founder question. |
| Procurement research (`ginesys/research-procurement.md:64,197,221`) | "Shoots, freight forwarders, printers, packaging design are real spend outside goods." Automated: a PO kind `service` with no receipt; **"confirm done" replaces the GRN, then a 2-way match.** |
| E8 (`docs/bmad/epics/e8-chart-of-accounts.md:74`, §2.5 D3) | "Bills without PO / direct expenses to founder accounts: E14." The seeded founder accounts are 6310 Store rent, 6320 Store staff salaries, 6330 Store electricity, 6410 Marketing, 6420 Shipping and courier, 6500 Bank charges (headings 6300 and 6400 cannot be posted to). Journal lines carry an optional store `locationId` (R7), so store P&L picks up tagged expense lines. |
| ENZI-ERP-V1 reviews (`docs/benchmark/census/enzi-erp-v1-review*.md`) | There is no services or expense module to port (grep finds no E14 entry). Nothing to take. |
| Track B notes (`track-B-buying.md:6,27`) | E14 shares the payables part of Money with track F, so changes stay additive and each story rebases before it merges. |
| Supplier seed (`apps/web/src/data/seed/suppliers.json`) | PackCraft Bhiwandi (`sup-packcraft`, INR, "Net 30 days", MSME small) can sell design services. Blue Harbour (`sup-harbour`, forwarder, SGD) is already covered by landed cost, so E14 does not use it for freight (no double count). There is no supplier for photography or courier, so those run as direct expenses with a free-text payee. |
| HSN seed tests (`stock/tax/hsn-seed.test.ts:23`, `hsn-seed.edge.test.ts:29-38`) | Every material HSN must be in the HSN master. **Service seeds therefore carry no `hsn`.** SAC codes stay out (E2 §2.4). |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) A service is a material of kind `service` with an expense account. A service order is a PO of kind `service`.** The PO form, list, detail, print, approval rules and invoice match all work on material lines, so reusing them costs a few filters instead of a new document. `PO_KINDS` gains `"service"`. `PoLine` gains the optional `accountCode`, copied from the service when the line is saved, so posting needs no materials lookup.
- **(b) "Confirm done" replaces the receipt.** It raises `receivedQty` on service lines. There are no receipts, no stock movements and no GRNI. `matchInvoice` then compares order, done and billed (a 2-way match) without any change. `canReceive` is false for service orders.
- **(c) Service invoices post the billed value straight to the line's expense account,** inside `postSupplierInvoice`: no GRNI and no price variance. The IN/SG intercompany tail is unchanged (Singapore pays every supplier).
- **(d) A bill without a PO is one form. It writes a service record (a service PO already Done, status `received`) and its matched invoice together.** Everything after that is the existing flow: finance approves, the runner posts (ruling c), payment runs pay, and ageing and the MSME rules apply. So `posting.ts`, payment runs and ageing do not change. **Money guard:** a bill whose service record would need PO approval under the approval rules is refused, and the user is sent to a service order.
- **(e) A direct expense posts at save.** "Record and post" checks everything and posts the journal through `postJournals` (source `expense`), then saves the record. There are no drafts. A mistake is corrected by reversing the journal (Money › Journals), and the expense then shows "Reversed". New store `money-expenses` v1.
- **(f) Store versions:** `purchase-orders` stays v2, `materials` stays v2 and `supplier-invoices` stays v1. Every new field is optional, and every enum only gains a value.
- **(g) No new permission.** Service orders use `po.raise`/`po.transition`. Bills use `invoice.match` (sourcing, finance, founder) to record and `invoice.decide` to approve. Expenses use `money.post` (finance, founder); the auditor reads. Services in the materials list use `material.manage`. No access-matrix test changes.

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| PO kinds and lifecycle | `packages/domain/src/procurement/purchase-order.ts:43-45` (`PO_KINDS = ["goods","job-work"]`), `:24-27` (lifecycles), `:164-175` (`isJobWork`, `poStatusLabel`, `poLifecycle`) | Job-work is the precedent for a second kind: optional `kind`, its own labels, lifecycle and NEXT table. |
| PO line | `purchase-order.ts:49-64` | `materialId` and `uom` are required, plus `receivedQty`/`invoicedQty`. There is no account. |
| Receiving rules | `purchase-order.ts:232-256` (`lineRemaining`, `lineMaxReceivable`, `withinTolerance`, `RECEIVABLE`, `canReceive(po: Pick<status>)`), `:290-292` `statusAfterReceipt`, `:283-287` `attentionKind` | `canReceive` callers: `receipts/data.ts:119`, `receipt-form.tsx:74,76`, `receipt.ts:94`, `attention/engine.ts:171`, `po-detail.tsx:342`, `handheld/receive-goods/receive-goods.tsx:41`, `warehouse/arrivals/arrival-form.tsx:41`. They all pass the whole PO, so adding `kind` to the `Pick` compiles without changing a caller. |
| Transitions | `purchase-order.ts:309-340` (`NEXT`, `NEXT_WORK_ORDER`, `nextStatuses`, `canTransition`), `:378-389` `cancelOrder` (partly-received → closed) | |
| Approval wiring | `purchase-order.ts:401-419` (`approvalDocument` → "po" unless job-work; `poRequiredLevels` = the total **with tax** in ₹ against the rules; `submitOrSend`) | Seed rules: PO ≥ ₹2,00,000 → founder; ≥ ₹10,00,000 → founder then finance (`seed/buying/approval-rules.json`). |
| Material master | `packages/domain/src/masters.ts:171-195` (`MATERIAL_KINDS`, `MaterialSchema`) | Store `materials` v2 (`buying/materials/data.ts:8-13`). Form: `material-form.tsx:62` (kind state), `:167-179` (kind Select), `:210` (HSN). List: `materials-list.tsx:13` (`KIND_CHIPS`), `:54`. |
| PO form | `apps/web/src/modules/buying/purchase-orders/po-form.tsx:54` (`LineForm`), `:117-140` (`toFields`, sets `kind` only for job-work), `:268-269` (`?kind=` param), `:332-336` (`pickMaterial`), `:359` (number), `:386-410` (save: `amendOrder` / `submitOrSend` with `kindOf`), `:426` (subtitle), `:552` (line picker `(x.kind === "garment") === jobWork`), `:658` (component picker, not garment) | Service materials would leak into goods pickers without a filter change. |
| PO detail | `po-detail.tsx:76-88` (`NEXT_STEP_WORK_ORDER`, `NEXT_STEP`), `:240-241` (step by kind), `:289-300` (`copyOrder` keeps `kind` only for job-work), `:336-342` (`receiveAllowed`, `canRecordInvoice` = something received), `:394-412` (late card, receive gated), `:486-560` (header actions), `:640` (`WorkOrderComponents` panel), `:755` (`IssueMaterialsDialog` mount) | The work-order panel and dialog (`work-order-panel.tsx`, 110 lines) are the pattern for a kind-specific dialog. |
| PO list | `po-list.tsx:46` (work-orders filter), `:107` (Work order pill), `:148-165` (header buttons, gated by `po.raise`) | |
| Supplier invoice | `packages/domain/src/procurement/supplier-invoice.ts:12-41` (required `poId`, line `poLineId`), `:94-129` `matchInvoice` (uses `receivedQty` from the PO line), `:146-154` `runMatch`, `:166-202` `transitionInvoice` | Store `supplier-invoices` v1 (`buying/invoices/data.ts:8-14`); `useCreateInvoice` + `syncPoInvoiced` `:27-48`. |
| Invoice form | `buying/invoices/invoice-form.tsx:52-53` (`billable` = some `receivedQty > 0`, so done service orders qualify as is), `:140-145` (MSME pay-by from the last receipt, else the invoice date), `:162` (`nextNumber("INV", …)`), `:182-186` (duplicate check, sentence "This supplier invoice number is already recorded.") | Unchanged. Service orders bill through it. |
| Invoice list | `buying/invoices/invoice-list.tsx:88-95` (PageHeader actions, `canMatchInvoice`) | |
| Invoice posting | `packages/domain/src/finance/post-buying.ts:103-165` | Goods: Dr 2100 GRNI from receipts, Dr 1400 tax, ± 5100 PPV, ± 6900/4900 drift, Cr 2500 (IN) / 2000 (SG), plus the SG IC draft Dr 1250 / Cr 2000. **A service order has no receipts, so today everything would fall into 5100.** |
| Posting runner | `apps/web/src/modules/money/posting.ts:182-189` (approved/paid invoices → `postSupplierInvoice` with the PO) | **Not changed.** |
| Direct journal posting | `apps/web/src/modules/money/data.ts:89-127` `postJournals` (serial queue, `money.post`, `validateJournal` with live chart and store ids, `postingRefusal`, once per source key); `money/opening/data.ts:31-55` (own queue, then `postJournals`) | The pattern for expenses. |
| Chart | `packages/domain/src/finance/books.ts:42-80` (`STARTER_CHART`); `finance/chart.ts:41` `chartFrom`; `money/chart/data.ts:20-31` (`useChart`, `storeIdsOf`); `finance/opening.ts:17` `openingAccounts(chart)` (picker-helper precedent) | Seed `seed/money/accounts.json`: 45 accounts, including 6310/6320/6330/6410/6420/6500 (`operating-expense`). |
| Journal | `finance/journal.ts:7-17` (line `locationId?`), `:36-60` `validateJournal`, `:172-174` `sourceKey`; `isReversed` | |
| GRNI report | `money/payables/grni.tsx:22-30` (`grniRows`: every non-draft PO line, received − invoiced) | Done-but-unbilled services would show here, so E14 excludes them. |
| Payables page | `money/payables/page.tsx:64` (PageHeader, no actions) | |
| Permissions | `packages/domain/src/access.ts:47` `po.raise`, `:48` `po.transition`, `:51` `invoice.match`, `:52` `invoice.decide`, `:66` `material.manage`, `:102` `money.post` | E14 adds none. |
| Numbering | `masters.ts:215-225` `nextNumber(prefix, existing)` → `PREFIX-000001` | |
| Dates | `@enzi/domain/dates` `localToday()` | Every "today" check uses it. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

**R1 Services in the materials list.**
- `kind: "service"` with a required (for services) **Expense account**: an active, non-heading account of type `expense` and sub-type `operating-expense` (`expenseAccounts(chart)`, §3.1).
- Material form, when Kind = Service: the field "Expense account" `m-expense`. Empty gives **"Choose the account this service is charged to."**
- Services carry no HSN in the seed.

**R2 Service order lines (money: the right account).** `serviceLinesProblem(po, materialOf)`:
- On a service order, a line whose material is not a service gives **"{name} is not a service; a service order only takes services."**
- A service without an account gives **"{name} has no expense account. Set one on the service first."**
- On a goods or job-work order, a service line gives **"{name} is a service; put it on a service order."**
- `serviceAccounts(lines, materialOf)` copies `accountCode` onto each service line. It runs at every save of a service order.

**R3 Service order lifecycle.**
- `SERVICE_LIFECYCLE = ["draft","sent","received","closed"]`.
- `poStatusLabel` for a service: `received` → **"Done"**, `partly-received` → **"Partly done"**. Every other status keeps its label.
- `NEXT_SERVICE = { ...NEXT, sent: ["cancelled"], confirmed: [], "in-production": [], shipped: [], "materials-issued": [] }`. So `partly-received` → closed (cancel the remainder) and `received` → closed, as today.
- `canReceive` is false for a service order.
- `attentionKind` for a service returns only `"late"` or `null` (no short/over cards).
- Approval: `approvalDocument` stays "po", so the seed rules apply on the total with tax.
- Worked:
  - PackCraft, "Packaging design" 3 × ₹40,000 at 18 % = ₹1,20,000 + ₹21,600 = **₹1,41,600**. It goes out at once ("PO-IN-0002xx sent to PackCraft Bhiwandi.").
  - 6 × ₹40,000 = ₹2,40,000 + ₹43,200 = **₹2,83,200**. It waits for the founder (the existing rule).

**R4 Confirm done (money: no over-billing base).** `confirmDone(po, done: {lineId, qty}[], user, at, note?)`, allowed on a service order in `sent` or `partly-received`. Sentences:
- not a service: **"Only a service order is confirmed as done."**
- wrong status: **"{number} is {label}, so nothing can be confirmed as done."**
- without `po.transition`: **"You cannot confirm work on this order."**
- all quantities 0 or missing: **"Enter how much was done."**
- a negative quantity: **"A quantity cannot be negative."**
- received + qty above `lineMaxReceivable`: **"Line {n}: {received+qty} done is more than the {ordered} ordered."**

Effect:
- `receivedQty += qty` (round2), and `status = statusAfterReceipt(lines)`.
- History (newest first) gets **"Confirmed done: {qty} of {ordered} on line {n}"**, with parts joined by "; " and " ({note})" added when there is a note.

Worked on the 3-design order:
- 2 gives "Partly done" and "Confirmed done: 2 of 3 on line 1".
- Then 1 gives "Done".
- 4 at the start gives "Line 1: 4 done is more than the 3 ordered."
- 0 gives "Enter how much was done."

**R5 Service invoice posting (money).** In `postSupplierInvoice`, when `po.kind === "service"`:
- every invoice line's PO line must have `accountCode`, else **"{po.number} line {n} has no expense account."**;
- `ap = convert(billed + tax)` and `taxBook = convert(tax)` as today;
- the expense debits are `allocateUnits(lineForeign[], ap − taxBook)`, one Dr per line to its `accountCode` (memo `poLineId`), then Dr 1400 `taxBook` (when > 0), then Cr payable `ap`;
- there is no 2100, no 5100 and no drift line, and the debits always equal the credit;
- the SG intercompany draft is unchanged.

Worked:
- Invoice for 2 done at ₹40,000 (IN): **Dr 6410 ₹80,000.00 · Dr 1400 ₹14,400.00 · Cr 2500 ₹94,400.00**, plus SG Dr 1250 / Cr 2000 at the INR→SGD rate of the invoice date.
- Billed at ₹42,000 instead: the match gives "difference" (₹4,000). Approving needs the existing note. The posting is **Dr 6410 ₹84,000.00 · Dr 1400 ₹15,120.00 · Cr 2500 ₹99,120.00**, and the whole billed value goes to the expense.
- Goods invoices post exactly as today.

**R6 Bill without a PO (one form; money guard).** `billWithoutPo(input, ctx)` returns `{ po, invoice }` or a sentence.
- Who: `invoice.match`, else **"Only sourcing, finance or the founder can record a bill."**
- The supplier must be active, else **"{supplier} is on hold, so no new bill can be recorded."**
- The supplier ref must be filled (schema sentence "Enter the number on the supplier's invoice"). The same supplier and ref (trimmed, case-insensitive) gives **"This supplier invoice number is already recorded."** (the existing sentence).
- A bill date after `localToday()` gives **"A bill cannot be dated after today."** A due date before the bill date gives **"The due date cannot be before the bill date."** The MSME limit uses the existing `msmeDueProblem` (pay-by counted from the bill date).
- Lines: at least one ("Add at least one line"). Each line needs a service with an account (R2), qty > 0 ("Enter a quantity above zero") and rate > 0 (**"Enter a rate above zero."**).
- The currency is the supplier's. `fxRate = latestRateToInr`, and none gives **"Add the {CCY}→INR rate first."**
- **Approval guard:** if `poRequiredLevels(record, rules, kindOf)` is not empty, the bill is refused with **"This bill comes to ₹{totalInr} with GST, which needs approval ({levels}). Raise a service order and send it for approval instead."**
  - Worked: 1 × ₹1,69,400 at 18 % = ₹1,99,892 is allowed.
  - 1 × ₹1,69,500 = ₹2,00,010 is refused, with "… ₹2,00,010 with GST, which needs approval (founder). …".
- The service record that is built:
  - `kind "service"`, `status "received"`, number `nextNumber(PO-IN|PO-SG)`;
  - `purpose "Bill {ref}"`, `orderDate = billDate`, the supplier's terms;
  - `deliverToId` = the place chosen on the form;
  - lines with `receivedQty = invoicedQty = qty`, `tolerancePct 0`, `dueDate = billDate`, `accountCode`;
  - charges 0, `approvedTotalInr = totalInr`;
  - history **"Recorded from bill {ref} without a purchase order"**.
- The invoice that is built: `nextNumber("INV")`, status **`matched`**, one line per record line, and the history line **"{user} recorded the bill {ref} without a purchase order."**
- Worked: PackCraft bill PC/2627/0412, 1 × Packaging design at ₹60,000, 18 %, gives **₹70,800**. Toast: **"Bill INV-0000xx recorded. Its service record is PO-IN-0002xx."** After finance approves and posts: **Dr 6410 ₹60,000.00 · Dr 1400 ₹10,800.00 · Cr 2500 ₹70,800.00** (+ SG IC).

**R7 GRNI excludes service orders.** `grniRows` skips `kind === "service"`, because services never touch 2100.

**R8 Direct expense record (money and tax).** Fields: company, date, paid to, reference (optional), paid from, store (optional), lines (account, what for, amount before GST, GST %). Sentences:
- **"Say who was paid."** (payee trimmed, 1-80)
- **"Choose the account it was paid from."**
- **"Choose the date."** · **"An expense cannot be dated after today."** (`localToday()`)
- **"Add at least one line."** · line: **"Choose an expense account."** · **"Say what it was for."** · **"Enter an amount above zero."** · **"Use at most 2 decimals."**
- GST % ∈ {0, 5, 18, 40} (E2 slabs). On a Singapore expense, GST > 0 gives **"Singapore expenses carry no GST."**
- A store on a Singapore expense gives **"Only an India expense can name a store."**

Lists:
- "Paid from" = `paidFromAccounts(chart)`: active, non-heading, sub-type `cash`, except the system clearing accounts 1110, 1120, 1130, 1140. On the seed that is **1100 Bank only**, preselected.
- "Account" = `expenseAccounts(chart)` (R1). On the seed: 6000, 6100, 6200, 6310, 6320, 6330, 6410, 6420, 6500.

Who: `money.post`, else **"Only finance or the founder can record an expense."**

**R9 Expense journal (money).** `expenseDraft(e, currency)`:
- source `{ type: "expense", id, key: sourceKey("expense", id) }`, date = expense date, memo `"{number} {payee}"`;
- one Dr per line to its account, `toMinor(amount)`, memo = what for, `locationId = storeId` when set (expense lines only);
- then Dr 1400 `toMinor(Σ gst)` when > 0;
- then Cr paid-from = **the sum of the debits** (always balanced).
- Line GST is `round2(amount × pct / 100)`.

Worked:
- Studio Lumen, lookbook shoot, ₹45,000 at 18 % on 6410: **Dr 6410 ₹45,000.00 · Dr 1400 ₹8,100.00 · Cr 1100 ₹53,100.00**.
- Bandra electricity, ₹12,400 at 0 %, store Bandra: **Dr 6330 ₹12,400.00 [loc-store-bandra] · Cr 1100 ₹12,400.00**. Store P&L: Bandra expenses rise by ₹12,400.
- ₹999.99 at 18 % gives GST ₹180.00 and total ₹1,179.99.
- SG courier SGD 85.00 on 6420: **Dr 6420 S$85.00 · Cr 1100 S$85.00** in the SG book.

**R10 Record and post (one step).**
- `recordExpense` runs in its own queue:
  1. fresh reads;
  2. R8 checks;
  3. `nextNumber("EXP-IN" | "EXP-SG")`;
  4. `postJournals([draft])`, where any refusal (closed period, unknown account, store) comes back as its sentence and **nothing is saved**;
  5. save the record with `journalNumber`.
- Toast: **"EXP-IN-000001 recorded and posted as {JE number}."**
- No edit and no delete. When its journal is reversed, the expense shows **"Reversed"** (via `isReversed`), with "Reverse it in Money › Journals to correct it." on the detail page.

### 2.2 Constraints
- No version bump on any store (ruling f). New store `money-expenses` v1, with `seed: []`.
- `money/posting.ts`, `shell/nav.ts`, `shell/links.ts`, production and receipt screens are unchanged.
- All UI comes from `@enzi/ui`. No new component.
- Every date check uses `localToday()`.

### 2.3 Done when
- Sourcing raises a service order, confirms work done in parts, records the invoice against it, and finance approves it. Posting puts it on the expense account.
- Sourcing or finance records a bill without a PO below the approval limit and it flows like any invoice. Above the limit, it is refused with the R6 sentence.
- Finance records a direct expense that posts at once, optionally against a store. Store P&L shows it.
- One e2e covers the happy paths and the key refusals. The epic gate is green.

### 2.4 Out of scope (YAGNI)
- Service debit notes (gap B14). The existing debit-note screen works on any PO; a service-specific variant waits for E13.
- Staff expense claims with a manager check (F4 second half; FQ4). Recurring expenses. Expense attachments. Editing or deleting an expense.
- TDS on services (E20). SAC codes and blocked input credit (ITC) on expenses. Reverse charge.
- Bills without a PO above the approval limit (they use a service order). A supplier kind for services. New UOMs (day, job).
- Paying from IN for Indian service vendors (Singapore pays every supplier, as today; FQ8).
- A nav entry for Expenses. Journal → expense back-link (`posting.ts`). A "Services" chip on the materials list.

### 2.5 Demo defaults (labelled "demo default, ENZI to confirm"; the founder can change them)
- D1 (Q4 which services): packaging design, product photo shoots, courier, plus store running costs paid directly (rent, electricity).
- D2 (Q4 service PO first?): sourcing raises a service order for planned work. One-off bills under the approval limit go through "Bill without a PO". Small paid-at-once costs are direct expenses.
- D3: a bill without a PO that would need approval is refused and goes through a service order.
- D4: only finance and the founder record direct expenses, and the entry posts at once.
- D5: paid from the bank (1100) or any cash account the founder adds. Tills and clearing accounts are never offered.
- D6: input GST on expenses goes to 1400 at the line's slab. Singapore has none.
- D7: the service's billed value is the expense; a price difference is accepted with a note, as for goods.

## 3. Data

### 3.1 Domain
`packages/domain/src/masters.ts`:
- `MATERIAL_KINDS` gains `"service"` (appended).
- `MaterialSchema` gains `expenseAccount: z.string().regex(/^\d{4}$/).optional()`.

`packages/domain/src/procurement/purchase-order.ts`:
- `PO_KINDS` gains `"service"`.
- `PoLineSchema` gains `accountCode: z.string().regex(/^\d{4}$/).optional()`.
- `isService`, `SERVICE_LIFECYCLE`, and the service branches in `poStatusLabel`, `poLifecycle`, `nextStatuses`, `canReceive` (`Pick<"status"|"kind">`) and `attentionKind` (R3).
- `serviceLinesProblem`, `serviceAccounts` (R2), `confirmDone` (R4).

`packages/domain/src/finance/post-buying.ts`: the service branch in `postSupplierInvoice` (R5).

`packages/domain/src/procurement/service-bill.ts` (new): `billWithoutPo(input, ctx, { rules, materialOf, existingInvoices, poNumbers, invoiceNumbers, rates, today })` (R6).

`packages/domain/src/finance/expense.ts` (new):
- `ExpenseLineSchema`, `ExpenseSchema` (`{ id, createdAt, updatedAt, number, companyId, date, payee, reference?, paidFrom, storeId?, lines[], journalNumber, by }`) with the R8 sentences;
- `GST_SLABS = [0,5,18,40]`;
- `expenseTotals(e) → { amount, gst, total }`;
- `expenseProblems(input, { today }) → string[]`;
- `expenseAccounts(chart)`, `paidFromAccounts(chart)`, `expenseDraft(e, currency)` (R9).

### 3.2 localStorage keys and seeds
| Key | Version | Seed |
|---|---|---|
| `enzi:v1:money-expenses` (new, `createWithId`, id `exp-in-000001`) | 1 | `[]` (expenses need their journal, and journals are not seeded) |
| `enzi:v2:materials` | **unchanged (v2)** | +3 rows (below); 44 → 47 |
| `enzi:v2:purchase-orders`, `enzi:v1:supplier-invoices` | **unchanged** | No new seed rows, so PO and invoice counts and the posting runner seed output stay the same. |

Service materials (no `hsn`, `uom: "pcs"`, `needsSample: false`):
| id | code | name | expenseAccount | preferredSupplierId |
|---|---|---|---|---|
| `mat-svc-pack-design` | SVC-PACK-DESIGN | Packaging design | 6410 | `sup-packcraft` |
| `mat-svc-photo-day` | SVC-PHOTO-DAY | Product photo shoot, per day | 6410 | — |
| `mat-svc-courier` | SVC-COURIER | Courier, per shipment | 6420 | — |

### 3.3 Web data
- `apps/web/src/modules/money/expenses/data.ts` (new): `expenseRepo`, `expenseHooks`, `recordExpense(input, ctx)` (own queue, then `postJournals`), `expenseHref(id)` = `/money/expenses/view?id=…`.
- `apps/web/src/modules/buying/invoices/bill-form.tsx` (new) calls `billWithoutPo`, then `poRepo.create`, then `invoiceRepo.create` with the `poId`. If the invoice save fails, the record is removed.

### 3.4 Migration
None. Every schema change is an optional field or an added enum value, so stored rows parse. A browser with stored v2 materials does not see the 3 seeded services: the founder adds one in Materials (Kind = Service + account), or uses Reset demo. This is the same acceptance as E12 ruling (b).

## 4. Screens

### 4.1 Materials (form)
- Kind Select lists "service".
- When Service: the "Expense account" `m-expense` Select (`code · name` from `useChart` + `expenseAccounts`) is required (R1).
- The list shows kind "service" in the Kind column. No new chip.

### 4.2 Service orders (PO list, form, detail)
- **List:** an outline button **"New service order"** → `/buying/purchase-orders/new?kind=service` (gated by `po.raise`), beside "New work order". The number cell shows a `StatusPill` **"Service"** (neutral) next to the number. The status pill uses `poStatusLabel` (Done / Partly done).
- **Form** (`?kind=service`):
  - title **"New service order"**, subtitle **"Choose the supplier and the services. Nothing goes out until you send it."**;
  - the line picker lists only services, labelled "Service"; goods orders exclude services and job-work components exclude services;
  - save runs `serviceLinesProblem` (as a field error on the line) and `serviceAccounts`, then the existing save and send.
- **Detail:**
  - Stepper uses `SERVICE_LIFECYCLE` labels (Draft · Sent · Done · Closed).
  - Step map: draft → "Send to {supplier}"; received → "Close the order"; no "Mark confirmed".
  - Header button **"Confirm done"** for `po.transition` holders on a service order in sent or partly-received. It opens `ConfirmDoneDialog` (`service-panel.tsx`): one row per line, "Ordered {qty} · done so far {qty}", input `done-qty-{i}` defaulting to what remains, optional note `done-note`, and button **"Confirm done"**. Toast **"Work confirmed on {number}."**
  - "Record a delivery" never shows (`canReceive` is false). "Record an invoice" shows once something is done (existing rule).
  - Duplicate keeps `kind: "service"` and the line accounts.

### 4.3 Bill without a PO (`/buying/invoices/bill`, `BillForm`)
- Opened from the Supplier invoices list header: an outline button **"Bill without a PO"** (`invoice.match`).
- PageHeader eyebrow "Buying", title **"Bill without a PO"**, subtitle **"For a one-off service bill. Bigger work needs a service order first."**, back "Buying · Supplier invoices".
- Fields:
  - "Buying company" `bill-company` (IN default);
  - "Supplier" `bill-supplier` (active suppliers);
  - "Number on their bill" `bill-ref`;
  - "Bill date" `bill-date` (`localToday()`);
  - "Due date" `bill-due` (terms, capped by MSME as on the invoice form);
  - "Where the work was done" `bill-place` (active locations, default ENZI head office Mumbai `loc-hq`, or `loc-sg` for SG);
  - lines "Service" `bill-service-{i}`, "Quantity" `bill-qty-{i}`, "Rate" `bill-rate-{i}`, "GST %" `bill-tax-{i}` (default 18 for INR suppliers, 0 otherwise);
  - "Add a line".
- Totals: Subtotal · GST · Total (+ "≈ ₹…" for foreign currency).
- Button **"Record bill"**, disabled while saving. Success routes to the invoice detail with the R6 toast.

### 4.4 Payables page
PageHeader action: a link **"Direct expenses"** → `/money/expenses`.

### 4.5 `/money/expenses` (`ExpensesPage`)
- PageHeader eyebrow "Money", title **"Direct expenses"**, subtitle **"Costs paid straight from the bank, without a supplier bill to approve."**, back "Money · Payables".
- Primary **"Record an expense"** (`money.post`).
- `DataTable`: Number · Date · Company (IN/SG) · Paid to · For (first account "6410 Marketing", plus " +n more") · Store · Total (`formatMoney`, book currency) · a `StatusPill` "Posted" (green) or "Reversed" (grey). Newest date first, then number. A row opens `expenseHref`.
- Empty: **"No expenses recorded yet."** with **"Record rent, courier and other costs paid straight from the bank."**

### 4.6 `/money/expenses/new` (`ExpenseForm`)
- Fields: "Company" `ex-company` (IN default), "Date" `ex-date`, "Paid to" `ex-payee`, "Their reference" `ex-ref` (optional), "Paid from" `ex-from`, "Store" `ex-store` ("Not for a store" default, IN only, hidden for SG).
- Lines: "Account" `ex-account-{i}`, "What for" `ex-desc-{i}`, "Amount before GST" `ex-amount-{i}`, "GST %" `ex-gst-{i}` (hidden for SG).
- "Add a line" and "Remove". Totals line "Amount … · GST … · Total …".
- Button **"Record and post"** (disabled while saving). A refusal shows the sentence and keeps the form.
- Without `money.post`: EmptyState "You can view this but not change it." / "Only finance or the founder can record an expense."

### 4.7 `/money/expenses/view?id=` (`ExpenseDetail`)
- Title "{number} · {payee}", back "Money · Direct expenses".
- `FactRow`: Date · Company · Paid from · Store · Reference · Journal (link `recordHref("journals", journalNumber)`).
- Lines `DataTable` (Account, What for, Amount, GST %, GST). Totals.
- Status pill. When reversed: "Reversed by {JE}". When posted: the hint "Reverse it in Money › Journals to correct it."

Thin routes:
- `app/(console)/buying/invoices/bill/page.tsx`
- `app/(console)/money/expenses/page.tsx`
- `.../expenses/new/page.tsx`
- `.../expenses/view/page.tsx`

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-169: Services are materials of kind `service`; a service order is a PO of kind `service` confirmed as done (E14, 2026-12-19; demo default for Q4).**
  - `MATERIAL_KINDS` gains `service`, and a material gains an optional expense account.
  - `PO_KINDS` gains `service`. PO lines carry an optional `accountCode`, copied at save.
  - "Confirm done" raises `receivedQty`. There are no receipts, no stock and no GRNI, and the invoice match becomes order vs done vs billed with no code change.
  - No store version bumps. The existing approval rules apply.
- **ADR-170: Service invoices post the billed value to the line's expense account (E14, 2026-12-19).**
  - In `postSupplierInvoice`, a service order's lines debit their `accountCode`, allocated so that the debits equal A/P less input GST. There is no GRNI and no price variance.
  - The IN/SG intercompany entries are as for goods. `money/posting.ts` does not change.
- **ADR-171: A bill without a PO writes a Done service record and a matched invoice; above the approval limit it is refused (E14, 2026-12-19).**
  - One form creates both, so approval, posting, payment runs, ageing and the MSME rules work unchanged.
  - A bill that the PO approval rules would send for approval must be raised as a service order.
- **ADR-172: Direct expenses post at save through `postJournals` (E14, 2026-12-19; demo default for Q4).**
  - New store `money-expenses` v1, `money.post` only. Paid from the bank or a founder cash account, never tills or clearing accounts.
  - Lines go to operating-expense accounts with input GST to 1400 (IN only), and an optional store tag feeds store P&L.
  - No drafts, edits or deletes; correction is by journal reversal. Source type `expense` stays outside the posting runner.
  - The entry point is Money › Payables. No nav or links change, following the E9.3 precedent.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit. Web test runs take a light slot (`source /g/enzi-locks-take.sh` … `rmdir /g/enzi-locks/light-$SLOT`). Heavy jobs take the FIFO ticket (`source /g/enzi-heavy-take.sh <name>` / `source /g/enzi-heavy-release.sh`), with `nice -n 19` and `--maxWorkers=1`. Each story runs on the rebased branch right before its merge (ADR-075 add. 2). Under ADR-075 add. 3, a story that changes seeds or shared domain code runs the whole domain suite plus the importing web folders. The whole suite runs once, at the epic gate (E14.5). Edge tests: about 10-20 per story.

### E14.1 Service kind in the domain, confirm done, service invoice posting, service seeds (L)
- **Files:**
  - `packages/domain/src/masters.ts:171-194` (kind + `expenseAccount`). Cross-track.
  - `packages/domain/src/procurement/purchase-order.ts:43-64` (kind, `accountCode`), `:164-175` (`isService`, labels, lifecycle), `:255-256` (`canReceive`), `:283-287` (`attentionKind`), `:309-335` (`NEXT_SERVICE`, `nextStatuses`), plus `serviceLinesProblem`, `serviceAccounts`, `confirmDone` (append)
  - `packages/domain/src/finance/post-buying.ts:103-165` (service branch). Cross-track.
  - `apps/web/src/data/seed/materials.json` (+3 rows, §3.2). Cross-track seed.
  - own tests `packages/domain/src/procurement/service-order.test.ts`, `packages/domain/src/finance/post-service.test.ts`.
- **AC:**
  1. Old materials and POs parse. `MATERIAL_KINDS` ends with "service" and `PO_KINDS` with "service". `expenseAccount` and `accountCode` refuse anything that is not 4 digits.
  2. R2: the three sentences. `serviceAccounts` copies 6410 onto Packaging design lines and leaves goods lines without `accountCode`.
  3. R3: the labels "Done"/"Partly done" apply only to service orders, `SERVICE_LIFECYCLE` holds, `nextStatuses(service sent)` = `["cancelled"]`, and `canReceive` is false for service in every status (goods unchanged). `attentionKind` for a partly-done service is `null` before its due date and `"late"` after it.
  4. R4: the worked 2 → Partly done → 1 → Done; "4 done is more than the 3 ordered"; "Enter how much was done."; the wrong status, kind and permission sentences; the history text.
  5. R5: the worked ₹80,000 / ₹14,400 / ₹94,400 and the ₹84,000 / ₹15,120 / ₹99,120 entries. There are no 2100, 5100 or 6900 lines, debits = credits in every draft, a missing account gives the sentence, and an SGD service order balances after allocation.
  6. Goods invoices: every existing `post-buying` test passes unchanged.
  7. The seed has 47 materials, the 3 services parse with their accounts and none has an `hsn`.
- **Verify:** `cd packages/domain && npx vitest run && cd ../../apps/web && npx vitest run src/data src/modules/buying src/modules/money src/modules/making/tech-packs src/modules/stock/overview src/modules/stock/tax src/modules/attention src/modules/handheld/receive-goods src/modules/warehouse/arrivals` + dstd + std (web folders under a light slot). §7 seed-count edits land with this story.
- **Deps:** E12 merged into `track/b-e12` (E14 branch cut from it). Cross-track OK for `masters.ts`, `post-buying.ts` and `materials.json`. **First tool:** lines given (graph skipped: lines given).

### E14.2 Service orders on screen: material account, PO form and list, Confirm done (M)
- **Files:**
  - `apps/web/src/modules/buying/materials/material-form.tsx:62,167-179` (+ the `m-expense` field when Service)
  - `apps/web/src/modules/buying/purchase-orders/po-form.tsx:117-140` (`toFields`: `kind` + `serviceAccounts`), `:268-269` (`?kind=service`), `:386-410` (`serviceLinesProblem` before save), `:426` (title/subtitle), `:552`, `:658` (picker filters)
  - `apps/web/src/modules/buying/purchase-orders/po-detail.tsx:76-88` (service step map), `:240-241`, `:289-300` (duplicate keeps the kind), `:486-560` ("Confirm done" button), `:755` (dialog mount)
  - `apps/web/src/modules/buying/purchase-orders/po-list.tsx:107` (Service pill), `:148-165` ("New service order")
  - `apps/web/src/modules/buying/purchase-orders/service-panel.tsx` (new: `ConfirmDoneDialog`)
  - own tests `service-order.test.tsx`, `material-service.test.tsx`.
- **AC:**
  1. A material with Kind = Service and no account gives the R1 sentence. With 6410 it saves, and the list shows kind "service".
  2. `?kind=service` shows "New service order". The picker lists only the 3 services, the goods form lists no service and the work-order components list no service.
  3. 3 × ₹40,000 at 18 % "Save and send" gives status Sent with `kind "service"` and `accountCode 6410` on the line. 6 × ₹40,000 waits for the founder.
  4. "Confirm done" 2 gives the toast, "Partly done" and the history line. A second confirm of 1 gives "Done". 4 at the start shows the R4 sentence and saves nothing. A double click confirms once.
  5. No "Record a delivery" on a service order. "Record an invoice" appears after the first confirm. Duplicate gives a draft service order with its accounts.
  6. Sourcing sees "Confirm done", and the designer does not. The list shows the "Service" pill and "Done".
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/buying/materials src/modules/buying/receipts` + std
- **Deps:** E14.1 (same developer). E14.4 merged (reads `expenseAccounts` from `finance/expense.ts`). E12.3 merged (same PO screens).

### E14.3 Bill without a PO, and GRNI without services (M)
- **Files:**
  - `packages/domain/src/procurement/service-bill.ts` (new: `billWithoutPo`)
  - `apps/web/src/modules/buying/invoices/bill-form.tsx` (new)
  - `apps/web/src/modules/buying/invoices/invoice-list.tsx:88-95` ("Bill without a PO" button)
  - `apps/web/src/modules/money/payables/grni.tsx:22-30` (skip service orders; cross-track, additive)
  - `apps/web/app/(console)/buying/invoices/bill/page.tsx` (new, thin)
  - own tests `packages/domain/src/procurement/service-bill.test.ts`, `apps/web/src/modules/buying/invoices/bill-form.test.tsx`.
- **AC:**
  1. The worked PackCraft PC/2627/0412 bill gives a record with `kind service`, `status received`, `receivedQty = invoicedQty = 1`, `accountCode 6410`, the R6 history line, and an invoice with status `matched`, total ₹70,800 and the toast. The page routes to the invoice.
  2. ₹1,69,400 is allowed. ₹1,69,500 gives "… ₹2,00,010 with GST, which needs approval (founder). Raise a service order and send it for approval instead." and nothing is saved.
  3. The duplicate ref (any case) gives the existing sentence. A future bill date, a due date before the bill date, an MSME due date too late, a zero rate, a missing service and an on-hold supplier each give their R6 sentence.
  4. Approving the bill as finance and running `pendingPostings` on that data gives the R6 journal (Dr 6410 / Dr 1400 / Cr 2500, + SG IC).
  5. A done-but-unbilled service line does not appear in `grniRows`. Goods rows are unchanged.
  6. The designer sees no "Bill without a PO".
- **Verify:** `cd packages/domain && npx vitest run src/procurement && cd ../../apps/web && npx vitest run src/modules/buying/invoices src/modules/money/payables src/modules/money/payment-runs` + dstd + std
- **Deps:** E14.1 (same developer). **First tool:** lines given.

### E14.4 Direct expense domain, store and record-and-post (M)
- **Files:**
  - `packages/domain/src/finance/expense.ts` (new; §3.1)
  - `apps/web/src/modules/money/expenses/data.ts` (new; §3.3)
  - own tests `packages/domain/src/finance/expense.test.ts`, `apps/web/src/modules/money/expenses/data.test.ts`.
- **AC:**
  1. Every R8 sentence comes back from `ExpenseSchema` / `expenseProblems` as written, including the SG GST and SG store sentences and "after today" against `localToday()`.
  2. `expenseAccounts(seed chart)` = 6000, 6100, 6200, 6310, 6320, 6330, 6410, 6420, 6500 (no headings, no retired accounts). `paidFromAccounts(seed chart)` = [1100]. A founder cash account 1150 is added, and a retired one is dropped.
  3. `expenseDraft` gives the R9 worked journals (₹45,000 / ₹8,100 / ₹53,100; Bandra ₹12,400 tagged only on the 6330 line; ₹999.99 → ₹180.00; SGD 85.00). Debits = credits, and the source key is `expense:<id>`.
  4. `recordExpense` posts once: one journal through `postJournals`, then the record with `journalNumber` and the number `EXP-IN-000001`. The next SG one is `EXP-SG-000001`. A double call gives two distinct numbers and no shared journal.
  5. A refusal (closed period, or a non-`money.post` user) saves nothing and returns the sentence.
  6. `pendingPostings` on data that holds an expense journal reports no exception for it. Store P&L for Bandra includes ₹12,400 in expenses.
- **Verify:** `cd packages/domain && npx vitest run src/finance && cd ../../apps/web && npx vitest run src/modules/money/expenses src/modules/money/reports` + dstd + std
- **Deps:** none. **First tool:** lines given (`money/opening/data.ts:31-55`, `money/data.ts:89-127`, `finance/opening.ts:17`).

### E14.5 Expense screens, Payables link, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/money/expenses/expenses-page.tsx` (new)
  - `apps/web/src/modules/money/expenses/expense-form.tsx` (new)
  - `apps/web/src/modules/money/expenses/expense-detail.tsx` (new)
  - `apps/web/src/modules/money/payables/page.tsx:64` ("Direct expenses" action; cross-track, additive)
  - `apps/web/e2e/e14-services-expenses.spec.ts` (new)
  - thin routes `app/(console)/money/expenses/{page,new/page,view/page}.tsx`; own tests `expenses-page.test.tsx`, `expense-form.test.tsx`.
- **AC:**
  1. An empty list shows the §4.5 empty state. Finance records the Studio Lumen expense, sees the R10 toast, and the detail shows the journal link and the 3 journal figures.
  2. Bandra electricity with a store gives "Mumbai Bandra store" in the Store column. The SG company hides GST and Store, and an SGD amount shows S$.
  3. The form shows the R8 sentences: blank payee, no line, 1.234, 0, and a future date. A closed-period date shows the refusal and saves nothing.
  4. After the journal is reversed in Money › Journals, the list and detail show "Reversed".
  5. The auditor sees the list without "Record an expense". Sourcing cannot open Money (existing guard). Payables shows "Direct expenses" → `/money/expenses`.
  6. e2e happy path:
     - sourcing raises a 3 × ₹40,000 Packaging design service order (sent at once);
     - sourcing confirms 2 done ("Partly done") and records the invoice (matched);
     - finance approves it, posts new events, and the journal list shows the 6410 entry;
     - sourcing records PackCraft bill PC/2627/0412 for ₹70,800, which is matched;
     - finance records the Studio Lumen expense and it is posted.
  7. e2e key refusals:
     - confirm 4 of 3;
     - a bill of ₹1,69,500 (approval sentence);
     - an expense with no payee.
- **Verify:** `cd apps/web && npx vitest run src/modules/money/expenses src/modules/money/payables` + std. Then, under the heavy ticket: `pnpm build && nice -n 19 pnpm e2e e2e/e14-services-expenses.spec.ts e2e/invoice-match.spec.ts e2e/money-payments.spec.ts e2e/work-orders.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E14.4 (same developer). The e2e waits for E14.2 and E14.3 to be merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E14.1 (L) | E14.4 (M) | both merged (only one domain-suite + web run at a time) |
| 2 | E14.2 (M) | E14.5 unit part (screens, Payables link) | E14.2 merged |
| 3 | E14.3 (M) | E14.5 e2e, after E14.3 merges | epic gate, founder approval |

Points: **A 7** (E14.1, E14.2, E14.3) · **B 5** (E14.4, E14.5). The 2-point gap is accepted: E14.3 shares the service domain context with A, and B's last story carries the e2e and the gate.

Wave 1 runs in parallel because E14.1 and E14.4 share no file.

**File ownership** (no file in both queues):
- **A:** `masters.ts`, `procurement/purchase-order.ts`, `finance/post-buying.ts`, `seed/materials.json`, `material-form.tsx`, `po-form.tsx`, `po-detail.tsx`, `po-list.tsx`, `purchase-orders/service-panel.tsx`, `procurement/service-bill.ts`, `invoices/bill-form.tsx`, `invoices/invoice-list.tsx`, `money/payables/grni.tsx`, the `/buying/invoices/bill` route, and the §7 seed-count spec edits (via the test writer).
- **B:** `finance/expense.ts`, `money/expenses/**`, the `/money/expenses/**` routes, `money/payables/page.tsx`, `e2e/e14-services-expenses.spec.ts`.

**Cross-developer deps (read only):**
- E14.2 (A) imports `expenseAccounts` from B's `finance/expense.ts`, which merges in wave 1.
- E14.5's e2e (B) needs E14.2 and E14.3 (A) merged.

## 7. Spec changes (for the test writer; developers do not edit these)
Adding `"service"` and the 3 seeded services changes these existing assertions (all in E14.1):
- `packages/domain/src/masters.edge.test.ts:47`: `[...MATERIAL_KINDS].sort()` becomes `["fabric","garment","packaging","semi-finished","service","trim"]`. (`:61` `it.each` simply gains a case.)
- `apps/web/src/data/seed/seed.test.ts:48`: `materials.length` 44 → **47**.
- `apps/web/src/data/seed/e16-seed.test.ts:24-26`: title "there are 44 materials…" → 47, `toHaveLength(47)`, unique ids `toBe(47)`.
- `apps/web/src/data/seed/e16-seed.edge.test.ts:240,242`: "serves the 44 seeded materials" → 47, `page.total` → 47.
- `apps/web/src/modules/buying/materials/materials.test.tsx:30`: `/of 44 materials/` → `/of 47 materials/`.
- `apps/web/src/modules/buying/suggested-buys/seed.edge.test.ts:142-143`: "materials are 44 …" → 47, `toHaveLength(47)`.

**Unchanged on purpose (checked):**
- `e16-seed.edge.test.ts:42-43` (unique ids and codes: the new codes `SVC-*` are unique) and `:57-58` (only the printed panel has a BOM or is semi-finished).
- `stock/tax/hsn-seed.test.ts:23` and `hsn-seed.edge.test.ts:29-38`: the services carry no `hsn`.
- `work-order.edge.test.ts:152` (garment ids) and `:332-334` (`nextStatuses` for goods and job-work): the service table is separate.
- `approvals.edge.test.ts:358-361`: `PO_LIFECYCLE` is untouched.
- `po-list.test.tsx:36,40`, `access-orders.test.tsx:42`, `attention/screens*.test.tsx`: "New service order" does not match `/New purchase order/`. `work-order.edge.test.tsx:207`: `/New work order/` is unaffected.
- `po-form.test.tsx:35` (36 POs): no PO is seeded. Invoice seed (12) and posting-runner seed output are unchanged.
- `money-access.edge.test.tsx:36-47` (ten Money children) and `links.edge.test.ts`: nav and links are not touched.
- Every `post-buying`, posting-runner, GRNI and payment-run test: the goods paths are byte-for-byte the same, and seeds hold no service order.
- No access-matrix test changes: no permission is added.

**Web chunks for the per-story runs:** buying (purchase-orders, materials, invoices, receipts), money (expenses, payables, payment-runs, reports), data/seed, attention. The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 (Q4) | Which services do you buy (packaging design, shoots, courier, printing, store services)? | D1: design, shoots, courier, plus store rent and electricity as direct expenses. |
| FQ2 (Q4) | Does sourcing raise a service order before the work, or does finance only record the bill? | D2: a service order for planned work; one-off bills without a PO below the approval limit; small costs as direct expenses. |
| FQ3 | A bill without a PO above ₹2,00,000: refuse it (raise a service order), or send it to you for approval? | D3: refuse, and raise a service order. |
| FQ4 | Who records direct expenses? Do store staff need claims that a manager checks? | D4: finance and the founder only, posted at once. No staff claims yet. |
| FQ5 | Should expenses be paid only from the bank, or also from petty cash per store? | D5: the bank, or any cash account you add in the chart. Never the till. |
| FQ6 | Do you claim input GST on every expense, or are some credits blocked (food, travel)? | D6: claimed at the line's slab. Blocked credit is not modelled. |
| FQ7 | Should "Direct expenses" get its own place in the Money menu? | Reached from Money › Payables for now. |
| FQ8 | Should Indian service vendors be paid by ENZI India, not Singapore? | Singapore pays every supplier, as today. |

## 9. Retrospective
(empty; filled in after the epic gate and the founder's approval)

---
Notes for the orchestrator:
- Everything was read from `main` at `26e7aafe` via `git show` (the repo is read-only). The E12 doc and code came from `track/b-e12`.
- Re-map line numbers in E14.1 and E14.2 after E12 merges.
- Ask the owners before E14.1 (`masters.ts`, `post-buying.ts`, `materials.json`) and before E14.3/E14.5 (`money/payables/grni.tsx`, `money/payables/page.tsx`).
- `money/posting.ts`, `shell/nav.ts`, `shell/links.ts`, production and receipt screens are not touched.
