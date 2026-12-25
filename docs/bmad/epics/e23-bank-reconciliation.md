# Epic E23: Bank and cash with reconciliation

Status: inception done (2026-12-23). **Founder approval pending; no build before it.**Plan approved with defaults 2026-12-24; built, gate green and approved by the founder 2026-12-25.**223 to 227** (none of them is used yet in `architecture-record-document.md`). Initiative row `docs/bmad/initiative-back-office.md:78` (size L, depends on E8, done). Gap matrix F3 `docs/benchmark/census/ginesys/gap-matrix.md:186,265`.
**Update 2026-12-24: plan approved by the founder with all defaults; building on track-b.**

**12 stories, 24 points.** Size L is right: six screens, four new stores, and a money rule behind each of match, post and finish.

**Goal.** Finance can see every bank and cash account per company, move money between accounts, import a bank statement, let the system match it to the books, handle only the lines it could not match, and finish with a difference of exactly zero. A month cannot close while an account in use is unreconciled.

ADR-075 applies. The only domain rules are the ones that protect money:
- a statement line is imported once;
- a match always equals the line to the paisa;
- a reconciled range is locked;
- a finish needs a zero difference.

## 1. What exists today
| What | Where | Use in E23 |
|---|---|---|
| One bank account per book: 1100 Bank, plus 1110 Cash in transit, 1120 Till cash, 1130 Card/UPI clearing, 1140 Gateway clearing (all sub-type `cash`) | `packages/domain/src/finance/books.ts:60-64` | 1100 becomes each company's main account |
| Supplier payments: Dr 2000 / Cr 1100 in the SG book. One journal per run and supplier, source `payment`, id = run number. A foreign-currency run books SGD at our day rate, FX to 6900/4900 | `finance/post-buying.ts:322-336`; `money/payment-runs/data.ts` `markPaidNow` | match candidates |
| Advances (Cr 1100) and supplier refunds (Dr 1100) | `finance/supplier-advance.ts:95`, `finance/vendor-credit.ts:123` | match candidates |
| Till close to 1110; bank deposit Dr 1100 / Cr 1110, source `deposit` | `finance/post-selling.ts:148-173`; `money/store-money/data.ts:88` | match candidates |
| Gateway settlement: Dr 1100 net, Dr 6100, Dr 1400 / Cr 1140 or 1130. **One journal per order ref**, dated `payoutOn` | `finance/post-selling.ts:176-188`; `store-money/data.ts:135` | one bank payout = many journals, so group matching is needed |
| Direct expenses: Cr the chosen cash account, never clearing; posted at save | `finance/expense.ts:80-83, 86-110`; `money/expenses/data.ts` | candidates; the save pattern to copy |
| TDS: Cr 2170 at approval. It never touches the bank; the deposit (Dr 2170 / Cr bank) was left out of E20 | `docs/bmad/epics/e20-tds.md` §2.4 | recorded by categorising the bank line to 2170 |
| Posting: `postJournals` is all or nothing, idempotent by source key, and refuses closed periods. The runner `posting.ts:187` has no `payment`, `deposit` or `settlement` source; those post on their own action | `money/data.ts:89`, `money/posting.ts` | reused; `posting.ts` is not edited |
| Reversal | `finance/journal.ts` `reverseJournal`, `isReversed` | undo of a posted match or transfer |
| Period close: `CloseFacts` → `closeChecklist`. An optional fact that is absent leaves its row out (the `openingPosted` precedent) | `finance/periods.ts:6-42`; `money/periods/data.ts:19-40`; `checklist-page.tsx` `linkFor` | the "bank" row is added the same way |
| Opening journal, source type `opening-balance`, dated at go-live (2026-11-01 in the demo) | `finance/opening.ts:7`; `money/opening/data.ts:37` | the starting bank balance |
| Intercompany 1250 (SG) / 2500 (IN). Settling them was "out of scope for the demo" | ADR-058 add. 1; `money/intercompany/data.ts:87-88` | cross-company transfers now settle them |
| CSV: the settlement parser splits on commas and has no quote handling. `toCsv`/`downloadCsv` only write | `finance/settlement.ts:25`; `buying/reports/csv.ts` | no shared reader exists yet (§2.3) |
| Chart: 40 system accounts, 48 seeded; 6500 Bank charges is seeded | `data/seed/money/accounts.json` | E23 seeds no chart account (R1) |
| Page kit: `ListScreen`, `FormScreen`, `RecordGate`/`gateFor`, `useZodForm`, `SelectFilter`, `DataTable` | `packages/ui/CATALOG.md`; `apps/web/src/shell` | every new screen |

Study source, logic only (AGPL, do not copy code): `docs/benchmark/census/bigcapital/banking-inventory.md`, sections categorise, matching, rules and reconciliation.

## 2. Scope
### 2.1 In
- Bank and cash accounts per company, in the book currency.
- Transfers within a company, and Singapore ↔ India.
- Statement CSV import with a column mapping remembered per account.
- Auto-match, manual match, categorise (with or without a remainder), and undo.
- Rules that suggest a category.
- Reconcile to a typed closing balance, finish, and undo the latest.
- One month-close row.

### 2.2 Out (YAGNI)
- Live bank feeds, PDF/XLS/MT940 files, payment execution.
- Accounts in a currency other than the book's, and unrealised FX (E24).
- Choosing the paying account on a payment run. Runs, deposits, settlements, advances and refunds stay on 1100.
- Rules that post without a click; rule ordering screens; amount conditions in rules.
- Reconciling the clearing accounts 1110-1140; petty-cash counts; cheques.
- Editing a posted transfer (reverse it and enter it again).

### 2.3 Boundary with E5 (shared CSV parse / validate / preview)
E5 was being planned in parallel; **I could not see its plan, so its function names are unknown here.** E23.2 is the only story that depends on it.
- **E5 first:** E23.2 uses E5's text-to-rows parser and adds only the bank mapping.
- **E23 first (smallest fallback):** `packages/domain/src/finance/csv.ts` with one function, `parseCsv(text): string[][]`: quoted cells, doubled quotes, commas and line breaks inside quotes, CRLF, BOM. No validation framework and no preview component. E5 then moves or replaces that file and re-points one import.
- The import preview is an ordinary `DataTable` in E23.7. It does not wait for E5.

## 3. Rules
**R1 Accounts.** A bank account belongs to one company and owns **one ledger code**. The seed links `bank-sg-main` (co-sg) and `bank-in-main` (co-in) to 1100. A new account gets the first free code in 1150-1199, created as an ordinary chart account (asset, cash) in the same save. The user never types a code.
- The seed and `STARTER_CHART` do not change, so the **40/48 chart pins and the opening-balances paging do not move**.
- Fields: name, company, kind (bank / cash), bank name, last 4 digits (optional; the full number is never stored), `startOn`. Currency is the book's, read only. Company and `startOn` lock once a statement is imported.
- Seeds: bank name "Demo bank", no digits, `startOn` 2026-11-01.

**R2 Bank entry.** One journal = one entry on the account: the net of its lines on that code, signed (+ in, − out), when not zero. Left out of the matching list:
- journals dated before `startOn`, opening-balance journals and their reversals (they form the starting balance);
- a journal and its reversal, when neither is matched.

**R3 Import.**
- Mapping: header line number (default 1), date column and format (`DD/MM/YYYY`, `YYYY-MM-DD`, `DD-MMM-YYYY`), description, optional reference, and either one signed amount or debit + credit columns. Amounts accept `1,23,456.00`.
- Any bad row refuses the whole file and names the line. At most 500 rows.
- Duplicates: same date, amount, description and reference. If a file holds n copies and the store holds m, only n − m are added, so two genuine ₹250 charges on one day both survive. The message says "{k} lines were already imported".
- A new line dated before `startOn`, after today, or on or before the last reconciled date refuses the file.

**R4 Match invariant.** A matched line names 1..n journals of its account, and **Σ entries = line amount exactly**. A journal is matched at most once per account, so a transfer can match once on each side.

**R5 Auto-match** runs after an import and on "Match again". It posts nothing. In order:
1. Same signed amount, dates within **3 days** (Q15 default), and the entry's source id (run number, DEP-, TRF-, EXP-) appears in the line text.
2. Same amount, within 3 days, with exactly one open entry for the line and one open line for the entry.
3. A group whose total equals the line, within 3 days: all open settlement journals of one payout date, or all open payment journals of one run.

Anything ambiguous goes to "Needs you" with the nearest suggestions (smallest amount gap, then days).

**R6 Post the rest.** The user picks zero or more entries. If the line is not fully covered, they choose an account for the remainder, and one journal dated the line date is posted and joins the match. Zero entries = categorise. One entry + remainder = bank charge or bank FX difference.
- Allowed accounts: active, not a heading, not cash or inventory sub-types, and not the control accounts 1250, 2000, 2100, 2300, 2400, 2410, 2500. Income and expense lines may name a store (co-in only).
- Source key `bank-line:<lineId>:<n>`, where n counts earlier postings of the line. Without n, a line undone and categorised again would be skipped as "already posted".

**R7 Undo match.** Clears the match. If it posted a journal, that journal is reversed on its own date first; if the period is closed, the posting sentence is shown and nothing changes. Refused inside a reconciled range.

**R8 Rules.** "Description contains {text}", direction in / out, for one account → ledger account + optional store. The oldest matching rule wins. A rule only pre-fills the choice; "Accept" posts it.

**R9 Reconcile.** The user types the statement end date and closing balance.
- Starting balance = ledger balance before `startOn` + opening-balance journals (net of reversals).
- Cleared = starting balance + Σ matched lines dated up to the end date.
- **Difference = closing − cleared.** Finish needs difference 0, no unmatched line up to the end date, an end date after the last reconciled one, and not after today.
- Also shown: book balance = closing + entries not at the bank yet − later-dated entries the bank already shows.
- Undo: the latest finished reconciliation only, and only while the month holding its end date is open.

*Worked example (co-in, demo data):* opening 8,00,000.00; the three matched rows of STL-000001 pay out 4,977.69 + 5,465.89 + 3,904.62 = 14,348.20 as one line (R5.3); bank charge 250.00. Closing 8,14,098.20, difference 0. A 5,000.00 deposit not yet at the bank makes the book balance 8,19,098.20.

**R10 Month close.** Row "Bank accounts are reconciled". It is present only when the company has an account with at least one imported statement, and done when each of those is reconciled to the period end or later. Problem text: "{account} is not reconciled to {period end}."

Permission: `money.post` for every write (finance, founder). Auditors read.

## 4. Posting rules
| Event | Book | Debit | Credit | Source key |
|---|---|---|---|---|
| Transfer within a company | that book | to-account | from-account | `bank-transfer:TRF-000001` |
| SG sends to IN | SG | 1250 IC receivable, amount sent | SG account | `bank-transfer:TRF-…:sg` |
| | IN | IN account, amount received | 2500 IC payable | `bank-transfer:TRF-…:in` |
| IN sends to SG | IN | 2500 IC payable, amount sent | IN account | `…:in` |
| | SG | SG account, amount received | 1250 IC receivable | `…:sg` |
| Bank line, money out (charge, rent, TDS deposit) | account's book | chosen account (6500, 6310, 2170) | bank account | `bank-line:<id>:<n>` |
| Bank line, money in | account's book | bank account | chosen account | `bank-line:<id>:<n>` |
| Remainder of a match, bank took more than booked | account's book | chosen account (6500, 6900) | bank account | `bank-line:<id>:<n>` |
| Remainder, bank gave more or took less | account's book | bank account | chosen account (4900) | `bank-line:<id>:<n>` |
| Auto-match, rule saved, finish, undo finish | - | nothing | nothing | - |
| Undo a posted match, reverse a transfer | same | mirror entry | mirror entry | manual reversal |

## 5. Data (localStorage, all v1)
- `bank-accounts` (seed 2), including the remembered `mapping`.
- `bank-lines` (no seed), one record per line, with optional `match { journals, by, at, posted? }`. **Per line, not per statement:** the audit trail stores before and after of each changed field (`apps/web/src/data/local-store.ts` `diff`), so one array of 200 lines would be copied twice on every match and could fill the browser store.
- `bank-rules` (no seed).
- `bank-reconciliations` (no seed), `finished` or `undone`.
- Transfers have no store: the list is read from journals with source `bank-transfer`.

## 6. Stories
In Verify: "+ std" = `pnpm --filter web lint && NODE_OPTIONS=--max-old-space-size=6144 pnpm turbo run typecheck --concurrency=1`; "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm --filter @enzi/domain typecheck`. `D` = `cd packages/domain && nice -n 19 npx vitest run --maxWorkers=1`; `W` = `cd apps/web && nice -n 19 npx vitest run --maxWorkers=1`, each from the repo root.

Thin routes and own `*.test.*` files do not count toward 5 files. Tests pin 2026-12-22, web with `shouldAdvanceTime`. Memoise every array passed to `DataTable` (E20 retrospective). 10-20 edge tests per story. First tool for each developer: the lines in §1.

### E23.1 Domain: accounts and transfers (M, Dev B)
- **Files:** `packages/domain/src/finance/bank-account.ts`, `bank-transfer.ts` (new).
- **AC:** 1. `BankAccountSchema`; digits are empty or exactly 4. 2. `nextLedgerCode` gives the first free code in 1150-1199, skips retired codes, and gives a sentence when full. 3. `bankPostAccounts(chart)` follows R6. 4. `transferDrafts` gives the §4 journals for all three cases; refused: same account, amount ≤ 0, more than 2 decimals, future date, missing received amount across companies. 5. Every draft passes `validateJournal`.
- **Verify:** `D src/finance/bank-account src/finance/bank-transfer` + dstd. **Deps:** none.

### E23.2 Domain: statement parsing (M, Dev A)
- **Files:** `finance/bank-statement.ts` (new); `finance/csv.ts` (new, only if E5 is not merged).
- **AC:** 1. `parseStatement(text, mapping)` follows R3, with whole minor units. 2. The refusal names the line: bad date (31/02), both debit and credit filled, neither filled, missing column, no rows, over 500 rows. 3. `newLines(parsed, stored)` gives n − m copies. 4. `demoStatementCsv(entries)` writes the open entries (settlements grouped by payout date), leaves the newest out and adds one "BANK CHARGES" line of −250.00. It parses back cleanly.
- **Verify:** `D src/finance/bank-statement src/finance/csv` + dstd. **Deps:** none (E5 optional, §2.3).

### E23.3 Domain: matching and rules (L, Dev A)
- **Files:** `finance/bank-match.ts`, `finance/bank-rule.ts` (new).
- **AC:** 1. `bankEntries` follows R2. 2. `autoMatch` follows R5: day 3 matches and day 4 does not; two equal candidates without a reference stay open; the STL-000001 group matches 14,348.20; `PMT-SG-0001` does not match text holding `PMT-SG-00010`. 3. `lineMatch` refuses a sum that is not the line, a journal already used, and a remainder without an account. 4. The remainder draft follows R6 and §4 in both directions, with key step n. 5. `ruleFor(line, rules)` ignores case, respects direction, oldest first.
- **Verify:** `D src/finance/bank-match src/finance/bank-rule` + dstd. **Deps:** E23.1, E23.2 (line type).

### E23.4 Domain: reconciliation (M, Dev B)
- **Files:** `finance/bank-reconcile.ts` (new).
- **AC:** 1. The §3 worked example gives cleared 8,14,098.20, difference 0, book 8,19,098.20. 2. `finishProblems` lists every R9 sentence. 3. An overdrawn (negative) closing works. 4. An entry dated 1 December matched to a 30 November line keeps the book tie. 5. `undoProblem`: not the latest, already undone, month closed. 6. No `-0` in any figure.
- **Verify:** `D src/finance/bank-reconcile` + dstd. **Deps:** E23.3.

### E23.5 Web: accounts list and form (M, Dev B)
- **Files:** `apps/web/src/modules/money/bank/data.ts`, `list.tsx`, `form.tsx` (new); `data/seed/money/bank-accounts.json` (new); `shell/nav.ts:156-165` ("Bank and cash" after "Payment runs"). Routes `/money/bank`, `/new`, `/edit`.
- **AC:** 1. The list shows name, company, kind, book balance and state for both seeds; a company filter; auditors see no "New account". 2. Saving a new account creates its chart account and record together; if either fails, neither stays. 3. Edit changes name, bank name and digits; renaming also renames the chart account except 1100; locked fields are read only. 4. An account whose chart account is retired reads "Closed". 5. The name links to `/money/bank/view`, which E23.7 adds. 6. The seed holds no account number.
- **Verify:** `W src/modules/money/bank src/modules/money/chart src/shell` + std. **Deps:** E23.1.

### E23.6 Web: transfers, and expenses pay from their own company's account (M, Dev B)
- **Files:** `money/bank/transfers.ts`, `transfers-page.tsx` (new, list and dialog); `bank/list.tsx` (header link "Transfers"); `money/expenses/data.ts`, `expenses/expense-form.tsx` (additive). Route `/money/bank/transfers`.
- **AC:** 1. A transfer posts once on a double click (own queue, as `expenses/data.ts`). 2. Across companies both journals post or neither does; the received amount is pre-filled at the day rate and editable. 3. The Intercompany balances change by those amounts. 4. "Reverse" posts the mirror of every leg together. 5. A closed month shows the posting sentence and saves nothing. 6. An expense cannot be paid from another company's bank account; unlinked cash accounts still work, so the existing 1150 test stays green.
- **Verify:** `W src/modules/money/bank src/modules/money/expenses src/modules/money/intercompany` + std. **Deps:** E23.5.

### E23.7 Web: account page and import (M, Dev A)
- **Files:** `money/bank/lines.ts`, `import-page.tsx`, `detail.tsx` (new). Routes `/money/bank/view`, `/money/bank/import`.
- **AC:** 1. Detail shows the book balance, reconciled-to date and the statement lines. 2. Import: choose a file or paste text, map columns, preview, import. The mapping is remembered. 3. "Load demo statement" fills the text. 4. Importing the same file twice adds nothing and says so. 5. "Remove this import" works while no line of it has a posted journal or is reconciled. 6. Auditors cannot import.
- **Verify:** `W src/modules/money/bank` + std. **Deps:** E23.2, E23.3, E23.5.

### E23.8 Web: match and "Needs you" (L, Dev A)
- **Files:** `money/bank/match.ts`, `needs-you.tsx`, `match-dialog.tsx`, `matched.tsx` (new); `detail.tsx` (tabs Needs you / Matched / Not at the bank yet).
- **AC:** 1. An import runs auto-match; Matched rows say "Matched by the system" or who did it, with Undo. 2. Needs you shows the best suggestion with Accept. 3. The dialog picks several entries, shows what is left, and asks for an account only when something is left. 4. Post and match succeed together: if the journal is refused, the line stays open. A double click posts once. 5. Undo follows R7, and the line can be categorised again. 6. The third tab lists unmatched entries with their total.
- **Verify:** `W src/modules/money/bank src/modules/money/journals` + std. **Deps:** E23.7.

### E23.9 Web: rules (S, Dev A)
- **Files:** `money/bank/rules.ts`, `rules-page.tsx` (new); `match-dialog.tsx` ("Do this every time"); `needs-you.tsx` (pre-fill). Route `/money/bank/rules`.
- **AC:** 1. The checkbox saves a rule, shown as a sentence: "Money out containing 'BANK CHARGES' → 6500 Bank charges". 2. Matching open lines show it as the suggestion; nothing posts until Accept. 3. Rules can be edited and deleted; posted lines do not change. 4. Text of at least 3 characters. 5. A rule to a retired account is skipped and marked.
- **Verify:** `W src/modules/money/bank` + std. **Deps:** E23.8, after E23.10.

### E23.10 Web: reconcile (M, Dev A)
- **Files:** `money/bank/reconcile.ts`, `reconcile-page.tsx` (new); `detail.tsx` (button and past reconciliations); `lines.ts`, `match.ts` (lock). Route `/money/bank/reconcile`.
- **AC:** 1. Two inputs, a live difference, and Finish disabled with the reasons listed. 2. Finish re-checks on fresh data. 3. Lines in the range cannot be undone or removed, and R3 refuses new lines there. 4. Undo follows R9 and keeps the record as "Undone" with who and when. 5. The book-to-bank explanation is shown.
- **Verify:** `W src/modules/money/bank` + std. **Deps:** E23.4, E23.8.

### E23.11 Month-close row (S, Dev B)
- **Files:** `packages/domain/src/finance/periods.ts` (optional `banks` fact, key `bank`); `money/periods/data.ts` (`closeCheck`); `periods/checklist-page.tsx` (`linkFor` → `/money/bank`).
- **AC:** 1. R10, with the row last. 2. With no imported statement the checklist keeps its 7 rows (`close-check.test.ts` unchanged). 3. `closePeriod` refuses with the sentence. 4. Reconciled to exactly the period end is done; one day earlier is not. 5. The other company's accounts do not count.
- **Verify:** `D src/finance/periods src/finance/books-periods`, then `W src/modules/money/periods src/modules/money/intercompany` + dstd + std. **Deps:** E23.10.

### E23.12 E2E and epic gate (M, Dev B with the test writer)
- **Files:** `apps/web/e2e/e23-bank-reconciliation.spec.ts` (new); `apps/web/e2e/money.ts` only if a helper is needed.
- **AC:** Finance posts opening balances and STL-000001, adds petty cash, transfers to it, imports the demo statement, sees the settlement group matched, categorises the charge with "Do this every time", types the closing balance and finishes at zero. Refusals: same file twice, undo of a locked match, auditor cannot import, and a month close blocked by an unreconciled account.
- **Verify:** `cd apps/web && pnpm e2e e2e/e23-bank-reconciliation.spec.ts e2e/money-roles.spec.ts e2e/money-store-reports.spec.ts e2e/e9-opening-shrinkage-close.spec.ts e2e/e14-services-expenses.spec.ts`, then the whole suite in chunks under the heavy lock. **Deps:** all.

## 7. Build order
| Wave | Dev A | Dev B |
|---|---|---|
| 1 | E23.2 | E23.1 |
| 2 | E23.3 | E23.5 |
| 3 | E23.7 | E23.6 |
| 4 | E23.8 | E23.4 |
| 5 | E23.10 | - |
| 6 | E23.9 | E23.11 |
| 7 | - | E23.12 + gate |

**Points:** Dev A 13 (2+3+2+3+2+1), Dev B 11 (2+2+2+2+1+2). No file is in both queues. A third developer would not help: E23.7 → 8 → 10 → 9 is one chain on shared files. Build on one epic branch and publish only after the gate, because the E23.5 link needs E23.7.

**Spec changes for the test writer:** `shell/money-access.edge.test.tsx` CHILDREN goes from ten to eleven. Check `shell/selling-access.edge.test.tsx`, `nav.test.ts` and `e2e/money-roles.spec.ts` for the same list. No chart, posting-count or attention pin should move.

## 8. Shared files that can collide with other epics
| File | Story | Who else |
|---|---|---|
| CSV parser | E23.2 | **E5** (§2.3): whoever merges second re-points the import |
| `shell/nav.ts` and its pins | E23.5 | E5 or E24, if they add a menu item |
| `finance/periods.ts`, `money/periods/*` | E23.11 | **E24** (locks, FX revaluation row): merge one before the other starts |
| `money/expenses/data.ts`, `expense-form.tsx` | E23.6 | E5, if it adds expense import or copy |
| `architecture-record-document.md` | ADRs | all: keep both blocks |

Not touched: `money/posting.ts`, `books.ts`, `accounts.json`, `payment-runs/*`, `store-money/*`, `tds/*`.

## 9. Proposed ADRs
- **ADR-223** A bank account owns one ledger code. 1100 is each company's main account; new accounts get 1150-1199 as ordinary chart accounts. Book currency only. Only the last 4 digits are kept.
- **ADR-224** Bank transfers and bank-line entries post when saved, not through the runner, like E14 direct expenses (the exception in ADR-183). A match must know its journal number at once, and a closed month must refuse on screen.
- **ADR-225** A match equals its statement line exactly; any remainder is posted as part of the match. Auto-match and rules never post. Statement lines are stored one per record.
- **ADR-226** Finish needs a zero difference and locks the range; only the latest can be undone, while its month is open. A bank account blocks the month close once its first statement is imported (addendum to ADR-057).
- **ADR-227** Singapore ↔ India transfers settle 1250/2500 at the amounts actually sent and received (supersedes "settling them is out of scope" in ADR-058 addendum 1).

## 10. Founder questions (none blocks; the defaults apply)
| # | Question | Recommended default |
|---|---|---|
| FQ1 (Q13) | How many bank accounts per company, in which currencies? | One main account each: SGD in Singapore, INR in India. Add more on screen. A USD account waits for E24. |
| FQ2 (Q15) | Auto-match on exact amount within 3 days? | Yes. |
| FQ3 | Must a bank account be reconciled before a month closes? | Yes, once its first statement has been imported. |
| FQ4 | May rules post by themselves? | No; one click to accept. |
| FQ5 | Should Singapore ↔ India transfers settle the intercompany balance? | Yes. The adviser should confirm whether some funding is a loan or share capital instead. |
| FQ6 | Do payment runs always leave from Singapore's main account? | Yes; transfer into it first. |
| FQ7 | Which banks and CSV formats? A sample with the numbers removed would help. | The three date formats and two amount layouts in R3. |
| FQ8 | May the person who imports also finish? | Yes, no second person. |

## 11. Risks
- **Foreign-currency runs rarely match exactly.** The bank uses its own rate, so these lines go to "Needs you" and need the remainder step.
- **Gateway payouts that include an unmatched settlement row** (STL-000001 has one of 1,463.62) will not group-match until that row is resolved.
- **Seeded paid runs have no payment journal**, because the runner has no `payment` source. They never appear as bank entries; the demo must pay a run on screen.
- **Browser storage** limits history; hence per-line records and the 500-row cap.
- **A matched journal can still be reversed** from Journals. The reversal then shows under "Not at the bank yet"; the reconciliation arithmetic stays correct.
- **Unlinked cash accounts** made on the Chart page are not bank accounts, and there is no link-existing screen.

**Not verified:** E5's plan (not in the repo); real bank CSV layouts (R3 formats are assumptions); the browser-storage effect (read from code, not measured); the exact lines of the nav pins outside `money-access.edge.test.tsx`; ADR-183's exception was read, but the founder has not ruled on extending it. No test was run for this plan.

## 12. Cross-plan rulings (orchestrator, 2026-12-23)
- E5.1 merges first, so E23.2 uses `readCsv` from `packages/domain/src/csv.ts`. The `finance/csv.ts` fallback in section 2.3 is dropped.
- E24.7 merges before E23.11. Both add an optional close-checklist row; the Singapore row counts then include the revaluation row.
- `bank-transfer` and `bank-line` belong to the money module of the E24 locks. They post through `postJournals`, so the lock check applies to them.
- Correction to FQ1 and section 2.2: E24 does not add foreign-currency bank accounts. No planned epic does; they stay out until the founder asks.

## 13. Retrospective
Built 2026-12-24 on `track/b-e23`, 2 Sonnet developers, Opus edge tests for every story, 12 stories. Main was merged in three times (E24.1, then E5.1 + E24, then E5).

**What went well**
- The domain-first split held: E23.1-E23.4 were pure functions, and the web stories (E23.5-E23.11) never had to edit them. `postJournals` stayed the only way to post, so closed months and E24 money locks applied to transfers and bank lines with no extra code.
- The edge tests caught real gaps before merge:
  - the seeded 1100 account could change company (E23.5);
  - "0.00" in an unused amount column and one-digit dates were refused (E23.2);
  - a headings-only paste said "Choose the columns." instead of the real reason (E23.7).
  Dev B also found that an account opened after a month still blocked that month's close (E23.11).
- The epic e2e covers both books. India closes after reconciliation. Singapore closes November only after both the revaluation and the bank reconciliation, and undoing a reconciliation is refused once its month is closed.

**Rulings made during the build**
- Company is read only on the 1100 accounts.
- "0", "0.00" and "-" count as empty in a debit/credit layout, and dates accept 1-2 digit day and month.
- A single entry beats a group with the same total.
- The demo statement leaves out future entries.
- Exact entry matches beat a rule.
- The bank close row counts only accounts with imported lines and `startOn` on or before the period end.

**What to change next time**
- A network drop mid-story cost a rebase dance (temporary commit, `rebase --onto`, soft reset). Commit WIP to the story branch sooner when a drop is likely.
- The ADR file conflicts on every main merge. Keeping both sides by script works; appending ADRs at the end in story order keeps it mechanical.
- Under load the web money folder has one timing-sensitive test (`journals.edge.test.tsx`, one-paisa case). It passed alone. Re-run before assuming a regression.

**Follow-ups (not built, YAGNI)**
- `reverseTransfer` on an unknown TRF number says "already reversed".
- `removeImport` deletes lines one at a time, so it is not atomic. It refuses posted and reconciled lines first.
- If saving a line fails after its remainder journal has posted, the journal stays under "Not at the bank yet", where it can be matched by hand.
- Finish, match and import each have their own queue, so two different actions at the same instant are not ordered against each other.
- A journal inside a reconciled range can still be reversed from Journals. R9 does not block it.
- Rules apply only on Accept, not at import or "Match again".
