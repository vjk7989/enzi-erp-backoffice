# Epic E8: Editable chart of accounts and store P&L (cost centre per location)

Status: inception done (2026-12-17). Planner: lean-planner (Opus), acting as BMAD product owner and analyst.
Supersedes the "fixed starter chart" half of ADR-055 (posting rules stay as ADR-055 says). Thread A, second epic.
E9, E13, E14, E19, E20, E22, E23 and E24 depend on it (`docs/bmad/initiative-back-office.md:65-79`).

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| `docs/benchmark/census/bigcapital/accounting-reports.md:9-19` (Bigcapital, AGPL: logic studied from our notes, no code copied, EE not opened) | 19 account types with a fixed normal side; parent same type and currency, depth ≤5; type fixed after create; delete blocked for predefined accounts or accounts with transactions; inactivate cascades to children. P&L: gross = income − COGS, operating = gross − expenses, net = operating + other income − other expense. Cash flow (E22) needs current / fixed / long-term buckets. |
| `docs/benchmark/census/bigcapital/accounting-reports.md:46-50` | Branches = a dimension on every GL row, reports filter by it. Tracking categories: one option per line, inactive refused. |
| `docs/benchmark/census/bigcapital/gap-check.md:6-7, 48, 51, 57, 94-95` | Chart frozen and flat; sub-types, editing, parents, inactive MISSING; no line dimensions; store P&L MISSING. Sub-phase 2 = this epic: sub-types, editable accounts, parents, inactive, expense accounts, store dimension on lines. |
| `docs/benchmark/census/finance.md:164, 169, 269, 372` (ERPNext, Odoo, SAP, D365) | F02 chart with types and groups (ERPNext group accounts are not postable); F07 analytic dimensions / cost centres. ENZI: stores are masters, not ledger dimensions. |
| `docs/benchmark/census/finance-topup.md:89, 163, 180` | ENZI-ERP-V1 `summariseLines` / `batchDims`: month-end summary by account × dimension. |
| `docs/benchmark/census/enzi-erp-v1-review-2.md:5-20` (ENZI-ERP-V1, second review) | No chart to port (sub-ledger exporting to Tally/Zoho/Xero). Rules weighed: (a) posting rules name a stable key, never a code; (b) posting refuses listing every unmapped line; (c) optional line dimensions, P&L by location = group-by (ENZI-ERP-V1 has no master; we validate against one); (d) closed registry of posting kinds as a gap checklist; (e) net sales = gross − discounts − returns excl. tax, shipping separate, period on every figure; (f) store P&L = summary by account + chosen dimensions. Taken / not taken: §2.6. |
| `docs/benchmark/census/ginesys/gap-matrix.md:185, 306`; `finance.md:23` | F2 row = this epic; F-Q11 = founder Q11 (unanswered). Ginesys FA: ledgers, account groups, sub-groups → our headings. |
| `docs/bmad/ux-flows.md:14-30` | Principles 1, 3, 8, 9 (retire and bring back, history). |
| ADR-055, 056, 057, 063 (`architecture-record-document.md:306-356`) | Chart fixed, "changes go through a new ADR"; journals append-only; WIP account for E19 "as an addendum". |

## 1. Current code (grounding)

| What | Where | Note |
|---|---|---|
| Chart | `packages/domain/src/finance/books.ts:29-87` | `AccountType` 5 values (`:29`); `ChartAccount {code,name,type,normal}` (`:30`); contra-4050 hack (`:37-38`); `STARTER_CHART` 37 frozen (`:42-80`); `account(code)` throws on unknown (`:83-87`). |
| Journal line | `packages/domain/src/finance/journal.ts:7-15` | `{account (code), debit, credit, fx?, memo?}`. **No location / dimension today.** |
| Validation | `journal.ts:36-55` | Returns the FIRST problem; checks `STARTER_CHART` (`:44`). |
| Trial balance | `journal.ts:97-122` | Iterates `STARTER_CHART` (`:116`): lines on other codes are silently dropped. |
| Statements | `packages/domain/src/finance/statements.ts:19-68` | P&L by hard-coded codes (`:25-33`: 4000/4010/4100 − 4050, 5000/5010, 5100, range 6000-6899, 4900 − 6900, 4200). `balanceSheet` by `account(code).type` (`:57`). |
| Posting rules (emit system codes) | `post-selling.ts:28-188` (34 literals), `post-buying.ts` (32), `post-stock.ts:100-111` (8), `intercompany.ts:42-45` (6), `settlement.ts:11, 65, 73`, `liabilities.ts:24, 30` | Unchanged by design (§2.6-1). |
| Web code literals | `money/intercompany/data.ts:76-88`, `intercompany/page.tsx:76`, `landed-costs/data.ts:35`, `payment-runs/data.ts:165`, `store-money/data.ts:29` | System codes only; unchanged. |
| Chart users in web | `money/books/detail.tsx:3, 91` (read-only card of `STARTER_CHART`); `money/journals/manual-form.tsx:4, 129` (picker) | Change. |
| Chart-dependent callers | `money/data.ts:99`, `money/posting.ts:280` (`validateJournal`); `journals/trial-balance.tsx:31`, `reports/balance-sheet.tsx:30-33`, `reports/liabilities.tsx:53`, `reports/pnl.tsx:27` | Must pass the live chart or founder accounts vanish. |
| Posting runner | `money/posting.ts:56-79` (`PostingData`; `landedCosts?` = precedent for optional), `:147-257` (`pendingPostings`): POS invoice `:189` (sale `storeId`), credit note `:200-209` (return `locationId`), till close `:219` (session `storeId`), COGS groups `:239-255` (movement `locationId`, `refType` `pos-sale`) | Store tagging goes here. |
| Journals not seeded | store `money-journals` (`money/data.ts:54-63`) filled by the runner | "Balances identical" = runner output identical except the tag. |
| Reports page | `money/reports/page.tsx:12-16, 31` | Chips picked by name in tests. |
| Locations | `apps/web/src/data/seed/locations.json` | 4 `store` locations (`loc-store-bandra`, `-khan`, `-indira`, `-jubilee`) + office, warehouse, factories, mills. |
| Orders | `packages/domain/src/sales/order.ts:55` | `shipping: z.literal(0)`: no shipping income. |
| Permission / nav | `packages/domain/src/access.ts:101` (`money.post` finance+founder); `apps/web/src/shell/nav.ts:148-155` (pinned by `nav.test.ts`) | Reuse; no nav change. |

## 2. Epic spec

### 2.1 Requirements
- **R1** 18 sub-types under the 5 types: asset `cash`, `receivable`, `inventory`, `current-asset`, `fixed-asset`; liability `payable`, `tax`, `current-liability`, `long-term-liability`; equity `equity`; income `sales`, `sales-returns`, `other-income`, `exchange-gain`; expense `cost-of-sales`, `price-variance`, `operating-expense`, `exchange-loss`. Normal side from type, except `sales-returns` (debit) - replaces the 4050 hack.
- **R2** The 37 starter accounts are **system accounts**: code, type, sub-type locked; never retired; may be renamed and placed under a heading. Posting rules keep their codes (§2.6-1).
- **R3** Founder accounts: code, name, type, sub-type, optional heading. Code = 4 digits, unique, first digit by type (1 asset, 2 liability, 3 equity, 4 income, 5-8 expense). Code, type, sub-type editable until any journal line uses the code; frozen after.
- **R4** Headings: one level. A heading is a founder account with children, has no postings and cannot be posted to; children share its type and sub-type; no heading under a heading; an account with postings cannot become a heading; a system account cannot be a heading.
- **R5** Retire, never delete. Refused for system accounts, for a heading with an active child, and while the balance is not zero in any book. Retired accounts leave pickers and are refused on new journals (reversals allowed); reports still show them. Bring back is allowed, except under a retired heading: bring the heading back first.
- **R6** One chart shared by both books (ADR-055 "same codes in both books" kept).
- **R7** Journal lines gain optional `locationId` (the cost centre). Manual journal lines may name a store (`store`-kind location from the master, validated).
- **R8** The runner tags income/expense lines of store documents: POS invoice (sale store), till close (session store), credit note (return location when a store), COGS / COGS return (movement location when one store and `refType` `pos-sale` / `customer-return`). All else untagged. Amounts and line counts never change.
- **R9** Validation lists every bad account line in one refusal (unknown, retired on a non-reversal, heading, unknown store), so one posting exception names all (ENZI-ERP-V1 rule b).
- **R10** Reports use the live chart: trial balance shows founder accounts, heading row = subtotal of its indented children; P&L lines by sub-type with the same figures as today; balance sheet by type.
- **R11** Store P&L (`/money/reports?report=store-pnl`): IN book; period Select (each month + fiscal year to date, default FY to date), period printed; one column per store, "Not by store (website, head office)", "Company total"; rows = the P&L rows. Company total = existing P&L for the same range. CSV download.
- **R12** Chart screen `/money/books/chart` (links from Books list and book detail): code, name, type, sub-type, heading, status, System pill; add / edit / retire / bring back with activity lines; read-only without `money.post`.
- **R13** Seed: 37 system accounts with sub-types + D3 founder accounts; no seeded journal; runner output on the seed has the same amounts and lines as before E8.

### 2.2 Constraints
- Journals append-only (ADR-056). Journals posted before E8 stay untagged ("Not by store").
- Store versions not bumped. New store `money-accounts` v1. New fields optional or derived, so saved rows keep parsing (a failing row reseeds, `local-store.ts:128-139`).
- Domain functions take the chart **defaulting to `STARTER_CHART`** (`validateJournal`, `trialBalance`, `profitAndLoss`, `balanceSheet`, `account`): existing domain tests pass; every web caller passes the live chart.
- `STARTER_CHART` stays exported, frozen, 37, same order; entries gain `subType`.
- `PostingData` gains optional `locations?`, `chart?` (like `landedCosts?`): fixtures stay valid; no locations = no tags.
- YAGNI: no role→account remap, no channel/department dimension, no posting-kind registry, no per-account P&L breakdown, no opening balances, no ledger report, no change to the journal CSV export. No new dependency or @enzi/ui component.
- Permission: reuse `money.post`. No nav change. Thin route `app/(console)/money/books/chart/page.tsx`.
- Developers never edit `*.edge.test.*`; spec changes go to the test writer (§4).

### 2.3 Done when
1. Every story `[x]` with its commit; gate green (lint, typecheck, domain + web unit in chunks, build).
2. E8.9 Playwright flow passes locally and on the Pages build; Pages republished.
3. The founder approves the published module.

### 2.4 Out of scope
- Opening balances, shrinkage, close checklist: **E9**. Bills without PO / direct expenses to founder accounts: **E14**. WIP (ADR-063): **E19** appends a system account to `STARTER_CHART` (sub-type `inventory`), no schema change. TDS payable: **E20** (`tax`). Period compare, ledger, cash flow: **E22**. Bank accounts: **E23** (`cash`). Lock by module, roles: **E24**.
- Role remap with effective dates and the posting-kind registry (ENZI-ERP-V1 a, d): §2.6.
- Channel / department cost centres (D1); dimensions on balance-sheet lines; store balance sheet.
- Gross / discount split (journals hold taxable value net of discounts, no discount account) and shipping income (`shipping: 0`).

### 2.5 Demo defaults (labelled; founder can change them)
| # | Open question | Demo default |
|---|---|---|
| D1 | Q11 cost centres | **Per store only.** Channel is already split by account (4000 store vs 4010 online). Website, warehouse, head office = "Not by store". Channel/department only if the founder asks. |
| D2 | Which lines carry the store | Income/expense lines of store documents (R8) and manual lines where finance picks a store. Balance-sheet lines untagged. |
| D3 | Seeded founder accounts | Headings **6300 Store running costs** (6310 Store rent, 6320 Store staff salaries, 6330 Store electricity) and **6400 Selling and marketing** (6410 Marketing, 6420 Shipping and courier); **6500 Bank charges**. All `operating-expense`. Shrinkage waits for E9. Chart = 45 accounts (37 + 8). |
| D4 | Rename system accounts | Allowed and logged; code never changes. |
| D5 | Retire with a balance | Refused: "6310 Store rent still has a balance of ₹50,000.00 in ENZI India. Move it first." |
| D6 | Move under another heading | Any time (reporting only), same type and sub-type. |
| D7 | Store P&L columns | Active `store` locations, name order, zeros shown, then "Not by store", "Company total". SG has no stores: IN only, with a note. |
| D8 | Code ranges | First digit by type; free within it. |

### 2.6 Design calls (with reasons)
1. **System code = stable posting key; no remap table (ENZI-ERP-V1 rule a, adapted).** ENZI-ERP-V1 maps roles to external codes because it exports to another package; ENZI owns its books (ADR-053/055). Freezing the 37 system codes gives rules a frozen key with zero change to ~80 literals in rules and ~90 test files. A remap (e.g. importing a Tally chart) needs a later ADR.
2. **System flag from code, not data.** A saved row cannot unlock a system account; `chartFrom(records)` always includes all system accounts, so posting never breaks. E19/E20 add system accounts by appending to `STARTER_CHART`.
3. **Sub-type drives the P&L line**: founder expense accounts land in "Expenses"; today's figures stay identical.
4. **One heading level, headings not postable** (ERPNext groups, Ginesys groups); Bigcapital's 5 levels and postable parents not needed.
5. **Location on the line, validated against the location master** (ENZI-ERP-V1 rule c + master). Store P&L = trial balance filtered by location → same P&L function (rule f), so columns always sum to the company P&L.
6. **Tagging in the runner** via one pure helper `tagStore`; posting-rule signatures and tests unchanged.
7. **Net sales (rule e)**: Revenue is already taxable value (after line discounts, excl. GST) minus returns; no shipping income exists. Every figure shows its period (R11).
8. **Posting-kind registry (rule d)**: diff vs ADR-055 gives count gain/shrinkage (E9), claim receivable (E13), payroll (HR); settlement fee exists (6100, `post-selling.ts:176`). E8 needs no new kind → no registry.

## 3. Stories (build order)

Common: "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`; "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Vitest TZ from config (ADR-064). Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit. Heavy runs under `nice -n 19`, `--maxWorkers=1`.

### E8.1 Chart domain: sub-types, account records, rules - M
- **Goal:** sub-types on the starter chart; pure rules for an editable chart.
- **Files:** `packages/domain/src/finance/books.ts:29-87`; `packages/domain/src/finance/chart.ts` (new); `packages/domain/src/finance/chart.test.ts` (new).
- **AC:**
  1. `ACCOUNT_SUBTYPES` per type as R1; `ChartAccount` gains `subType`, optional `parentCode`, optional `status` (`active|retired`); each `STARTER_CHART` entry has the §5 A2 sub-type; normal side from type except `sales-returns`. `STARTER_CHART` still 37, same order, frozen.
  2. `account(code, chart = STARTER_CHART)`; unknown throws "Account <code> is not in the chart."
  3. `AccountSchema {id, createdAt, updatedAt, code, name (trimmed, 1-60), type, subType (belongs to type), parentId?, status}`; code `^\d{4}$`, first digit by type.
  4. `isSystem(code)`; `chartFrom(records)` → `ChartAccount[]` sorted by code, parent code resolved from `parentId`, missing system accounts added; system code/type/sub-type always from `STARTER_CHART`.
  5. `accountProblem(next, before | undefined, records, postedCodes)` → sentence or `null`: duplicate code; wrong first digit; sub-type not under type; system code/type/sub-type change; code/type/sub-type change once posted; R4 heading rules.
  6. `retireBlocker(account, records, balances)` → R5 / D5 sentence or `null` (`balances` = `{companyId, closing}[]`).
  7. `postedCodes(journals)` = set of codes on any line.
  8. Edge: empty records (= starter chart), code "0999" / "12a4" / " 6310", heading with only retired children (retire allowed), child brought back under a retired heading.
- **Verify:** `cd packages/domain && npx vitest run src/finance/chart src/finance/books` + dstd
- **Out of scope:** journal, statements, web.
- **First tool:** lines given `books.ts:29-87` (graph skipped: lines given).
- **Deps:** none.

### E8.2 Chart-aware journal, statements, store tag - M
- **Goal:** validation, trial balance and statements take the live chart and the location.
- **Files:** `packages/domain/src/finance/journal.ts:7-55, 97-122`; `packages/domain/src/finance/statements.ts:1-68`; `packages/domain/src/finance/chart-journal.test.ts` (new).
- **AC:**
  1. `JournalLineSchema` + optional `locationId` (min 1); old journals parse.
  2. `validateJournal(j, book, chart = STARTER_CHART, storeIds?)`: account problems of **all** lines joined by a space, each `Line <n>: …` - "account X is not in the chart." (wording unchanged), "<code> <name> is retired." (skipped when `j.reversalOf` set), "<code> <name> is a heading; post to one of its accounts.", "store <id> is not a store." (when `storeIds` given). One bad line = today's message. Amount checks after, unchanged.
  3. `trialBalance(journals, range, chart = STARTER_CHART)`: rows for moved accounts sorted by code, each with `type`, `subType`, `parentCode?`; `range.locationId` string = that location only, `null` = untagged only, absent = all. Unknown codes appear as "Unknown account" instead of being dropped.
  4. `profitAndLoss(rows, chart = STARTER_CHART)` by sub-type: revenue = sales − sales-returns; cogs = cost-of-sales; ppv = price-variance; expenses = operating-expense; fxNet = exchange-gain − exchange-loss; otherIncome = other-income. Same shape; existing statements tests pass unchanged.
  5. `balanceSheet(rows, result, chart = STARTER_CHART)` by type.
  6. `storePnl(journals, {companyId, from, to}, storeIds, chart)` → columns `{key, pnl}` per store (given order), `"none"`, `"total"`; stores + none = total for every field but `marginPct`; total = `profitAndLoss(trialBalance(all))`.
  7. `tagStore(draft, locationId, chart)` → copy with `locationId` on income/expense lines only; amounts, order, count unchanged.
  8. Edge: founder expense in P&L expenses; retired account on a reversal accepted; two unknown accounts listed together; empty range; location filter with no match; no -0.
- **Verify:** `cd packages/domain && npx vitest run src/finance` + dstd
- **Out of scope:** web callers.
- **First tool:** lines given.
- **Deps:** E8.1 (same developer).

### E8.3 Chart seed and data layer - M
- **Goal:** stored chart with the demo accounts and `useChart`.
- **Files:** `apps/web/src/data/seed/money/accounts.json` (new); `apps/web/src/modules/money/chart/data.ts` (new); `apps/web/src/modules/money/chart/seed.test.ts` (new).
- **AC:**
  1. Repo `money-accounts` (`version: 1`, prefix `acc`), hooks via `createEntityHooks`; `useChart()` → `{chart: chartFrom(items), records, isPending, isError}`.
  2. Seed = 37 system rows (codes, names, types, sub-types equal `STARTER_CHART`) + D3 (8) = 45 rows; all pass `AccountSchema` and `accountProblem` (no posted codes).
  3. `chartFrom(seed)` has 45 accounts; 6310-6330 under 6300, 6410-6420 under 6400.
  4. `storeIdsOf(locations)` = active `store` ids sorted by name (4 in the seed).
- **Verify:** `cd apps/web && npx vitest run src/modules/money/chart src/data/seed` + std
- **Out of scope:** screens, callers.
- **First tool:** `apps/web/src/modules/money/data.ts:35-66` (repo pattern).
- **Deps:** E8.1 merged.

### E8.4 Posting runner: live chart, store tags, all-lines refusal - M
- **Goal:** postings validate on the live chart and carry the store.
- **Files:** `apps/web/src/modules/money/posting.ts:56-79, 147-290, 335-350`; `apps/web/src/modules/money/data.ts:86-110`; `apps/web/src/modules/money/posting-store.test.tsx` (new).
- **AC:**
  1. `PostingData` + optional `locations?`, `chart?`; `loadPostingData` loads both; `validateJournal` at `posting.ts:280` and `data.ts:99` gets chart and store ids (manual posting too).
  2. R8 tagging via `tagStore` (POS invoice → `sale.storeId`; till close → `session.storeId`; credit note → return `locationId` if a store; COGS / COGS return → shared movement `locationId` if a store and `refType` `pos-sale` / `customer-return`). Web, settlement, points, buying, intercompany untagged.
  3. Seed identity: `pendingPostings(seed)` with and without `locations` = same drafts once `locationId` is removed.
  4. Company P&L of the seed run = sum of `storePnl` store + none columns.
  5. A draft with two unknown accounts → one exception naming both lines.
  6. Edge: no `locations` (no tags), POS sale at a non-store location (untagged), credit note without a return.
- **Verify:** `cd apps/web && npx vitest run src/modules/money/posting src/modules/money/money-data src/modules/money/store-money` + std
- **Out of scope:** UI.
- **First tool:** lines given.
- **Deps:** E8.2, E8.3 merged.

### E8.5 Reports and trial balance on the live chart - M
- **Goal:** founder accounts and headings in trial balance, P&L, balance sheet, liabilities.
- **Files:** `apps/web/src/modules/money/journals/trial-balance.tsx:20-107`; `apps/web/src/modules/money/reports/pnl.tsx:20-60`; `apps/web/src/modules/money/reports/balance-sheet.tsx:25-40`; `apps/web/src/modules/money/reports/liabilities.tsx:50-56`; `apps/web/src/modules/money/reports/chart-reports.test.tsx` (new).
- **AC:**
  1. All four pass `useChart().chart` to `trialBalance` / `profitAndLoss` / `balanceSheet`.
  2. Trial balance: children indented under their heading row; heading row = subtotal (opening, debit, credit, closing); grand totals not double-counted; retired accounts marked "(retired)".
  3. A journal on 6310 Store rent shows in the trial balance and in P&L "Expenses".
  4. Seed figures on P&L, balance sheet, liabilities unchanged (existing tests green).
- **Verify:** `cd apps/web && npx vitest run src/modules/money/reports src/modules/money/journals` + std
- **Out of scope:** store P&L (E8.7).
- **First tool:** lines given.
- **Deps:** E8.2, E8.3 merged.

### E8.6 Chart of accounts screen - L
- **Goal:** add, edit, retire, bring back accounts.
- **Files:** `apps/web/src/modules/money/chart/chart-page.tsx` (new); `apps/web/src/modules/money/chart/account-dialog.tsx` (new); `apps/web/app/(console)/money/books/chart/page.tsx` (new, thin); `apps/web/src/modules/money/books/detail.tsx:80-105`; `apps/web/src/modules/money/books/list.tsx` (link); `apps/web/src/modules/money/chart/chart-page.test.tsx` (new).
- **AC:**
  1. "Chart of accounts" page (eyebrow Money, back to Books): code, name, type, sub-type in plain words ("Cash and bank", "Operating expense"), heading, status; System pill; children under their heading.
  2. "Add account" Dialog: code, name, type, sub-type (filtered by type), heading (same type and sub-type, or none). Save = one record + one activity line ("Added account 6340 Store security"). `accountProblem` sentence under the field; nothing saves.
  3. Edit: system accounts show code/type/sub-type read-only; posted founder accounts too, with "Used in journals".
  4. Retire via ConfirmDialog, refused with the `retireBlocker` sentence; bring back one click; both logged.
  5. Book detail card lists the live chart (+ sub-type, status) with "Edit chart" (only with `money.post`); Books list links "Chart of accounts".
  6. Read-only without `money.post`.
  7. Edge: code clash, retire 6300 with active children refused, retire 1100 refused, heading picker excludes itself.
- **Verify:** `cd apps/web && npx vitest run src/modules/money/chart src/modules/money/books src/modules/money/money-data` + std
- **Out of scope:** journals.
- **First tool:** E1 pattern `apps/web/src/modules/stock/product-setup/level-dialog.tsx`.
- **Deps:** E8.3 (same developer). **Spec change:** §4 item 1.

### E8.7 Store P&L report - M
- **Goal:** P&L by store with company total.
- **Files:** `apps/web/src/modules/money/reports/store-pnl.tsx` (new); `apps/web/src/modules/money/reports/page.tsx:12-31`; `apps/web/src/modules/money/reports/store-pnl.test.tsx` (new).
- **AC:**
  1. Chip "Store P&L" (`?report=store-pnl`); period Select (IN months + "Fiscal year to date", default FY to date); period and "Posted up to <time>" printed.
  2. Columns D7, rows R11, INR; Company total = P&L report value for the same range.
  3. CSV download (same helper as other reports).
  4. Edge: no journals (empty state), a store with no activity (zeros), only untagged journals (all "Not by store").
- **Verify:** `cd apps/web && npx vitest run src/modules/money/reports` + std
- **Out of scope:** channel columns, drill-down.
- **First tool:** `reports/pnl.tsx:20-60` (pack pattern).
- **Deps:** E8.2, E8.3, E8.4 merged.

### E8.8 Manual journal: live accounts and store per line - M
- **Goal:** post to founder accounts and charge a store.
- **Files:** `apps/web/src/modules/money/journals/manual-form.tsx:1-217`; `apps/web/src/modules/money/journals/detail.tsx:60-119`; `apps/web/src/modules/money/journals/manual-store.test.tsx` (new).
- **AC:**
  1. Picker = active, non-heading live accounts ("6310 Store rent").
  2. Each line "Store <n>" Select ("No store" + active stores) → `locationId`.
  3. Refusal lists every bad line (R9).
  4. Journal detail lines table gains "Store" (name or "–").
  5. Edge: retired and heading accounts absent from picker; reversal of a journal on a since-retired account succeeds.
- **Verify:** `cd apps/web && npx vitest run src/modules/money/journals` + std
- **Out of scope:** reports.
- **First tool:** lines given.
- **Deps:** E8.2, E8.3 merged.

### E8.9 E2E and publish - M
- **Files:** `apps/web/e2e/e8-chart-store-pnl.spec.ts` (new).
- **AC (finance user):** add 6340 Store security under 6300 → manual journal Dr 6310 Store rent ₹50,000 store Bandra / Cr 1100 Bank → trial balance shows the 6300 subtotal → Store P&L: Bandra Expenses ₹50,000, Company total = P&L → retire 6310 refused (balance) → retire 1100 refused (system) → a store user sees the chart read-only.
- **Verify:** `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e8-chart-store-pnl.spec.ts --workers=1`, then Pages steps in `hand-off.md`.
- **Deps:** all.

### 3.1 Waves and balance (3 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Dev C | Gate before next |
|---|---|---|---|---|
| 1 | E8.1 (M) | - | - | E8.1 merged |
| 2 | E8.2 (M) | E8.3 (M) | - | both merged |
| 3 | E8.5 (M) | E8.6 (L) | E8.4 (M) | each green |
| 4 | - | E8.7 (M) | E8.8 (M) | each green |
| 5 | - | - | E8.9 (M) + publish | founder approval |

Points: A 6 (E8.1, E8.2, E8.5) · B 7 (E8.3, E8.6, E8.7) · C 6 (E8.4, E8.8, E8.9).
File ownership: `books.ts`, `chart.ts`, `journal.ts`, `statements.ts`, `trial-balance.tsx`, `pnl.tsx`, `balance-sheet.tsx`, `liabilities.tsx` = A; seed, `money/chart/*`, books detail/list, chart route, `reports/page.tsx`, `store-pnl.tsx` = B; `posting.ts`, `money/data.ts`, `manual-form.tsx`, `journals/detail.tsx`, e2e = C. No file in two queues.
Cross-developer deps: E8.3 (B) needs E8.1 (A); E8.4 and E8.8 (C) need E8.2 (A) + E8.3 (B); E8.7 (B) needs E8.4 (C). Each starts only after its deps merge. Waves 1-2 are short serial steps: everything needs the chart domain.

## 4. Seed and migration impact

- **Seed files:** new `seed/money/accounts.json` only. No journal seeded; runner output keeps amounts, accounts, order, count (E8.4 AC3). Demo balances, P&L, balance sheet and liabilities stay identical; new: `locationId` on store lines.
- **Store versions:** not bumped; new store `money-accounts` v1. Journals a visitor posted before E8 stay untagged ("Not by store").
- **Spec changes for the test writer (developers must not edit these):**
  1. `apps/web/src/modules/money/money-data.edge.test.tsx:278-288` ("detail renders the whole 37-account chart"): card lists the live chart → "1–25 of 45", codes = seeded chart sorted by code. `:281` (`STARTER_CHART` length 37) stays true.
  2. `packages/domain/src/finance/journal.edge.test.ts:102-106`, `journal.test.ts:29`: one bad line, wording unchanged - should pass; any case with two bad-account lines now lists both.
  3. `books.test.ts:16-25`, `books-periods.edge.test.ts:66-95`: unchanged (37, order, names, frozen, 4050 debit, `account()` default chart).
  4. `store-money.edge.test.tsx:92, 180` (deposit, settlement exact lines): untagged by design, unchanged.
  5. `journals.edge.test.tsx:63-65, 236, 394`, `apps/web/e2e/money-posting.spec.ts:20-22` pick accounts by name: unchanged; new "Store n" Select and "Store" column must not reuse "Account n" labels.
  6. `reports.edge.test.tsx:168-178` (unknown report → P&L) unchanged; new chip picked by name.
  7. Fixtures building `PostingData` without `locations` / `chart`: unchanged (optional).
  8. Domain posting-rule tests (`post-*`, `intercompany`, `settlement`, `liabilities`): unchanged.
  9. Later: E19's WIP system account will change the 37-count tests; E19 inception lists them.
- **Web suite chunk:** money (+ `data/seed`).

## 5. ADR candidates
- **A1 (supersedes ADR-055's fixed chart)** Editable shared chart: 37 starter accounts are system accounts (code, type, sub-type locked, never retired, renamable); founder accounts added, editable until posted, retired never deleted; one heading level, headings not postable. Posting rules unchanged.
- **A2 18 sub-types drive the P&L lines (and later cash flow).** Starter mapping: cash 1100-1140; receivable 1250; inventory 1300-1320; current-asset 1400, 1410; payable 2000, 2100, 2150, 2500; tax 2160, 2200-2220; current-liability 2300, 2400, 2410; equity 3000, 3100; sales 4000, 4010, 4100; sales-returns 4050; other-income 4200; exchange-gain 4900; cost-of-sales 5000, 5010; price-variance 5100; operating-expense 6000, 6100, 6200; exchange-loss 6900.
- **A3 System code is the posting key; no role→account remap** (ENZI-ERP-V1 remaps because it exports; ENZI owns its books). A remap needs a later ADR.
- **A4 Cost centre = store location on journal lines (Q11 demo default: per store only)**, validated against the location master, tagged by the runner on income/expense lines of store documents; store P&L columns sum to the company P&L.
- **A5 Validation lists every bad line** in one refusal (ENZI-ERP-V1 rule b).
- **A6 Chart permission reuses `money.post`;** screen at `/money/books/chart`, no nav item.
- **A7 Chart-taking domain functions default to `STARTER_CHART`;** web callers must pass the live chart.
