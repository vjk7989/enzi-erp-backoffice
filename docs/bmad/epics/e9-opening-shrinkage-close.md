# Epic E9: Opening balances, stock adjustments posted to shrinkage, and month close as a checklist page

Status: inception done (2026-12-19). Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track F, second epic. ADR range 105-129 (`docs/tracks/track-F-finance.md:5`; E3 used 100-104).
Initiative row: `docs/bmad/initiative-back-office.md:65` (size **M**, depends on E8, done). This plan has **5 stories and 10 points**. That is inside M: E2, also M, had 5 stories and 11 points.
Founder answers that apply (`initiative-back-office.md:113-118`):
- Q2/Q3: own website and own stores only. Only own stock and own books are involved.
- Q7: no new library. E9 adds no dependency.
- Q11: cost centres per store only. So shrinkage at a store carries the store (E8 tagging). Shrinkage at a warehouse is "Not by store".
- ADR-075 is binding. E9 delivers one form page (opening balances) and one detail page (the close checklist), and wires stock into the existing posting runner. The domain rules are only the ones that keep the books balanced and the stock value right.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Track F (`docs/tracks/track-F-finance.md:14, 26-28`) | E9 = "Opening balances + stock adjustments to shrinkage; month close becomes a checklist page". Extend the existing ledger, never build a parallel one. Journals are append-only. Keep FX as `packages/domain/src/finance` does it. |
| E8 (`docs/bmad/epics/e8-chart-of-accounts.md:74, 84, 99, 255`; ADR-068 `architecture-record-document.md:423-433`) | E8 handed "opening balances, shrinkage, close checklist" to E9. "Shrinkage waits for E9". Posting-kind diff: "count gain/shrinkage (E9)". Later system accounts are **appended** to `STARTER_CHART` with no schema change, and the 37-count tests change (spec change 9). Store tag only on income/expense lines. |
| E3 (`docs/bmad/epics/e3-company-site-gstin.md`; ADR-100-104) | Pattern: a code constant stays as the default argument, and live callers pass the data. E9 copies it for the new optional close fact. |
| ADR-057 and addendum 1 (`architecture-record-document.md:312, 336-338`) | The close blockers were ported from V1 `closeBlockers`. Reopen is for the founder only, and only while no later period is closed. Go-live is the start of the earliest open period (2026-11-01 in the demo). Earlier events are opening history and are never posted. |
| ADR-056 (`:309`) | Posted journals are never edited. Corrections are reversals. |
| Bigcapital, AGPL: logic studied from our notes, no code copied (`docs/benchmark/census/bigcapital/accounting-reports.md:16, 19`) | Bigcapital enters opening balances as a manual journal against a predefined "opening balance equity" account. We take the journal and **drop the suspense account**: ours must balance (ruling b). |
| Bigcapital (`purchases.md:46`) | A vendor opening balance is Cr A/P per vendor, Dr opening balance equity. **Not taken** in E9: there is no per-supplier open item to pay (FQ2). |
| Bigcapital (`banking-inventory.md:65-67`) | Inventory adjustment GL: an increase is Dr inventory / Cr adjustment account, and a decrease is Dr adjustment account / Cr inventory, at the average cost. Taken, with one shrinkage account. |
| Bigcapital gap check (`gap-check.md:24, 40, 49, 56, 85, 98-99`) | Opening balances MISSING. Adjustments and counts to GL (shrinkage) PARTIAL: "stock moves, no GL, no shrinkage account". Lock by module (`:56`) belongs to E24. |
| Census (`docs/benchmark/census/finance.md:68, 118, 225, 231, 367`) | ERPNext has an accounting period and a period closing voucher. NetSuite has a period close **checklist**. F63 is "period close checklist, lock dates, year-end". F69 is "opening balances and data import". |
| Ginesys (`docs/benchmark/census/ginesys/notes-video1.md:16, 97, 100, 140, 155`; `gap-matrix.md:188-189, 234`) | Ginesys closes the month in **three separate places** (Inventory Months, COGS run, Finance Months), each with its own blocker report, so the user chases unposted documents. Its order is: post all, then inventory close, then COGS, then finance close. E9 puts every check on **one page**. Gap rows F5 (adjustments and counts to shrinkage) and F6 (opening balances) = E9. |
| ENZI-ERP-V1 (`gh api repos/Cloudspears-Nik/ENZI-ERP-V1/contents/docs/requirements/E1-finance-subledger/frd.md`: FR-E1-25 RULE-E1-48, FR-E1-17 RULE-E1-38, RULE-E1-40) | RULE-E1-48: close "runs a checklist and refuses to close while any item fails". **Each item is a visible row.** Taken: rows with Done / To do. Not taken: GRNI age, FX revaluation, batch export, IC reconciliation (E22-E24 or not needed). RULE-E1-38: one journal per stock movement source, posted once (idempotent). We already key by source. RULE-E1-40: corrections are reversing entries. |
| ENZI-ERP-V1 reviews (`docs/benchmark/census/finance-topup.md:60-61, 86`; `enzi-erp-v1-review.md:26`; `enzi-erp-v1-review-2.md:12`) | "Shrinkage, scrap, count differences ... valued and journalled once from the ledger cost basis" is taken (the average cost from `valuation.ts`). The SHRINKAGE and COUNT_GAIN posting kinds are covered by one account, netted. "No reopen after a later one closed" is already built. |

**Planner rulings (the orchestrator confirms):**
- **(a) Stock to the books is read from the stock ledger, not from the adjustment records.** The runner already groups movements by reference for COGS (`posting.ts:252-271`). Adjustments (`kind: "adjustment"`, `refType: "adjustment"`) and count corrections (`kind: "count-correction"`, `refType: "count"`) join that loop. This needs **no edit in `apps/web/src/modules/stock/**`** (track I's area).
- **(b) Opening balances must balance. There is no suspense account.** The founder's old books give a trial balance that balances. An unbalanced entry is refused with the difference shown. This protects money and adds no account.
- **(c) Customer and supplier open items are not in E9.** There is no trade receivables account (1250 is intercompany only), and supplier open items belong to the payables documents (track B). E9 enters **account totals** only (FQ2).
- **(d) The seed already has adjustments and an approved count (`seed/stock/adjustments.json`, 2 rows; `seed/stock/counts.json` CNT-000003), but no adjustment or count-correction movement is seeded.** Checked: every seeded movement file holds only `opening`, `sale`, `sale-return`, `state-change`, `receipt`, `transfer-*`, `bin-move`, `owner-change`. So the runner's output on the seed does not change, and no money figure in a seed test moves.
- **(e) The new system account is 5300 "Stock shrinkage".** 5200 is used as a founder account in `money/reports/chart-reports.edge.test.tsx:331`. A grep for 5300 in `apps/web/src`, `apps/web/e2e` and `packages/domain/src` found nothing.

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Close blockers (domain) | `packages/domain/src/finance/periods.ts:6-35` (`CloseFacts`, `closeBlockers`) | 6 checks with exact sentences: earlier open, not ended, pending events, drafts, exceptions, placeholders. Returns `string[]`. |
| Reopen, posting refusal | `periods.ts:37-55` (`reopenProblem`, `postingRefusal`) | Unchanged. "<id> is closed; nothing can be posted on <date>." |
| Period records | `packages/domain/src/finance/calendar.ts:5-17` (`PeriodSchema`); seed `apps/web/src/data/seed/money/periods.json` (24: SG and IN FY2026, 01-07 closed, 08-12 open) | Go-live is 2026-11-01 in both books. Today (2026-12-19) Nov has ended, so the demo can close it. |
| Close check (web) | `apps/web/src/modules/money/periods/data.ts:18-37` (`closeCheck` → `{blockers, exceptions}`), `:42-53` (`closePeriod`, serial), `:56-71` (`reopenPeriod`) | It reads everything fresh. Keep it and extend it. |
| Close dialog (web) | `apps/web/src/modules/money/periods/close-dialog.tsx:12-101` (`CloseDialog`, `linkFor`), `:103-159` (`ReopenDialog`) | The dialog becomes a page, and `CloseDialog` is deleted. `ReopenDialog` stays. |
| Periods list | `apps/web/src/modules/money/periods/page.tsx:16-85`; actions column `:70-76` | The "Close" button becomes a "Checklist" link. |
| Go-live | `apps/web/src/modules/money/posting.ts:311-318` (`goLiveOf`) | The opening balance date. |
| Posting runner | `posting.ts:93-104` (`HREF_KIND`, `sourceHref`), `:115-119` (`tagged`), `:252-271` (stock groups: only `sale`, `sale-return`, `consumption`), `:280-309` (`finish`: go-live, book, chart, period checks) | Adjustments and counts are **not posted today**. |
| Stock posting rules | `packages/domain/src/finance/post-stock.ts:16-50` (`buildDraft`), `:64-92` (`postGroups`, abs qty), `:97-105` (`postCogs`: Dr 5000 / Cr 1300) | `postGroups` uses `Math.abs(qty)`, so it cannot net a count with gains and losses. Shrinkage needs its own small function. |
| Average cost | `packages/domain/src/finance/valuation.ts:92-115` (`cogs`) | The average cost on a date. Falls back to the style's standard cost, else "No cost for <sku> on <date>". |
| Chart | `packages/domain/src/finance/books.ts:58-97` (`STARTER_CHART`, 37, frozen); `chart.ts:118-124` (`amountText`, **not exported**: "₹50,000.00" / "S$1,200.00") | 5300 is appended after 6900 (`:96`). |
| Chart seed | `apps/web/src/data/seed/money/accounts.json` (45: 37 system + 8 founder) | Gains the `acc-5300` row, so it has 46. |
| Journals | `packages/domain/src/finance/journal.ts:7-32` (schema, `source` `{type,id,key}` or `"manual"`), `:88` (`isReversed`), `:172` (`sourceKey`), `:177` (`findBySource`) | |
| Post journals (web) | `apps/web/src/modules/money/data.ts:89-135` (`postJournals`: `money.post`, book, live chart, stores, period, same source key skipped) | Opening balances post through it. |
| Book detail | `apps/web/src/modules/money/books/detail.tsx:36, 85-95` ("Edit chart" link `:93`) | Gains an "Opening balances" link. |
| Stock adjustments | `packages/domain/src/stock/adjustment.ts:5-14` (reasons: damaged, found, theft-loss, sample, data-correction), `:54-70` (`adjustmentMovements`: `refType "adjustment"`, `refId` = adjustment id); `apps/web/src/modules/stock/adjustments/data.ts:48-69` | Track I. **Not edited.** |
| Stock counts | `packages/domain/src/stock/count.ts:138-154` (`approvalMovements`: `count-correction`, `refType "count"`, `at` = approval time); `apps/web/src/modules/stock/counts/data.ts:164-174` | Track I. **Not edited.** |
| Record links | `apps/web/src/shell/links.ts:4-51` (`RecordKind`, `STOCK_KINDS`, `MONEY_KINDS`, `recordHref`) | Gains `adjustments`, `counts` (stock) and `periods` (money). Routes `/stock/adjustments/view`, `/stock/counts/view` exist. |
| Permissions | `packages/domain/src/access.ts:102-104` (`money.post`, `period.close`: finance + founder; `period.reopen`: founder) | Reused. No new key. |
| Nav | `apps/web/src/shell/nav.ts:151` ("Periods") | Unchanged. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

Amounts in sentences use `amountText` (`chart.ts:118-124`): INR as "₹12,50,000.00" (en-IN grouping), SGD as "S$1,200.00". The E8 retrospective asked for a currency symbol in every money sentence. Input is trimmed before every check.

**R1 Opening balances: one journal per book.**
- Date = `goLiveOf(periods, companyId, journals)`, the first day of the books (2026-11-01 in the demo). It is shown read-only.
- No go-live date (no open period): **"This book has no open period, so opening balances have no date."**
- Source = `{type: "opening-balance", id: <companyId>, key: sourceKey("opening-balance", companyId, String(n))}`. `n` = the number of opening-balance journals of the book + 1. Memo **"Opening balances"**.
- Lines: one per account with an amount, in code order, debit or credit, in whole minor units of the book currency. No `fx`, no `locationId`.
- **R1.1 Accounts.** Only active, non-heading accounts of type asset, liability or equity (the form lists exactly these, sorted by code: 24 system accounts in the seed). The domain still guards:
  - unknown: **"Account 4999 is not in the chart."**
  - income/expense: **"4000 Sales store is an income account; opening balances use asset, liability and equity accounts."** ("an expense account" for expense)
  - heading: **"6300 Store running costs is a heading; enter its accounts."**
  - retired: **"1500 Old deposit is retired."**
- **R1.2 Amount text.** Blank = 0. Otherwise it must match `^\d+(\.\d{1,2})?$`.
  - Bad: **"1100 Bank: enter an amount like 50000 or 50000.50."**
  - Both sides above zero: **"1100 Bank: enter a debit or a credit, not both."**
- **R1.3 Every bad row is listed in one refusal** (the E8 R9 style), in code order. The balance check runs only when the rows are clean.
- **R1.4 Nothing entered:** **"Enter at least one opening balance."**
- **R1.5 Must balance (ruling b):** **"Debits ₹12,50,000.00 and credits ₹13,00,000.00 differ by ₹50,000.00. Opening balances must balance."**
- **R1.6 Once per book.** While a posted opening journal of the book is not reversed: **"Opening balances are already posted as JE-IN-2026-000007. Reverse that journal to enter them again."** After a reversal (existing reverse dialog), the form opens again, and `n` increases so the source key is new.
- **R1.7** The period, book and permission checks are the existing `postJournals` ones, unchanged:
  - "Only finance or the founder can post journals."
  - "co-in-2026-08 is closed; nothing can be posted on 2026-11-01."
- **Worked example** (ENZI India, INR, go-live 2026-11-01):
  - 1100 Bank Dr 800000; 1300 Inventory finished goods Dr 450000; 2000 Trade payables Cr 300000; 3000 Share capital Cr 1000000.
  - Debits ₹12,50,000.00, credits ₹13,00,000.00. Refused with the R1.5 sentence (differ by ₹50,000.00).
  - Add 3100 Retained earnings Dr 50000. It balances, and posts **one journal dated 2026-11-01 with 5 lines** (codes 1100, 1300, 2000, 3000, 3100). The toast reads "Opening balances posted as JE-IN-2026-0000NN."
  - Both 1100 Dr 100 and Cr 100: R1.2 "not both".
  - 1100 "12a" plus 2000 "1.234": two sentences in one refusal.

**R2 Stock adjustments and count corrections post to 5300 Stock shrinkage.**
- **R2.1 Account.** New system account **5300 "Stock shrinkage"**, type expense, sub-type `cost-of-sales`, appended to `STARTER_CHART` (38). In the P&L it lands in "Cost of goods sold" (FQ3).
- **R2.2 Sources.**
  - Movements `kind "adjustment"` with `refType "adjustment"` → source type **`stock-adjustment`**, label **"Stock adjustment <refId>"**.
  - Movements `kind "count-correction"` with `refType "count"` → source type **`stock-count`**, label **"Stock count <refId>"**.
  - Grouped by `ownerId` and `refId`, like COGS. Key `sourceKey(type, refId, ownerId)`. Each source posts once.
  - `sourceHref`: `stock-adjustment` → `/stock/adjustments/view?id=<refId>`, `stock-count` → `/stock/counts/view?id=<refId>`.
- **R2.3 Value.** Each row is valued with `cogs(costEvents, skuId, |qty|, owner, localDate(at), styles)`. Signed net = Σ(+value for qty > 0, −value for qty < 0).
  - Net < 0: **Dr 5300 / Cr 1300**, by |net|.
  - Net > 0: **Dr 1300 / Cr 5300**.
  - Net = 0: **nothing is posted and there is no exception**.
  - 1300 is used for both owners, as `postCogs` does (`post-stock.ts:100`).
  - Date = the latest local date of the rows. Memo = the label.
- **R2.4 No cost.** **"Stock adjustment adj-7: No cost for sku-x on 2026-12-20"** (the existing `${memo}: ${error}` pattern). It becomes a posting exception with a link to the adjustment.
- **R2.5 Store.** When all rows are at one location and it is a store, the 5300 line carries that `locationId` (the existing `tagged`). A warehouse is untagged.
- **R2.6** Go-live, closed period and book checks are the existing `finish` ones. An adjustment dated before go-live counts as opening history.
- **Worked examples** (average costs on the day):
  - ADJ "damaged" −2 of SKU A (₹400.00) at store Bandra → Dr 5300 ₹800.00 (store `loc-store-bandra`) / Cr 1300 ₹800.00.
  - ADJ "found" +2 of A at the warehouse → Dr 1300 ₹800.00 / Cr 5300 ₹800.00, untagged.
  - Count: +1 of A (₹400.00) and −3 of B (₹250.00) → net −₹350.00 → Dr 5300 ₹350.00 / Cr 1300 ₹350.00.
  - Count: +1 of A and −1 of C (both ₹400.00) → net 0 → no journal, no exception.
  - One movement owned by co-sg: posts in the SG book in SGD at SG costs.

**R3 Month close checklist.**
- **R3.1** `closeChecklist(period, all, facts)` returns rows `{key, label, done, problems: string[]}` in this order. The problem sentences are today's, unchanged:

  | key | Label | Problem sentence(s) when not done |
  |---|---|---|
  | `order` | **"Earlier months are closed"** | "Close <id> first; it is still open." (one per open earlier period) |
  | `ended` | **"The month has ended"** | "<id> has not ended; it ends on <end>." |
  | `posted` | **"Everything is posted to the books"** | "N source events are not posted yet." (now includes stock adjustments and counts) |
  | `drafts` | **"No draft journals are waiting"** | "N draft journals are still unposted." |
  | `exceptions` | **"No posting exceptions are open"** | "N posting exceptions are still open." |
  | `settings` | **"Adviser settings are confirmed"** | "N journals use a setting the adviser has not confirmed." |
  | `opening` | **"Opening balances are posted"** | **"The opening balances are not posted yet."** |
- **R3.2** `CloseFacts` gains an **optional** `openingPosted?: boolean`. When it is absent, the `opening` row is left out. So `closeBlockers` (now `= checklist.flatMap(problems)`) returns exactly today's list for today's callers and tests (the E3 default pattern). The web `closeCheck` always passes it.
- **R3.3** `openingPosted` = the book has an opening-balance journal that is not reversed. It is a book-level fact, so every month of a book without opening balances shows the row as To do (FQ6).
- **R3.4** Close is enabled only when every row is done. `closePeriod` is unchanged: it re-checks in the serial queue, and a race shows its refusal.
- Worked example: ENZI India Nov 2026 (co-in-2026-08) on 2026-12-19 with no opening journal → 6 rows Done and `opening` To do. "Close period" is disabled. After the R1 example posts, "Check again" shows 7 Done and "Close period" closes it.

### 2.2 Constraints
- `closeBlockers`, `postingRefusal`, `reopenProblem`, `postCogs`, `postJournals` and `pendingPostings` keep their signatures. New fields are optional.
- `STARTER_CHART` stays frozen. 5300 is **appended** (ADR-068). `chartFrom` already adds a missing system account to a visitor's stored chart, so there is no migration.
- No store version bump, no new store, no new permission, no nav entry, no `@enzi/ui` component, no dependency.
- No file under `apps/web/src/modules/stock/**` or `packages/domain/src/stock/**` is edited (track I).
- Developers never edit `*.edge.test.*` or existing e2e specs. Those changes are §7, for the test writer.

### 2.3 Done when
1. All 5 stories are `[x]` with their commits.
2. The epic gate is green. E9 changes the chart seed, shared domain code and `shell/links.ts`, so the **whole suite** (all 6 web chunks, domain, lint, typecheck, build) runs once (ADR-075 addendum 1).
3. The E9.3 e2e spec and the retargeted money e2e specs (§7) pass, and Pages is republished.
4. The founder approves.

### 2.4 Out of scope (YAGNI)
- Supplier opening open items: E13. Customer opening receivables: E26. Opening stock quantities: they already exist as `opening` movements.
- An opening-balance-equity / suspense account. Opening balances on income or expense accounts. CSV import of opening balances (E24 import mapper).
- A shrinkage account per reason (samples to marketing), a separate count-gain account, and a valuation-versus-1300 tie check (E22 stock value as of a date).
- Lock by module, unlock window and year-end closing voucher (E24 / later). FX revaluation at close (E24). A "closing" period state.
- Counts waiting for approval as a close blocker (FQ5).
- Any edit to stock screens. Adjustment detail showing its journal.

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Question | Demo default |
|---|---|---|
| D1 | Opening balance accounts | Asset, liability and equity only. They must balance exactly, with no suspense account. |
| D2 | Supplier and customer opening items | Not entered. Account totals only (2000 Trade payables as one figure). |
| D3 | Shrinkage account | One system account, 5300 Stock shrinkage, under cost of goods sold. Gains and losses are netted per document. |
| D4 | Adjustment reasons | Every reason (damaged, found, theft or loss, sample, data correction) posts to 5300. |
| D5 | Counts waiting for approval | They do not block the close. The correction posts on its approval date. |
| D6 | Opening balances and close | A month cannot close until the book's opening balances are posted. |
| D7 | Inventory opening value | Entered by hand on 1300, like any account. |
| D8 | Who posts opening balances | Finance and the founder (`money.post`). |

## 3. Data

### 3.1 Domain
- `packages/domain/src/finance/books.ts`: `STARTER_CHART` gets `a("5300", "Stock shrinkage", "expense", "cost-of-sales")` appended after 6900 (38 entries).
- `packages/domain/src/finance/post-stock.ts`: `postShrinkage(rows: StockMovement[], costEvents, styles?, type: "stock-adjustment" | "stock-count") → StockPosting`. One draft per owner and ref, net as R2.3. A net of 0 gives `{drafts: []}`.
- `packages/domain/src/finance/opening.ts` (new):
  - `OPENING_SOURCE = "opening-balance"`
  - `OpeningRow = {account, debit: string, credit: string}`
  - `openingAccounts(chart)` → active, non-heading asset/liability/equity accounts sorted by code
  - `openingDraft({companyId, currency, date, n, rows}, chart)` → `{draft: NewJournal} | {problems: string[]}` (R1.1-R1.5)
  - `openingJournal(journals, companyId)` → the unreversed opening journal or `undefined`
  - `openingCount(journals, companyId)`
- `packages/domain/src/finance/chart.ts:118-124`: `amountText` is exported, with no other change.
- `packages/domain/src/finance/periods.ts`: `CloseItem` and `closeChecklist` (R3.1). `CloseFacts.openingPosted?`. `closeBlockers` delegates to it.

### 3.2 localStorage keys and seeds
| Key | Status | Seed |
|---|---|---|
| `enzi:v1:money-accounts` | unchanged version | `apps/web/src/data/seed/money/accounts.json` gains `{"id":"acc-5300","code":"5300","name":"Stock shrinkage","type":"expense","subType":"cost-of-sales","status":"active"}` after the 6900 row, giving 46 rows. |
| `enzi:v1:money-journals` | unchanged | no seed. Opening and shrinkage journals come from the user and the runner. |
| everything else | unchanged | no seed change (ruling d). |

New journal source types: `opening-balance`, `stock-adjustment`, `stock-count`. New `RecordKind`s: `adjustments`, `counts` (in `STOCK_KINDS`) and `periods` (in `MONEY_KINDS`).

### 3.3 Web data
- `apps/web/src/modules/money/opening/data.ts` (new):
  - `useOpening(companyId)` → `{book, date | undefined, accounts, posted?: Journal, isPending, isError}`
  - `postOpening(companyId, rows, ctx)` → `ActionResult`. It runs in the serial queue (`serial` from `making/tech-packs/data`, as `periods/data.ts` does) with fresh reads, in this order: R1.6 → R1 no date → `openingDraft` (problems joined by a space) → `postJournals([draft], ctx)` (refusal error).
- `apps/web/src/modules/money/periods/data.ts`: `closeCheck` returns `{blockers, exceptions, items: CloseItem[]}`, with `openingPosted = openingJournal(data.journals, period.companyId) !== undefined`.

### 3.4 Migration
None. A returning visitor's stored chart lacks `acc-5300`, and `chartFrom` adds the system account. Stored journals parse. Adjustments a visitor posted before E9 and dated on or after go-live show as pending source events the next time Money is opened. That is intended: they were never in the books.

## 4. Screens

### 4.1 `/money/books/opening?id=co-in` (thin route, `OpeningBalancesPage`)
- PageHeader:
  - eyebrow "Money · Books", title **"Opening balances"**
  - subtitle **"ENZI India · INR · dated 1 Nov 2026, the first day of the books."**
  - back link "Back to book" → `/money/books/view?id=co-in`.
- **Not posted, with `money.post`:**
  - `DataTable` aria-label **"Opening balances"**. Columns:
    - "Account" ("1100 Bank")
    - "Type" ("Asset" / "Liability" / "Equity")
    - "Debit": Input `ob-dr-<code>`, aria-label "Debit 1100 Bank"
    - "Credit": Input `ob-cr-<code>`, aria-label "Credit 1100 Bank"
  - Totals block aria-label **"Opening totals"**, updated live (aria-live polite): "Total debits ₹12,50,000.00", "Total credits ₹13,00,000.00", "Difference ₹50,000.00" (shows "Difference ₹0.00" when balanced).
  - Button **"Post opening balances"**.
  - Problems: `role="alert"` list aria-label **"Opening balance problems"**, one item per sentence.
  - Success: toast **"Opening balances posted as JE-IN-2026-0000NN."** The page switches to the posted view.
- **Posted:**
  - Read-only `DataTable` aria-label **"Posted opening balances"**, columns "Account", "Debit", "Credit".
  - Line **"Posted as JE-IN-2026-0000NN on 1 Nov 2026."**, with the number linking to the journal (`recordHref("journals", …)`).
  - Hint **"To change them, reverse that journal, then enter them again."**
- **No go-live:** the R1 sentence, and no table.
- **Without `money.post` and not posted:** **"Only finance or the founder can post opening balances."** Inputs are not shown.
- Book detail (`books/detail.tsx:85-95`): an outline button link **"Opening balances"** next to "Edit chart", shown to every Money reader.

### 4.2 `/money/periods/view?id=co-in-2026-08` (thin route, `CloseChecklistPage`)
- PageHeader:
  - eyebrow "Money · Periods", title **"Month close: Nov 2026"**
  - subtitle **"ENZI India · 2026-11-01 to 2026-11-30"**
  - StatusPill "Open" / "Closed"
  - back link "Back to periods" → `/money/periods`.
- While checking: **"Checking the period..."**.
- `<ol aria-label="Close checklist">`, one `<li>` per R3.1 row:
  - StatusPill **"Done"** (green) or **"To do"** (amber), then the label, then the problem sentences.
  - A link where one helps:
    - `posted` → "Money overview" `/money`
    - `drafts` → "Journals" `/money/journals`
    - `settings` → "Books" `/money/books`
    - `opening` → "Opening balances" `/money/books/opening?id=<companyId>`
    - `order` → "Periods" `/money/periods`
  - The `exceptions` row lists each exception (link + reason), as the dialog did (`close-dialog.tsx:71-79`).
- When every row is done: **"Nothing stops this period from closing."**
- Buttons:
  - **"Check again"** (outline): runs `closeCheck` again.
  - **"Close period"**: only with `period.close`. Disabled unless every row is done.
  - Success: toast **"co-in-2026-08 is closed."**, and the pill shows Closed.
  - A refusal shows in `role="alert"`.
- Closed period: the checklist is hidden. The page shows **"Closed by <name>, <date>"** and, with `period.reopen`, the existing `ReopenDialog` ("Reopen", "Reopen period", "Keep it closed").

### 4.3 Periods list (`periods/page.tsx:70-76`)
- Open row with `period.close`: a link **"Checklist"** (outline sm button, `recordHref("periods", id)`) replaces the "Close" button.
- Closed row: "Reopen" (dialog), unchanged.
- The page subtitle is unchanged.

### 4.4 Stock to the books (no stock screen change)
- Shrinkage journals appear in Journals with memo "Stock adjustment <id>" / "Stock count <id>".
- Pending ones are counted on the Money overview, and "Post now" posts them.
- Exceptions link to the adjustment or the count.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-105: Opening balances are one journal per book on the go-live day (E9, 2026-12-19).**
  - Asset, liability and equity accounts only. The entry must balance, with no suspense or opening-balance-equity account (Bigcapital uses one; we refuse instead).
  - Source `opening-balance`. Once per book while that journal is not reversed; reversing it lets finance enter them again.
  - Dated `goLiveOf` (ADR-057 addendum 1). Permission `money.post`. Screen `/money/books/opening`.
  - Supplier and customer open items wait for E13 and E26.
- **ADR-106: Stock adjustments and count corrections post to 5300 Stock shrinkage (E9, 2026-12-19; appends to ADR-068's system accounts).**
  - 5300, expense, `cost-of-sales`, appended to `STARTER_CHART` (38 system accounts).
  - The runner reads `adjustment` and `count-correction` movements, valued at the average cost on the movement date (`cogs`), netted per document and owner:
    - a loss: Dr 5300 / Cr 1300;
    - a gain: Dr 1300 / Cr 5300;
    - zero: nothing.
  - The store is tagged on the 5300 line at a store.
  - Source: V1 RULE-E1-38 (one journal per source, once) and the Bigcapital adjustment GL.
- **ADR-107: Month close is a checklist page; opening balances are a close item (E9, 2026-12-19; amends ADR-057's blocker list).**
  - `/money/periods/view` shows every check as a Done / To do row (V1 RULE-E1-48; Ginesys's three close screens become one page).
  - The close dialog is removed. The blocker sentences are unchanged.
  - New item: "Opening balances are posted" (book level). It is an optional fact, so `closeBlockers` is unchanged for old callers.
- **ADR-108: E9 adds no permission, nav entry, store or dependency (E9, 2026-12-19).**
  - It reuses `money.post` and `period.close`.
  - `RecordKind` gains `adjustments`, `counts` and `periods`.
  - No stock-module file changes. Stock reaches the books only through the posting runner.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.
- Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit.
- Heavy runs use `nice -n 19` and `--maxWorkers=1`.
- Each story's verify runs on the rebased branch right before its merge (ADR-075 addendum 2).
- Edge tests: about 10-20 per story.
- The §7 items for a story are applied by its test writer before the runner's verify.

### E9.1 Stock adjustments and counts post to 5300 Stock shrinkage (M)
- **Files:**
  - `packages/domain/src/finance/books.ts:58-97` (append 5300)
  - `packages/domain/src/finance/post-stock.ts:94-105` (add `postShrinkage`)
  - `apps/web/src/modules/money/posting.ts:93-104, 252-271` (`HREF_KIND`, stock loop)
  - `apps/web/src/shell/links.ts:4-47` (`adjustments`, `counts` in `RecordKind` and `STOCK_KINDS`)
  - `apps/web/src/data/seed/money/accounts.json` (+1 row)
  - own tests `packages/domain/src/finance/post-shrinkage.test.ts` (new), `apps/web/src/modules/money/posting-shrinkage.test.tsx` (new). The developer also updates the non-edge counts listed in §7 A.
- **AC:**
  1. `STARTER_CHART` has 38 entries. 5300 "Stock shrinkage" is expense / `cost-of-sales`, last, frozen. `accounts.json` has 46 rows, all valid. `chartFrom([])` has 38 entries.
  2. `postShrinkage` follows every R2.3 worked example: −2 at ₹400 → 5300 Dr 80000 / 1300 Cr 80000; +2 → reversed sides; the +1/−3 count → 35000; net 0 → `{drafts: []}`; no cost → the R2.4 sentence.
  3. `pendingPostings`:
     - lists one `stock-adjustment` source per adjustment and owner and one `stock-count` source per count and owner, with the R2.2 labels and hrefs;
     - tags the store on 5300 at a store and leaves a warehouse untagged;
     - treats a source dated before go-live as `earlier`;
     - turns a source in a closed period into an exception with the existing sentence.
  4. Seed identity: `pendingPostings` on the seed gives the same drafts and exceptions as before (ruling d).
  5. A posted shrinkage journal is not proposed again (same source key).
  6. The P&L puts 5300 in "Cost of goods sold".
- **Verify:** `cd packages/domain && npx vitest run src/finance && cd ../../apps/web && npx vitest run src/modules/money src/shell src/data/seed` + dstd + std
- **Deps:** none. **First tool:** lines given (graph skipped: lines given).

### E9.2 Opening balances: domain rules and data layer (M)
- **Files:**
  - `packages/domain/src/finance/opening.ts` (new)
  - `packages/domain/src/finance/chart.ts:118-124` (export `amountText`)
  - `apps/web/src/modules/money/opening/data.ts` (new)
  - own tests `packages/domain/src/finance/opening.test.ts`, `apps/web/src/modules/money/opening/data.test.ts`.
- **AC:**
  1. The §3.1 `opening.ts` exports exist. `openingAccounts(chartFrom(seed))` gives the 24 seeded balance-sheet accounts in code order, with no heading, no retired account, no income or expense.
  2. `openingDraft` returns every R1.1-R1.5 sentence as written, all bad rows in one refusal, and follows the R1 worked example (refused by ₹50,000.00, then 5 lines dated 2026-11-01, memo "Opening balances", source key with `n`).
  3. SGD amounts use "S$" in R1.5.
  4. `postOpening` on the seed (finance user) posts one journal dated 2026-11-01. A second call gives the R1.6 sentence with the journal number. After that journal is reversed, a new post succeeds with `n = 2`.
  5. A store user gets "Only finance or the founder can post journals." When every period of the book is closed, the R1 no-date sentence comes back.
- **Verify:** `cd packages/domain && npx vitest run src/finance/opening src/finance/chart && cd ../../apps/web && npx vitest run src/modules/money/opening` + dstd + std
- **Deps:** none. Runs in parallel with E9.1: no shared file. **First tool:** `apps/web/src/modules/money/periods/data.ts:1-72` (serial + fresh-read pattern), `money/data.ts:89-135`.

### E9.3 Opening balances page, the book link, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/money/opening/opening-page.tsx` (new)
  - `apps/web/app/(console)/money/books/opening/page.tsx` (new, thin)
  - `apps/web/src/modules/money/books/detail.tsx:85-95` ("Opening balances" link)
  - `apps/web/e2e/e9-opening-shrinkage-close.spec.ts` (new)
  - own test `apps/web/src/modules/money/opening/opening-page.test.tsx`.
- **AC:**
  1. §4.1 as written: labels, input ids `ob-dr-<code>` / `ob-cr-<code>`, live totals and difference, the problems list, the toast, the posted view with the journal link and the reverse hint, the no-permission sentence, and the book detail link.
  2. Entering the R1 worked example shows "Difference ₹50,000.00". "Post opening balances" shows the R1.5 sentence. Adding 3100 Dr 50000 posts it, and the posted view lists 5 lines.
  3. With an opening journal already posted, the page opens on the posted view (there is no form to post twice).
  4. e2e (one spec), happy path:
     - a finance user opens Nov 2026 India's checklist and sees "Opening balances are posted" To do and "Close period" disabled;
     - the user posts the opening balances (the R1 example);
     - a stock user posts adjustment −2 "Damaged" at a store;
     - finance runs "Post now";
     - Journals shows "Stock adjustment …" on 5300 with the store;
     - the checklist row "Opening balances are posted" shows Done.
     - If every row is Done, "Close period" closes Nov 2026. Seeded exceptions are cleared the way `money-posting.spec.ts:20-40` does it.
  5. e2e key refusals:
     - the unbalanced opening sentence;
     - "Close period" disabled while a row is To do;
     - a store user sees no "Checklist" link and cannot post opening balances.
- **Verify:** `cd apps/web && npx vitest run src/modules/money/opening src/modules/money/books` + std. Then `pnpm build && nice -n 19 pnpm e2e e2e/e9-opening-shrinkage-close.spec.ts e2e/money-posting.spec.ts e2e/money-stock-ic.spec.ts e2e/money-roles.spec.ts e2e/e8-chart-store-pnl.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E9.2 (same developer). The e2e part waits for E9.1, E9.4 and E9.5 to be merged.

### E9.4 Close checklist: domain rows and the opening fact (S)
- **Files:**
  - `packages/domain/src/finance/periods.ts:6-35` (`CloseItem`, `closeChecklist`, optional `openingPosted`, `closeBlockers` delegates)
  - `apps/web/src/modules/money/periods/data.ts:18-37` (`closeCheck` returns `items`, passes `openingPosted` via `openingJournal`)
  - own test `packages/domain/src/finance/periods-checklist.test.ts` (new).
- **AC:**
  1. `closeChecklist` returns the R3.1 rows in order with the exact labels. Each row's `problems` are today's sentences. `done` = no problems.
  2. With `openingPosted` absent there are 6 rows, and `closeBlockers` equals today's output for the same facts (the existing `periods.test.ts` passes unchanged). With `false` the 7th row has "The opening balances are not posted yet."
  3. `closeCheck("co-in-2026-08")` on the seed gives 7 items, `opening` not done. After `postOpening` it is done. After that journal is reversed it is not done again.
  4. The shrinkage sources of E9.1 count in the `posted` row (one seeded-plus-adjustment case).
- **Verify:** `cd packages/domain && npx vitest run src/finance/periods && cd ../../apps/web && npx vitest run src/modules/money/periods` + dstd + std
- **Deps:** E9.1 (same developer), and **E9.2 merged** (`openingJournal`; cross-developer, hard dependency per the E8 retrospective).

### E9.5 Month close checklist page (M)
- **Files:**
  - `apps/web/src/modules/money/periods/checklist-page.tsx` (new)
  - `apps/web/app/(console)/money/periods/view/page.tsx` (new, thin)
  - `apps/web/src/modules/money/periods/page.tsx:70-76` ("Checklist" link)
  - `apps/web/src/modules/money/periods/close-dialog.tsx:12-101` (delete `CloseDialog` and `linkFor`; keep `ReopenDialog`)
  - `apps/web/src/shell/links.ts:4-47` (`periods` in `RecordKind` and `MONEY_KINDS`)
  - own test `apps/web/src/modules/money/periods/periods.test.tsx` (retarget `:48-52, :59` from the dialog to the page).
- **AC:**
  1. §4.2 and §4.3 as written: title, rows with Done / To do pills and links, the exceptions sub-list, "Checking the period...", "Nothing stops this period from closing.", "Check again", "Close period" (enabled only when every row is done), the toast, the closed view with "Closed by", and Reopen for the founder.
  2. `recordHref("periods", "co-in-2026-08")` = `/money/periods/view?id=co-in-2026-08`.
  3. A period id that does not exist shows **"co-in-2026-99 does not exist."** (the existing `closeCheck` sentence) with a back link.
  4. The "Checklist" link appears only on open rows and only with `period.close`. Closed rows keep "Reopen".
  5. `CloseDialog` is gone (grep: 0 references).
- **Verify:** `cd apps/web && npx vitest run src/modules/money/periods src/shell` + std
- **Deps:** E9.4 (same developer). `links.ts` is shared with E9.1 (same developer, in order).

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E9.1 (M) | E9.2 (M) | both merged |
| 2 | E9.4 (S) | E9.3 (L): unit part (page, route, book link) | each green |
| 3 | E9.5 (M) | E9.3: e2e after E9.5 merges, then the epic gate | founder approval |

Points: **A 5** (E9.1, E9.4, E9.5) · **B 5** (E9.2, E9.3). Total 10.

**File ownership** (no file in both queues):
- **A:** `finance/books.ts`, `finance/post-stock.ts`, `finance/periods.ts`, `money/posting.ts`, `shell/links.ts`, `seed/money/accounts.json`, `money/periods/data.ts`, `periods/page.tsx`, `periods/close-dialog.tsx`, `periods/checklist-page.tsx`, the `/money/periods/view` route, `periods/periods.test.tsx`.
- **B:** `finance/opening.ts`, `finance/chart.ts`, `money/opening/data.ts`, `money/opening/opening-page.tsx`, the `/money/books/opening` route, `money/books/detail.tsx`, `e2e/e9-opening-shrinkage-close.spec.ts`.

**Cross-developer deps:**
- E9.4 (A) imports `openingJournal` from E9.2 (B). It starts only after E9.2 is merged.
- E9.3's e2e (B) needs E9.1, E9.4 and E9.5 (A).
- B's `opening/data.ts` imports `goLiveOf` from `money/posting.ts` (A), read only. It exists today, so there is no wait.

## 7. Spec changes (for the test writer; developers do not edit these)

**A. The chart grows by one system account (E9.1).** Change 37 → 38 and 45 → 46; nothing else in these tests changes.
- `packages/domain/src/finance/books.test.ts:15-17` (37 → 38, unique 38). The developer edits this one (non-edge).
- `packages/domain/src/finance/chart.test.ts:18-19, 80` (37 → 38). Developer (non-edge).
- `packages/domain/src/finance/books-periods.edge.test.ts:67` (the plan's code list in order gains 5300 "Stock shrinkage" at the end).
- `packages/domain/src/finance/chart.edge.test.ts:38-39` (A2 map gains `5300: cost-of-sales`, 38), `:136`, `:150` (37 → 38).
- `apps/web/src/modules/money/chart/seed.test.ts:16, 27-29` (45 → 46). Developer (non-edge).
- `apps/web/src/modules/money/chart/seed.edge.test.ts:37, 51, 74, 81, 107, 126` (45 → 46), `:92, 114` (37 → 38).
- `apps/web/src/modules/money/chart/chart-page.test.tsx:89` (45 → 46). Developer (non-edge).
- `apps/web/src/modules/money/chart/chart-page.edge.test.tsx:131, 149, 163, 197, 248, 273, 451` (45 → 46), `:439-452` (System pills 37 → 38).
- `apps/web/src/modules/money/money-data.edge.test.tsx:280-290` ("1–25 of 45" → "1–25 of 46", 45 → 46), `:283` (37 → 38).
- Unchanged on purpose: `money/reports/chart-reports.edge.test.tsx:331` adds founder account **5200** (ruling e: no clash). P&L, balance sheet, trial balance and store P&L seed figures are unchanged (no shrinkage journal in the seed).

**B. The close dialog becomes a page (E9.5).** Retarget each case; do not drop any assertion.
- `apps/web/src/modules/money/periods/periods.edge.test.tsx:67-69` (helper: click the "Checklist" link / render the page; list name "Close checklist"), `:95` (count "Checklist" links instead of "Close" buttons), `:122-182` ("Close period" disabled / enabled, "Nothing stops this period from closing.", now on the page), `:248-263` (Reopen: unchanged dialog).
- `apps/web/e2e/money-posting.spec.ts:33-36` (close helper: go to the checklist page), `:155-161` ("Blockers" list → "Close checklist" rows; "Keep it open" → "Back to periods"), `:173-178` (closed: no "Checklist" link), `:183-184` (the not-ended sentence on the page), `:206` ("Close" button → "Checklist" link).
- `apps/web/e2e/money-stock-ic.spec.ts:124-128, 195-217, 239-240` (the same retargeting).
- `apps/web/e2e/money-roles.spec.ts:31` still passes (0 "Close" buttons), but it would test nothing. Retarget it to 0 "Checklist" links.
- New in every close flow: the checklist has the `opening` row, so a spec that closes a period must post opening balances first. `money-posting.spec.ts` and `money-stock-ic.spec.ts` get a small "post opening balances" step in their close helper (R1 example amounts; SGD for `co-sg`).

**C. Unchanged on purpose (checked):**
- `packages/domain/src/finance/periods.test.ts`: `openingPosted` is optional, so `closeBlockers` gives the same output.
- `post-stock.test.ts`, `post-stock-ic.edge.test.ts`: `postCogs` and `postCapitalisation` are unchanged.
- `money/posting*.test.tsx`: the seed has no adjustment or count-correction movement (ruling d).
- `apps/web/e2e/stock-counts.spec.ts`, `wave-g-stock.spec.ts`, `stock-levels-receipts.spec.ts`: they create adjustments or approve counts, but never open Money.
- `shell/links.test.ts`, `links.edge.test.ts`, `money-links.edge.test.ts`: the new kinds are additive. The test writer checks for any enumeration of every kind.

**Web chunks for the per-story runs:** money, shell, data/seed. The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Opening balances: only asset, liability and equity accounts, and they must balance exactly (no "opening balance difference" account)? | D1: yes. |
| FQ2 | Do you need opening balances per supplier (what you owe each one) and per customer at go-live, or is one total per account enough for now? | D2: one total per account. Per supplier comes with E13, per customer with E26. |
| FQ3 | Stock shrinkage: one account "5300 Stock shrinkage" inside cost of goods sold, with found pieces netted against it? Or a separate expense line? | D3: one account in cost of goods sold. |
| FQ4 | Samples given away by adjustment: post them to shrinkage, or to marketing? | D4: shrinkage. |
| FQ5 | Should a stock count that is counted but not yet approved stop the month from closing? | D5: no. Its correction posts on the approval date. |
| FQ6 | Should a month be blocked from closing until the opening balances are posted? | D6: yes. |
| FQ7 | Opening inventory value: type it in by hand, or take it from the stock ledger's value on the go-live day? | D7: by hand on 1300. |
| FQ8 | Who may post opening balances? | D8: finance and the founder. |

## 9. Retrospective
(empty; filled after the founder's approval)
