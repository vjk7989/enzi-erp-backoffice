# Epic E24: Controls (lock by module, editable roles, exchange rates and unrealised FX, import column matching)

Status: **plan approved with defaults 2026-12-24; built, gate green and approved by the founder 2026-12-24.** Planner: lean-planner (Opus). Initiative row `docs/bmad/initiative-back-office.md:79` (M, depends on E8, done). ADRs **ADR-228 to ADR-232**. **8 stories, 13 points, 3 developers**, plus 1 optional story (1 point).
**Update 2026-12-24: plan approved by the founder with all defaults; building on main.**

**Goal.** Finance can lock one part of the books before the month closes. The founder can change what each role may do. Month end values open foreign payables at the closing rate.

ADR-075 is binding: list and form screens, no new dependency, about 10-20 edge tests per story, one epic e2e. Q7 is answered (CSV plus browser "Save as PDF"), so there is no export work.

**Size.** 13 points for an M epic (E22 also had 13). The row holds five features. Saved views are dropped and the import mapper is optional. One small screen is added: users are told to "Add the EUR→SGD rate", but no screen for rates exists.

**Roles are demo access control, not security.** The site is a static export and everything is in the browser's localStorage. Anyone with developer tools can change rights, accounts or data. The edit screen says so.

Line numbers are from `main` at `ff79c955`. Re-map by symbol name before each brief.
Paths: `D/` = `packages/domain/src/`, `W/` = `apps/web/src/`, `M/` = `apps/web/src/modules/`.

## 1. What exists today
| Item | State | Where |
|---|---|---|
| Month close and reopen, per book | HAVE | `D/finance/periods.ts:26-57`, `M/money/periods/data.ts:45,59`, checklist `periods/checklist-page.tsx` |
| Refusal of a posting in a closed month | HAVE, checked in two places | `postingRefusal` (`D/finance/periods.ts`), called by `postJournals` (`M/money/data.ts`) and `finish` (`M/money/posting.ts:362`) |
| Lock by module | MISSING | n/a |
| Back-dated documents in a closed month | They save; the posting becomes an exception. No form checks periods. | `M/money/posting.ts:362-395` |
| Roles and rights | Fixed in code: 9 roles, 10 areas, one action list | `D/access.ts:15-115`, `can` `:134`, `canSee` `:141` |
| Callers of `can` / `canSee` | About 76 lines in domain, 222 in web (grep count). Many domain calls get only `{ id, name, role }`. | n/a |
| Last-founder guard | HAVE | `deactivateProblem` `D/access.ts:152`, `roleChangeProblem` `:162` |
| Roles screen | Read-only matrix; its tests render it without a session and pin "no button" | `M/settings/roles-page.tsx`, `settings.test.tsx:94-102`, `settings.edge.test.tsx:275-296` |
| Synchronous store pattern | HAVE | `W/data/users.ts` (`readUsers`, `useUsers`) |
| Audit trail | HAVE for writes through `createLocalRepository`; `saveUsers` bypasses it | `W/data/local-store.ts` |
| FX rates | Store and seed only, **no screen** | `M/buying/masters.ts:27` `fxRepo`, seed `W/data/seed/fx.json` (2026-11-01, 12-01, 12-08), lookup `rateOn` in `D/finance/money.ts` |
| Realised FX | HAVE: payment, refund and credit settlement post to 4900 / 6900 | `D/finance/post-buying.ts:320-336`, `D/finance/vendor-credit.ts:79-128` |
| Booked value of one payable | HAVE | `apBooked` in `M/money/payment-runs/data.ts` (account 2000, SG book) |
| Unrealised FX | MISSING | n/a |
| Reversal | HAVE: a mirror journal; a reversal cannot be reversed | `reverseJournal` in `D/finance/journal.ts` |
| CSV imports | One: settlements, fixed columns, pasted text | `M/money/store-money/settlements.tsx:38`, `D/finance/settlement.ts` |
| Saved lists | MISSING; planned in E5 as S6C.4 (`docs/plan.md:992`) | n/a |

**Not verified:** no E5 or E23 epic document was in the repo when this was written. E5's file names, its saved-list API, and whether E23 builds column matching (`ux-flows.md` (g) describes it) are unknown.

## 2. Scope
**In:** locks per company and module; editable rights for the existing roles; exchange-rate screen; month-end revaluation of open supplier payables with automatic reversal; one new close-checklist row.

**Recommended changes to the row**
- **Saved views: drop.** E5 saves filtered lists per user. A second store would do the same job. Adding E5's control to another list belongs in the story that next touches that list.
- **Import mapper: shrink to one optional story (E24.9, S).** E5 lets the user download the template, so most files already match. Build it only if the founder wants to load files from other systems and neither E5 nor E23 has column matching.

**Out of scope**
- New or renamed roles; rights per person or per report.
- Real security.
- A timed unlock window.
- Stopping document entry in a locked month (FQ1).
- Revaluing bank accounts (E23), GRNI, accrued freight or intercompany balances.
- An FX rate feed; new fiscal years; XLSX or PDF; edits to CI.

## 3. Rules

**R1 Modules.** Every journal belongs to one module by its source type:
- **buying:** receipt, supplier-invoice, jobber-bill, debit-note, landed-cost, expense
- **selling:** pos-invoice, web-payment, web-invoice, credit-note, credit-issue, points, till-close
- **stock:** stock adjustments, counts, COGS and capitalisation sources, stock-conversion, wip-clearance, wip-write-off, customs-transfer, customs-transfer-in
- **money:** everything else: manual journals, reversals, opening balances, payments, supplier-advance, credit-settlement, vendor-refund, deposit, settlement, fx-revaluation

The developer lists the exact stock source types from `posting.ts:187-355`. A test fails if a type produced by `pendingPostings` is missing from the table.

**R2 Lock.** One record per company and module: `{ companyId, module, through, history }`. A journal dated on or before `through` is refused: "Selling is locked to 2026-11-30 for ENZI Singapore; nothing can be posted on 2026-11-12."
- Closed months stay closed whatever the locks say. Reopening a month does not change a lock.
- **Move forward:** needs `period.close`. `through` is the end of a period that has ended. Refused while that module has an unposted event or an open exception on or before the date; for money, also a draft journal. Exceptions in any company count, because an India invoice also posts in Singapore.
- **Move back or remove:** needs `period.reopen` and a reason, kept in the history.

**R3 Editable rights.** Only differences from the code defaults are stored: `{ role, kind: "area" | "action", key, allowed }`. `can` and `canSee` read the difference first, then the default.
- **Never editable:** the founder column; the auditor column; `users.manage`; `sample.approve`, `sample.approveDesigner`, `sample.approveFounder`; areas Today, Needs attention and Settings.
- **No lock-out:** the founder always has `users.manage`, no other role can get it, and the existing guard keeps one active founder. Unreadable stored data falls back to the defaults.
- An action can be on only when the role sees its area. Turning an area off also turns off that role's actions in it, in the same save.
- Every action keeps at least one role (`inspection.reinspect` belongs to quality control only).
- `po.approve` or `template.approve` cannot be taken from a role named in an active approval rule: "Finance approves in rule Orders from ₹10,00,000; change the rule first." Otherwise orders would wait forever.
- Rules tied to a role name stay as they are: a store manager works only at the own store, and maker and approver of a payment run are different people.

**R4 Exchange rates.** A row is `{ date, from, to, rate }`. Add, edit and delete need `money.post`.
- Refused: same currency twice, rate of zero or less, date after today, a second row for the same pair and date, and any change dated in a month that is closed in either book.
- Posted journals never change. A new rate affects later postings, and the default rate on new purchase orders.

**R5 What is revalued (at month end D, SG book, account 2000).** Singapore pays every supplier, so only `co-sg` is revalued. An item is included when its currency is not SGD, it is booked on 2000 on or before D, and it is still open at D.
- Supplier invoices and jobber bills, plus debit notes and credited credit-note requests as negative amounts.
- "Settled by D" means in a paid run with `paidOn` ≤ D, or in a settlement or refund event dated ≤ D. A document marked paid or settled with no dated run or event counts as settled.
- **Supplier advances are left out:** they are prepayments for goods, not money owed (IAS 21 / Ind AS 21; the adviser confirms, FQ4).
- Goods returns are left out, because payment runs never use them as a credit (`isOpenCredit`, `D/finance/payables.ts`).
- Foreign amount = what we owe in the supplier's currency, net of TDS (`toPayableInvoice`, `toPayableJobberBill`, `toPayableNote`). Booked amount = `apBooked` on journals dated ≤ D. Do not add up the `fx` tags on account 2000: for India orders the tag holds rupees, even when the supplier is paid in another currency.

**R6 The amount.** Per item: value at D = `convertUnits(foreign, rateOn(rates, currency, "SGD", D))`. Difference = value − booked. Sum per currency, less what this month's earlier revaluations already posted for that currency.
- We owe more: Dr 6900 / Cr 2000. We owe less: Dr 2000 / Cr 4900. Each line carries `fx: { currency, amount: 0 }`.
- No rate on or before D: refuse and name the pair. The screen shows the date of the rate used, so an old rate is visible.

**R7 Posting and reversal.**
- One journal dated D: source type `fx-revaluation`, id = period id, key `fx-revaluation:<period id>:<n>`. Its reversal is dated D + 1, made with `reverseJournal`.
- So realised FX at payment is still payment-day value less the invoice's booked value. Nothing is counted twice.
- Before posting, check: the month has ended; the user has `money.post`; no unposted `co-sg` event, or exception in either book, is dated in the month; and **both** dates can be posted (period open, money not locked).
- Running again posts only the difference (n + 1) with its own reversal. A difference of 0 posts nothing.
- The two journals are two writes. If the second fails, the next run first posts the missing reversal, and the checklist row stays To do.

**R8 Close checklist.** For `co-sg` only, a row "Foreign payables are revalued" sits before "Opening balances are posted". It is Done when nothing is left to post and every revaluation has its reversal. The India checklist keeps its 7 rows (`close-check.edge.test.ts:57`).

## 4. Stories
- "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint`.
- Run Verify from the worktree root under a light slot, on the rebased branch. Thin routes and own tests do not count toward the 5 files.
- New screens use the page kit (`packages/ui/CATALOG.md`), with no raw table, button, input or select (ADR-212).

### E24.1 Module locks: rules and enforcement (M) — Dev A
- **Files:** `D/finance/locks.ts` (new); `M/money/data.ts` (`lockRepo`, check in `postJournals`); `M/money/posting.ts` (optional `locks` in `PostingData`, check in `finish`, load); `M/money/periods/locks.ts` (new: `setLock`, `clearLock`).
- **AC:**
  1. R1: every source type maps to one module.
  2. R2: dates on and before `through` are refused, the day after is allowed. Another module or company is not affected.
  3. `finish` and `postJournals` give the same sentence. If one leg of an India/Singapore event is locked, neither leg posts.
  4. Forward is refused with an unposted event, exception or money draft, and names the count. Back needs `period.reopen` and a reason.
  5. With no lock stored, all existing posting tests pass unchanged.
- **Verify:** `cd packages/domain && npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money src/modules/attention src/modules/buying/invoices src/modules/making/wip src/modules/stock/conversions --maxWorkers=1` + dstd + std
- **Deps:** none.

### E24.2 Module locks on the Periods page (S) — Dev A
- **Files:** `M/money/periods/locks-section.tsx` (new); `M/money/periods/page.tsx` (mount below the two tables).
- **AC:**
  1. One `SimpleTable` "Module locks": module rows, a column per company with "Locked to 30 Nov 2026" or "Open".
  2. "Change" opens a dialog: company, module, month (ended periods, or "No lock"), and a reason when moving back. Refusals show in the dialog.
  3. No "Change" without `period.close`; moving back only with `period.reopen`. The page still has exactly two `DataTable`s, or the pin at `periods.edge.test.tsx:104` is met by showing locks as a list. That test is not edited.
- **Verify:** `cd apps/web && npx vitest run src/modules/money src/shell --maxWorkers=1` + std
- **Deps:** E24.1.

### E24.3 Editable rights: model and store (M) — Dev B
- **Files:** `D/access.ts` (override type, `setOverrideSource`, `can`, `canSee`, `rightProblem`, `applyRight`); `W/data/role-permissions.ts` (new: repository `role-permissions` for audited writes, a cached synchronous reader of the same key, `useRolePermissions`); `W/data/session.tsx` (subscribe, so open screens re-render).
- **AC:**
  1. With nothing stored, `can` and `canSee` equal today's matrix for every role, action and area.
  2. R3: each fixed right is refused with a sentence, also when the stored data was edited by hand (a stored row for a fixed right is ignored).
  3. Area off removes that role's actions in it. An action without its area is refused. The last holder of an action is refused. Setting a right back to its default removes the row.
  4. Inactive accounts, unknown roles and unknown actions still get "no".
  5. A change applies at once without a reload, writes an audit row, and "Reset demo data" clears it. Corrupt JSON gives the defaults.
- **Verify:** `session.tsx` and `access.ts` are imported by tests in almost every web folder, so this story runs the whole suites, under the heavy ticket: `cd packages/domain && npx vitest run --maxWorkers=1 && cd ../../apps/web && npx vitest run --maxWorkers=1` + dstd + std. The hand-off records about an hour for the web suite under load.
- **Deps:** none.

### E24.4 Edit what a role can do (M) — Dev B
- **Files:** `M/settings/role-edit.tsx` (new); route `apps/web/app/(console)/settings/roles/edit/page.tsx` (new, thin); `M/settings/roles-page.tsx` (ticks show the rights in force; a link "Change what a role can do").
- **AC:**
  1. Choose one role, then `Checkbox` rows grouped by area: "See Buying", then its actions with descriptions. Save writes all changes at once.
  2. Fixed rights are ticked or unticked but disabled, with the reason. Founder and auditor are not in the role list.
  3. The approval-rule refusal of R3 names the rule.
  4. Changed rights are marked "Changed". "Back to defaults" asks first, then clears this role's changes; it is checked against the approval rules too.
  5. The page says: "This is a demo. Roles hide and refuse actions in this browser; they are not real security."
  6. Only `users.manage` can open it; others see the access-denied page. The matrix has no buttons, and its current tests pass unchanged.
- **Verify:** `cd apps/web && npx vitest run src/modules/settings src/modules/approvals src/shell "app/(console)/settings" --maxWorkers=1` + std
- **Deps:** E24.3.

### E24.5 Exchange rates (S) — Dev A
- **Files:** `M/money/fx/rates.ts` (new: `saveRate`, `deleteRate`); `M/money/fx/rates-page.tsx` (new); route `apps/web/app/(console)/money/fx/page.tsx` (new, thin); `M/money/periods/page.tsx` (header link "Exchange rates"); `M/buying/masters.ts` only if the hooks must be exported.
- **AC:**
  1. `ListScreen`: date, from, to, rate; newest first; filter by currency.
  2. Add, edit and delete in a dialog, with every refusal in R4. Read-only without `money.post`.
  3. A receipt that was an exception for a missing rate posts after the rate is added.
  4. No new menu item, so the menu-count tests do not change.
- **Verify:** `cd apps/web && npx vitest run src/modules/money src/modules/buying src/modules/attention src/modules/making/tech-packs src/modules/handheld src/modules/warehouse src/modules/settings/gstins src/data/seed "app/(handheld)/m" --maxWorkers=1` + std. If `masters.ts` is not changed, `src/modules/money` alone is enough.
- **Deps:** E24.2 (shares `periods/page.tsx`).

### E24.6 Unrealised FX: calculation and posting (M) — Dev C
- **Files:** `D/finance/fx-revaluation.ts` (new: open items, amounts, journal draft); `M/money/fx/revaluation.ts` (new: load, check, post, reverse, repair).
- **AC:**
  1. EUR 1,000.00 booked at 1.44, rate 1.46 at D: Dr 6900 20.00 / Cr 2000 20.00 on D, and the mirror on D + 1. Rate 1.42 gives Dr 2000 / Cr 4900.
  2. R5: paid on D is out; paid on D + 1 is in. Advances, goods returns, SGD items and items booked after D are out. A debit note lowers the amount.
  3. An India order in USD uses USD, not the rupee tag.
  4. Running twice posts once. A later invoice posts only the extra amount. A missing reversal is repaired first.
  5. Refused: month not ended, no `money.post`, unposted events, missing rate, next month closed or missing, money locked on either date. On a refusal nothing is written.
  6. Realised FX on a later payment equals today's figure, and the net effect of the pair is 0.
- **Verify:** `cd packages/domain && npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money --maxWorkers=1` + dstd + std
- **Deps:** E24.1 merged before the money-lock check in AC 5 is wired. The rest can start in wave 1.

### E24.7 Revaluation screen and checklist row (M) — Dev C
- **Files:** `M/money/fx/revaluation-page.tsx` (new) with route `apps/web/app/(console)/money/fx/revaluation/page.tsx` (thin); `D/finance/periods.ts` (optional fact, new row key); `M/money/periods/data.ts` (`closeCheck` sets it for `co-sg`); `M/money/periods/checklist-page.tsx` (`linkFor`).
- **AC:**
  1. The page takes `?period=`; default is the oldest open `co-sg` month that has ended. A row per currency: owed, booked in SGD, rate and its date, value at month end, difference, already posted, to post. Below it, the documents.
  2. "Post revaluation" shows both dates in a confirm dialog, then links to the two journals. "Nothing to post." when all is 0.
  3. R8: To do links to this page; Close stays disabled until Done; India is unchanged.
  4. The auditor can read the page but not post.
- **Verify:** `cd packages/domain && npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money src/shell --maxWorkers=1` + dstd + std
- **Deps:** E24.6.

### E24.8 Epic e2e and gate (S) — Dev B
- **Files:** `apps/web/e2e/e24-controls.spec.ts` (new). Clock fixed at 2027-01-05, so December 2026 has ended.
- **AC:**
  1. Founder gives sourcing `invoice.decide`; Aditi can use it; the founder resets it and she cannot.
  2. Finance adds a USD→SGD rate for 2026-12-31, posts new events and the December revaluation, and sees journals on 2026-12-31 and 2027-01-01.
  3. Finance locks a module that has nothing waiting, and a posting there is refused. Only the founder can move the lock back.
- **Verify:** heavy ticket: `cd apps/web && pnpm e2e e2e/e24-controls.spec.ts e2e/e9-opening-shrinkage-close.spec.ts e2e/money-roles.spec.ts e2e/money-posting.spec.ts e2e/money-payments.spec.ts e2e/roles.spec.ts e2e/approvals.spec.ts e2e/reset-demo.spec.ts --workers=1`. Then the epic gate.
- **Deps:** all built stories merged.

### E24.9 Match columns on import (S, OPTIONAL, not in the 13 points) — Dev A
- **Files:** a "Match columns" step placed before E5's validation, and a saved match per import type. Name the files after E5 merges.
- **AC:** same-named columns match by themselves; an unmatched required column stops the import by name; one file column feeds one field; the match is remembered. Validation, preview and apply stay E5's.
- **Verify:** the E5 import folders, set in the brief.
- **Deps:** E5 merged, E23's plan checked, FQ6 answered "yes".

## 5. Build order and balance (S=1, M=2, L=3)
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | E24.1 (2) | E24.3 (2) | E24.6 (2) |
| 2 | E24.2 (1) | E24.4 (2) | E24.7 (2) |
| 3 | E24.5 (1) | E24.8 (1), last | - |

Points: **A 4, B 5, C 4 = 13.**
- The three wave 1 stories run in parallel. E24.6 finishes after E24.1 merges.
- `periods/page.tsx` is only in A's queue; `periods/data.ts` and `checklist-page.tsx` only in C's; `access.ts` and `session.tsx` only in B's.
- Merge E24.3 when no other branch is near merging, because its check is the longest.

## 6. Files that could collide with other epics
| File | Who else | Handling |
|---|---|---|
| `M/money/posting.ts`, `M/money/data.ts` | E23 (bank postings) | Do not run E24.1 beside an E23 story on these files. New E23 source types need an R1 row; the R1 test fails until one is added. |
| `D/finance/periods.ts`, `periods/data.ts`, `checklist-page.tsx` | E23 ("bank not reconciled" row) | Whichever merges second rebases. Both rows are optional facts. |
| `D/access.ts` | Any epic that adds an action | Additive. New actions appear on the edit screen by themselves. |
| `M/buying/masters.ts`, `W/data/session.tsx` | E5 possibly | Merge E5 first. |
| `W/shell/nav.ts` | All | E24 does not change it. |

## 7. Proposed ADRs
- **ADR-228 Locks by module act on posting, not on document entry.** One date per company and module, on top of the month close. Late documents still save and show as exceptions, as they do today for a closed month.
- **ADR-229 Rights are code defaults plus stored differences, read through one source inside `can`.** Passing rights to about 300 call sites was rejected. Founder, auditor and `users.manage` are fixed, so nobody can be locked out. This is demo access control, not security.
- **ADR-230 Unrealised FX covers open supplier payables in the Singapore book, worked per document.** Advances, GRNI, freight and intercompany balances are left out.
- **ADR-231 A revaluation is posted at month end and reversed the next day; a second run posts only the difference.** Realised FX is unchanged.
- **ADR-232 Exchange rates are kept by hand and frozen once their month is closed in either book.** Saved views stay with E5; column matching is optional.

## 8. Founder questions
| # | Question | Default |
|---|---|---|
| FQ1 | Should a lock also stop people from saving a document dated in the locked period? That means changing every dated form. | No; the books are protected and the document shows as an exception. |
| FQ2 | Are the nine roles enough, with only their rights editable? | Yes; no new roles. |
| FQ3 | Should the auditor stay strictly read-only and not editable? | Yes. |
| FQ4 | Adviser: revalue open payables only, leave advances out, post to 4900 / 6900, reverse on the first day of the next month? | Yes, shown as a demo rule until confirmed. |
| FQ5 | Must revaluation be done before Singapore can close a month? | Yes; it is one click when a rate exists. |
| FQ6 | Will you import files from other systems with different column names? | No; skip E24.9. |
| FQ7 | May we drop separate saved views, since E5 saves lists? | Yes. |
| FQ8 | Is a timed unlock (for example, open for 2 days) needed? | No; the founder moves the lock back with a reason, then finance locks again. |

## 9. Risks
- **One-sided FX on India bills.** Singapore owes the supplier rupees and is owed rupees by India (1250). Only the supplier side is revalued. This matches realised FX today, but the adviser should confirm it (FQ4).
- **March 2027 cannot be revalued yet.** Seeded periods end on 2027-03-31, so the 1 April reversal has no period, and Singapore's March close would stay blocked. Opening the next fiscal year must come first; it is in no E24 story.
- **Seeded paid runs have future pay dates and no payment journals were seen in the seed** (for example PMT-SG-0003, paid 2027-01-13). They count as open until that date, so December shows a revaluation. This is useful for the demo, but 2000 in the ledger may not equal the open documents.
- **Old sentences.** Texts such as "Only finance or the founder can post." can be wrong after a rights change. They are not rewritten here.
- **Rules by role name.** Scheduled reports (`M/reports/scheduled-reports.tsx:42`) and the owners of attention items use role names, so they do not follow edited rights.
- **Unposted events block locks.** With many exceptions in the demo, a lock may be refused until they are cleared. That is intended.
- **Browser tabs.** A rights change shows at once in the same tab; another open tab may need a reload.

## 10. Retrospective
(Empty until the epic is built and approved.)

## 11. Cross-plan rulings (orchestrator, 2026-12-23)
- E5 now has a plan (E5.1 reader, E5.3 import screen, E5.6 saved lists), so saved views stay dropped here. E23.7 has its own column mapping for bank statements. E24.9 is not built unless FQ6 is answered yes.
- E24.7 merges before E23.11 (both change the close checklist). E24.1 needs no wait: E23 does not edit `posting.ts` or `money/data.ts`.
- R1 table: add `bank-transfer` and `bank-line` to the money module when E23 merges.
