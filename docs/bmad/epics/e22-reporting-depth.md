# Epic E22: Reporting depth (P&L and balance sheet compare, general ledger, cash flow, GST by rate/HSN, vendor statement, stock value as of a date, inventory turns)

Status: **plan approved with defaults FQ1-FQ8 2026-12-22; building on main.** Planner: lean-planner (Opus). Initiative I6 Finance depth, gap-matrix row `docs/benchmark/census/ginesys/gap-matrix.md:264` (L, depends on E8, which is done). It also closes S6C.9 (`docs/plan.md:997`). ADRs **ADR-213 to ADR-217**. **7 stories, 13 points, 3 developers.**

ADR-075 is binding:
- every report is a read-only screen with filters and a CSV download;
- no new dependency, so no PDF and no XLSX (FQ7);
- no posting, no new store and no new permission;
- the reports only read the journals, invoices, runs and movements that already exist.

Pure maths lives in `packages/domain` with tests. Screens use the page kit (`packages/ui/CATALOG.md`: `SimpleTable`, `SelectFilter`, `Field` + `Input type="date"`, `DataTable`, `ListScreen`) and the CSV helper `apps/web/src/modules/buying/reports/csv.ts` (`toCsv`, `downloadCsv`).

Line numbers are from `main` at `43aaa8bf`. Developers re-map lines by symbol name before each brief.

## 0. Inputs
| Source | Finding |
|---|---|
| Gap matrix `:264` | E22 = P&L/BS by period with compare and %; GL per account; vendor statements; GST liability by rate/HSN; stock valuation as of a date + movement detail + turns/days on hand; cash flow. |
| Bigcapital gap check `docs/benchmark/census/bigcapital/gap-check.md:42,58-66,91-92` | P&L/BS compare PARTIAL; cash flow MISSING; GL per account MISSING; vendor statement MISSING; valuation as of a date PARTIAL. |
| Bigcapital report logic `docs/benchmark/census/bigcapital/accounting-reports.md:52-69` (AGPL: study the logic, do not copy code) | **BS/P&L:** previous period and previous year with amount and % change; % of income. **Cash flow (indirect):** operating = net income − Δ(A/R, inventory, other current assets) + Δ(A/P, tax, other current liabilities); investing = −Δ fixed assets; financing = Δ long-term liabilities + Δ equity; closing cash = opening cash + net change. **GL:** opening, entries with a running balance, closing. **Vendor transactions:** opening, entries, running balance. **Inventory item details:** running qty and value. |
| ENZI-ERP-V1 `docs/benchmark/census/enzi-erp-v1-review-2.md:16` (RULE-E1-49) | Net sales exclude tax, after discounts and returns. Every figure carries its period, denominator and refresh time. Taken: each report shows "Posted up to …" as `pnlPack` already does (BR-E1-19). |
| `docs/plan.md:997` S6C.9 | Turns = COGS ÷ average inventory value per period, by store, department and style, using Finance valuation; days on hand; on the stock reports page with CSV. |

## 1. What exists (HAVE / PARTIAL / MISSING)
| Item | State | Where |
|---|---|---|
| P&L by period | PARTIAL: fixed columns (this month, last month, FY to date); no period picker, no compare % | `apps/web/src/modules/money/reports/pnl.tsx:21-38` `pnlPack` (pinned by `reports.edge.test.tsx:67-91` and `chart-reports*.test.tsx`), maths `packages/domain/src/finance/statements.ts:20-44` `profitAndLoss` |
| Balance sheet | PARTIAL: as at today only, no compare | `money/reports/balance-sheet.tsx:15-61`, `statements.ts:56-69` `balanceSheet` |
| Trial balance by FY or period | HAVE | `money/journals/trial-balance.tsx`, `packages/domain/src/finance/journal.ts:131-170` `trialBalance` |
| GL per account (running balance) | MISSING. The journal list filters by company, period and source only (`money/journals/list.tsx:59`). | n/a |
| Journal-line and monthly CSV export | HAVE | `packages/domain/src/finance/export.ts`, `money/reports/liabilities.tsx:50-56` |
| Cash flow | MISSING. Chart sub-types exist: cash, receivable, inventory, current-asset, fixed-asset, payable, tax, current-liability, long-term-liability, equity (`finance/books.ts:32-38`). | n/a |
| GST by GSTIN (document level) | HAVE: tax invoice register | `apps/web/src/modules/selling/reports/aggregate.ts:62-90` `invoiceRegister` |
| GST by rate/HSN | MISSING. Lines carry `hsn`, `rate`, `taxable`, `cgst`, `sgst`, `igst` (`packages/domain/src/sales/invoice.ts:39-49`). Stored in `selling/tax-invoices/data.ts:24-44` (`useTaxInvoices`, `useCreditNotes`). GL accounts are in `finance/gst-accounts.ts` (2200/2210/2220 output, 1400/1410 input). | n/a |
| Payables ageing | HAVE | `finance/payables.ts:92-130` `apAgeing`, `money/payables/ageing.tsx` |
| Vendor statement | MISSING. Journal lines carry no party (`journal.ts:7-16`), so the statement comes from documents: supplier invoices (`toPayableInvoice`, `money/payment-runs/data.ts:65`), notes and advances (`useOpenCredits` `:119-125`, `isOpenCredit` `payables.ts:55`), and paid runs (`payment-run.ts:24-50`, `paidOn`). | n/a |
| Stock valuation (style cost) as of a date | HAVE | `apps/web/src/modules/stock/reports/aggregate.ts:96-110` `valuationRows`, the "Valuation" tab of `stock/reports/reports-page.tsx:25-33` |
| Finance valuation (moving average) | PARTIAL: as of today only. Movements are not cut at `asOf`: `stockValue` sums every movement. | `money/landed-costs/data.ts:144-166` `valuation`, screen `money/landed-costs/stock-value.tsx:51` (`asOf = localToday()`) |
| Movement detail | HAVE (pieces): movements register with date, kind, place and SKU filters plus CSV | `stock/reports/aggregate.ts:82-93` `movementRegister`. Value per movement: FQ5. |
| Inventory turns and days on hand | MISSING | n/a |

## 2. Rulings (orchestrator, proposed)
- **(a)** The existing P&L, Store P&L, balance sheet and `pnlPack` stay unchanged, so no test is weakened. The compare view is a new tab "Compare periods" on `/money/reports`. Cash flow and GST summary are also new tabs there.
- **(b)** The general ledger is a new route under Journals, reached from each account code on the trial balance.
- **(c)** The vendor statement is a new route under Payables. Payables gets one link per supplier row.
- **(d)** Turns are a new report on the stock reports page, and use Finance valuation.
- **(e)** Every amount is worked in minor units, as `trialBalance` and `valuation` already do. Invoice rupees are taken to paise with `toMinor`.
- **(f)** Visibility follows the host page: `/money/**` uses the money area and the stock report uses stock. No new permission.

## 3. Rules

**R1 Periods (E22.1).** `periodRange(periods, companyId, basis, anchor)`.
- `basis`: `month | quarter | year`. Quarters are periods 1-3, 4-6, 7-9 and 10-12 of a fiscal year, in start order.
- It returns `{ label, from, to } | null`. `null` means "No period".
- `comparePeriod(…, "previous" | "last-year")`: "previous" is the range of the same basis just before. "last-year" is the same slot in fiscal year − 1. A missing range gives `null`.

**R2 Compare (E22.1).** `compareStatements(journals, chart, companyId, cur, prev)` returns, for each P&L line (the `profitAndLoss` keys) and each BS line (the `balanceSheet` keys):
- `{ current, previous, change, changePct }`, where `changePct = round1((current − previous) / |previous| × 100)`, or `null` when `previous = 0`;
- for P&L, also `pctOfRevenue = round1(line / revenue × 100)`, or `null` when revenue is 0.

The BS for a range is as at `to`: TB from the earliest period start to `to`, and the result to date, the same way as `balance-sheet.tsx:27-29`. Never `-0`.

**R3 General ledger (E22.2).** `generalLedger(journals, chart, { companyId, account, from, to })` returns:
- `{ opening, rows: { date, number, memo, source, debit, credit, balance }[], closing }`;
- rows in date-then-number order;
- balance on the account's normal side, so `closing` equals the `trialBalance` row's `closing`;
- an unknown code is read on the debit side;
- `from > to` gives an empty result with opening = closing = 0.

**R4 Cash flow (E22.3, indirect, ADR-215).** `cashFlow(rows: TrialRow[], chart)` for one range.
- Δ = `closing − opening` per row (normal side).
- Result = `profitAndLoss(rows).result`.
- Operating = result − Δ(receivable, inventory, current-asset) + Δ(payable, tax, current-liability) ± Δ of codes not in the chart (line "Unclassified", read on the debit side).
- Investing = −Δ(fixed-asset).
- Financing = Δ(long-term-liability, equity).
- Cash = sub-type `cash` (1100, 1110, 1120, 1130, 1140).
- It returns `{ lines…, net, openingCash, closingCash, difference }`, where `difference = openingCash + net − closingCash` and is 0 on balanced books.

**R5 GST by rate/HSN (E22.4).** `gstByRateHsn(invoices, notes, { from, to, gstin? })`:
- groups lines by `supplierGstin × rate × hsn`;
- sums `qty`, `taxable`, `cgst`, `sgst`, `igst`, `total` in paise, then back to rupees;
- credit notes count negative;
- dates inclusive;
- rows sorted by GSTIN, then rate, then HSN, with a totals row.

`gstCheck(rows, tbRows)` gives:
- output tax from documents against the movement of 2200 + 2210 + 2220 in the range, and the difference;
- input = movement of 1400 + 1410;
- "Net payable (indicative)" = output GL − input.

The screen always says "Prepared from ENZI records. File GSTR-1 and GSTR-3B on the portal." (FQ3, FQ4).

**R6 Vendor statement (E22.5).** `vendorStatement({ invoices, notes, runs, supplierId, currency, from, to })`:
- Credits (we owe more): invoices whose status is not `draft`, on `invoiceDate`, for `totalMinor`.
- Debits:
  - notes with status `acknowledged` or `settled` whose type is debit-note, advance, or credit-note-request with `credited`, on `raisedOn`;
  - paid runs, per item for the supplier, on `paidOn`, for `amountMinor`, reference = item `reference`.
- Opening = credits − debits before `from`. Rows have a running balance; closing at `to`.
- One statement per currency. Same-day order: invoices, then notes, then payments, then number.

**R7 Valuation as of a date (E22.6).** `valuation(i, companyId, asOf)` cuts `i.movements` to `dateOf(m.at) <= asOf` before `stockValue`. The GL figure is cut the same way: journals dated ≤ `asOf`. Today's result is unchanged, so existing tests stay green.

**R8 Turns (E22.6, ADR-216).** `inventoryTurns(lines: { key, label, cogsMinor, openingMinor, closingMinor }[], days)`:
- average = (opening + closing) / 2;
- turns = round2(cogs / average) and daysOnHand = round1(average / cogs × days), both `null` when average ≤ 0 or cogs ≤ 0;
- a total row is worked from the summed inputs, not by summing the ratios.

`turnsLines(movements, costsAt, from, to, keyOf)` builds the inputs:
- COGS = (sale − sale-return pieces in the range) × average cost at `to`;
- opening = pieces at the day before `from` × average at that day;
- closing = pieces at `to` × average at `to`;
- `keyOf` is store (locationId), department (style.departmentId) or style;
- garments only; SKUs with no cost go to an "unvalued" list.

## 4. Stories
In Verify:
- "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`.
- "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.

Thin routes and own `*.test.*` files do not count toward the 5-file limit. Domain tests pin `today = "2026-12-22"`. Web tests use `vi.setSystemTime(new Date("2026-12-22T10:00:00+05:30"))` with `shouldAdvanceTime`.

### E22.1 Compare periods: P&L and balance sheet with change and % (M) — Dev A
- **Files:**
  - `packages/domain/src/finance/compare.ts` (new: `periodRange`, `comparePeriod`, `compareStatements`);
  - `apps/web/src/modules/money/reports/compare.tsx` (new);
  - `money/reports/page.tsx:14-35` (add tab `compare`, label "Compare periods");
  - own tests `compare.test.ts`, `compare.test.tsx`.
- **AC:**
  1. R1: month, quarter and year ranges for co-in (April start) and co-sg. Quarter 3 of FY 2627 is 2026-10-01..2026-12-31. "previous" of April is March of the year before, or `null` when no period. "last-year" with no earlier FY gives `null`.
  2. R2: change and % are right. `previous = 0` gives `null` (shown "–"). Revenue 0 gives `pctOfRevenue null`. There is no `-0`. BS `difference` is 0 on the seed.
  3. Filters: Company, Basis (Month / Quarter / Fiscal year), Period (the company's periods, default the one that holds today), Compare with (Previous period / Same period last year). They use `SelectFilter`/`Select` in `Field`.
  4. Two `SimpleTable`s (P&L and Balance sheet) with columns Line · current · previous · Change · Change % (and % of revenue for P&L). Header line "Posted up to …".
  5. "Download CSV" writes `<IN|SG>-compare-<from>-<to>.csv` with the raw minor-to-major values.
  6. The existing P&L, Store P&L, BS and Liabilities tabs and their tests are unchanged.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance/compare --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/reports --maxWorkers=1` + dstd + std.
- **Deps:** none.

### E22.2 General ledger per account (M) — Dev B
- **Files:**
  - `packages/domain/src/finance/general-ledger.ts` (new, `generalLedger`);
  - `apps/web/src/modules/money/journals/general-ledger.tsx` (new);
  - route `apps/web/app/(console)/money/journals/general-ledger/page.tsx` (new, thin);
  - `money/journals/trial-balance.tsx` (additive: account code becomes a link to `/money/journals/general-ledger?company=…&account=…&from=…&to=…` for the chosen scope);
  - own tests.
- **AC:**
  1. R3: the closing equals the `trialBalance` closing for every seeded account in co-in and co-sg FY 2627. Liability accounts read on the credit side. An unknown code reads debit. `from > to` gives an empty result. A reversal and its original both show.
  2. Filters: Company, Account (chart accounts, active and retired), From, To (default the FY that holds today). Opening row, rows, and a closing row in `DataTable` (searchable by memo/number). Journal number links to `/money/journals/view?id=…`.
  3. CSV `<IN|SG>-GL-<code>-<from>-<to>.csv` with Date, Journal, Memo, Source, Debit, Credit, Balance.
  4. "Choose an account to see its ledger." when no account is chosen. `ErrorState` on load failure.
  5. Trial balance rows link to the GL with the same scope. The rest of the trial balance tests are unchanged.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance/general-ledger --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/journals --maxWorkers=1` + dstd + std.
- **Deps:** none.

### E22.3 Cash flow, indirect (S) — Dev A
- **Files:**
  - `packages/domain/src/finance/cash-flow.ts` (new, `cashFlow`);
  - `apps/web/src/modules/money/reports/cash-flow.tsx` (new);
  - `money/reports/page.tsx` (add tab `cash-flow`, label "Cash flow");
  - own tests.
- **AC:**
  1. R4: on a balanced fixture `difference = 0`. A sale for cash raises operating. A buy on credit nets to 0 operating cash. A share-capital journal is financing. A fixed-asset debit is investing (fixture account). An unknown code appears as "Unclassified" and still ties.
  2. The screen reuses E22.1's Company/Basis/Period filters (the `periodRange` import). One `SimpleTable` with Operating / Investing / Financing sections, Net change, Opening cash, Closing cash, Difference.
  3. A non-zero Difference shows a red `StatusPill` "Does not tie".
  4. CSV `<IN|SG>-cash-flow-<from>-<to>.csv`.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance/cash-flow --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/reports --maxWorkers=1` + dstd + std.
- **Deps:** E22.1 (shares `page.tsx` and the period helper).

### E22.4 GST liability by rate and HSN (M) — Dev A
- **Files:**
  - `packages/domain/src/sales/gst-summary.ts` (new: `gstByRateHsn`, `gstCheck`);
  - `apps/web/src/modules/money/reports/gst-summary.tsx` (new; reads `useTaxInvoices`, `useCreditNotes` from `selling/tax-invoices/data.ts` and `useGstRegistrations` read-only);
  - `money/reports/page.tsx` (add tab `gst`, label "GST summary");
  - own tests.
- **AC:**
  1. R5: the 5% and 18% rows split by HSN. A credit note reduces its own rate/HSN row. IGST-only and CGST/SGST rows add up. The boundary dates are included. A GSTIN filter keeps only that GSTIN. The paise sums do not drift (for example 0.1 + 0.2).
  2. `gstCheck`: output from documents against GL 2200+2210+2220 movement for co-in. Difference is shown. Input 1400+1410. Net payable (indicative) = output GL − input.
  3. Filters: GSTIN (`SelectFilter`, "All GSTINs"), From, To (default the current month). `SimpleTable` with a totals footer. A check block with three figures. The sentence "Prepared from ENZI records. File GSTR-1 and GSTR-3B on the portal."
  4. CSV `GST-<from>-<to>.csv` (GSTIN, Rate %, HSN, Qty, Taxable, CGST, SGST, IGST, Total).
  5. Empty range: "No tax invoices or credit notes in this range."
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/sales/gst-summary --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/reports --maxWorkers=1` + dstd + std.
- **Deps:** E22.3 (shares `page.tsx`; same developer, in order).

### E22.5 Vendor statement (M) — Dev B
- **Files:**
  - `packages/domain/src/finance/vendor-statement.ts` (new);
  - `apps/web/src/modules/money/payables/statement.tsx` (new; uses `invoiceHooks`, `poHooks`, `toPayableInvoice`, `useOpenCredits().all`, `runHooks` read-only);
  - route `apps/web/app/(console)/money/payables/statement/page.tsx` (new, thin);
  - `money/payables/page.tsx` (additive: "Statement" link per supplier in the ageing/due view);
  - own tests.
- **AC:**
  1. R6: invoice, then debit note, then paid run nets to 0. A draft invoice is left out. A cancelled or unpaid run is left out. A `raised` (not acknowledged) note is left out. An uncredited credit-note request is left out. The opening is built from rows before `from`. Same-day order is as in R6. Two currencies give two statements.
  2. Filters: Supplier (`SelectFilter`), From, To (default FY to date). The query string `?supplier=` preselects. `DataTable` with Date, Document, Reference, Debit, Credit, Balance. Opening and closing rows.
  3. CSV `statement-<supplier code>-<currency>-<from>-<to>.csv`.
  4. "Choose a supplier." when no supplier is chosen. A supplier with nothing in range shows the opening balance only.
  5. The payables tests are unchanged apart from the new link.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance/vendor-statement --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/payables --maxWorkers=1` + dstd + std.
- **Deps:** none.

### E22.6 Stock value as of a date and inventory turns (L) — Dev C
- **Files:**
  - `money/landed-costs/data.ts:144-166` (R7 cut by `asOf` for movements and the GL figure);
  - `money/landed-costs/stock-value.tsx:51` (an "As of" date `Input` in `Field`, default today);
  - `packages/domain/src/finance/turns.ts` (new: `inventoryTurns`, `turnsLines`);
  - `apps/web/src/modules/stock/reports/reports-page.tsx:25-33` (new report `turns`, label "Inventory turns");
  - own tests.
- **AC:**
  1. R7: value as of yesterday leaves out today's receipt. Today's value equals the current output, so the existing `stock-value`/landed-cost tests stay green. A future date equals today.
  2. R8: worked example COGS 120,000, opening 50,000, closing 70,000, 30 days → turns 2.00, days on hand 15.0. Average 0 or COGS 0 gives "–". The total row is worked from summed inputs. A sale-return in the range lowers COGS. Material (`mat-`) SKUs are left out. Unvalued SKUs are listed.
  3. Turns filters: Company (books; default co-in), Group by (Store / Department / Style), From, To (default the current fiscal month). The columns are Name, COGS, Opening value, Closing value, Average, Turns, Days on hand. The note says "Finance valuation (moving average); COGS = pieces sold × average cost at the end date."
  4. CSV through the page's existing table/CSV path. The other stock reports are unchanged.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance/turns src/finance/valuation --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/landed-costs src/modules/stock/reports --maxWorkers=1` + dstd + std.
- **Deps:** none.

### E22.7 Epic e2e and gate (S) — Dev C
- **Files:** `apps/web/e2e/e22-reporting-depth.spec.ts` (new).
- **AC:**
  1. `page.clock.install({ time: new Date("2026-12-22T10:00:00+05:30") })`, signed in as the seeded finance user.
  2. **Money reports:**
     - Compare periods (Quarter, Previous period): the P&L shows a Change % cell and the BS Difference is 0.00;
     - Cash flow Difference is 0.00;
     - GST summary shows a 5% row for HSN 6109 and the portal sentence;
     - one CSV download is caught (`page.waitForEvent("download")`).
  3. **Trial balance:** 2200 opens the GL, and its closing matches the TB cell.
  4. **Payables:** Statement for a seeded supplier with a paid run shows the closing balance.
  5. **Stock reports:** Inventory turns by Store shows a Turns column. Stock value "As of" yesterday changes the total, or equals it when nothing moved.
- **Verify:** under the heavy lock, `pnpm build && cd apps/web && nice -n 19 pnpm e2e e2e/e22-reporting-depth.spec.ts e2e/e8-chart-store-pnl.spec.ts e2e/money-store-reports.spec.ts e2e/stock-views.spec.ts --workers=1`. Then the epic gate.
- **Deps:** E22.1 to E22.6 merged.

### 4.1 Balance (S=1, M=2, L=3)
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | E22.1 (2) | E22.2 (2) | E22.6 (3) |
| 2 | E22.3 (1) | E22.5 (2) | - |
| 3 | E22.4 (2) | - | E22.7 (1) after all merges |

Points: A 5, B 4, C 4 = 13.
- `money/reports/page.tsx` is only in Dev A's queue (E22.1, then E22.3, then E22.4).
- `trial-balance.tsx` and `payables/page.tsx` are only in Dev B's queue.
- `landed-costs/*` and `stock/reports/reports-page.tsx` are only in Dev C's queue.
- E22.3 imports E22.1's `periodRange` and runs after it is green.
- No file is in two queues.

## 5. Founder questions (none blocking; the demo defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Should the compare view be month / quarter / fiscal year against the previous period or the same period last year, or do you need custom ranges? | Those three bases and two compares; no custom range. |
| FQ2 | Cash flow: is the indirect method (from the result and balance changes) enough, or do you want the direct method (receipts and payments)? | Indirect (ADR-215). |
| FQ3 | GST summary: output tax by GSTIN × rate × HSN from our invoices and credit notes, checked against the GL. Is input credit as one GL total enough, or do you need input by rate/HSN from supplier invoices? | Output by rate/HSN; input as a GL total. |
| FQ4 | Should ENZI prepare a GSTR-1 / GSTR-3B JSON file? | No; a CSV only, and the founder or the CA files on the portal. |
| FQ5 | Movement detail: is the existing movements register (pieces) enough, or do you need value per movement? | Pieces only (the register exists); value is shown in the as-of valuation. |
| FQ6 | Turns: COGS = pieces sold × moving-average cost at period end, by store, department or style. Or should turns use COGS from the ledger (store only)? | Pieces × average (ADR-216); labelled on screen. |
| FQ7 | Do you want PDF or Excel downloads? This needs a new dependency. | No; CSV only (opens in Excel). |
| FQ8 | Vendor statement: should an invoice count from its invoice date even before it is approved? | Yes: every invoice except a draft, from its invoice date. |

## 6. ADR candidates (append after ADR-212)
- **ADR-213** Reporting depth stays read-only and additive. The existing P&L, BS and `pnlPack` shapes are kept, and compare is a new tab. Reports are worked in minor units in `packages/domain`. CSV is the only export (no new dependency, FQ7).
- **ADR-214** Fiscal quarters are periods 1-3/4-6/7-9/10-12 of each book's fiscal year. "Previous" and "last year" are worked from the period table, never from calendar arithmetic.
- **ADR-215** Cash flow is indirect, by chart sub-type, with cash = sub-type `cash` (clearing accounts count as cash). Codes not in the chart go to "Unclassified" operating, so the report always ties.
- **ADR-216** Turns use Finance valuation (moving average): COGS = net pieces sold × average at the end date, and average inventory = (opening + closing) / 2. Not ledger COGS, because journals carry no SKU.
- **ADR-217** Vendor statement from documents (invoices, acknowledged credits, paid runs), not from the GL, because journal lines carry no party. GST summary is from documents and checked against GL 2200/2210/2220, and is "prepared, not filed".

## 7. Test plan
- Each story gets about 10-20 edge tests from `lean-test-writer` (diff + AC only):
  - empty data;
  - range ends included and `from > to`;
  - zero denominators, giving `null`/"–";
  - `-0`;
  - two currencies (co-sg SGD);
  - unknown chart code;
  - reversal journals;
  - credit notes negative;
  - loading and error states;
  - CSV file name and header row;
  - the local time zone at the date edges (pattern `stock/reports/reports-page-tz.edge.test.tsx`).
- No brute-force sweeps (ADR-075).
- One epic e2e (E22.7). The existing money/stock e2e specs run alongside it as regression.

## 8. Out of scope
- GSTR JSON or portal filing.
- E-invoicing.
- TDS reports (E20).
- Bank reconciliation and bank/cash accounts (E23).
- Saved views, per-report roles, PDF/XLSX, period locks (E24).
- A/R ageing and customer statements (E26).
- Budget vs actual.
- Consolidation across books or FX translation.
- Year-end close journals.
- Changes to posting.
- Editing the existing P&L, Store P&L, BS and Liabilities tabs.

## 9. Retrospective
(Empty until the epic is built and approved.)
