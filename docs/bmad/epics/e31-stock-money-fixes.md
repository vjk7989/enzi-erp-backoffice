# Epic E31: Stock and money fixes

Status: **approved by the founder 2026-12-25 with the default answers (by voice); building.** Algorithms and function stubs for the developers: `docs/bmad/specs/e31-build-spec.md` (it wins where the two differ). Source: `docs/benchmark/census/enzi-erp-v1-review-4.md`. Proposed ADRs **ADR-233 to ADR-238**. **11 stories, 16 points, 3 developers.**

**Goal.** Stock and the books say the same thing when goods go back to a supplier, when a store returns stock, and when freight or duty is booked after a sale. Finance can reject a wrong invoice, and nobody can upset a control account by accident.

ADR-075 applies: small changes to existing screens, no new menu item, no new dependency, 10-20 edge tests per story, one e2e.

Lines are from `main` at `da6da1a2`; re-map by symbol before each brief. Paths: `D/` = `packages/domain/src/`, `W/` = `apps/web/src/`, `M/` = `apps/web/src/modules/`. This plan comes from reading code; no test was run.

## 1. What exists today
| # | Fault | Verdict | Where |
|---|---|---|---|
| 1 | Goods return credits inventory, moves no stock | **Confirmed.** It posts on the acknowledged date at the order rate. | `D/finance/post-buying.ts:270-295`, `M/money/posting.ts:259-263`, `M/buying/returns/data.ts` |
| 2 | Replenishment ignores open transfers | **Confirmed, both sides.** Need counts only `on-the-way`; the warehouse side ignores requested transfers. Store split already does both correctly. | `D/stock/levels.ts:103-151`; model: `D/procurement/store-split.ts:86-105` |
| 3 | Manual journals can post to control accounts | **Confirmed.** The form offers every active account. | `D/finance/journal.ts:38-72`, `M/money/data.ts` `postJournals`, `M/money/journals/manual-form.tsx` |
| 4 | An invoice cannot be rejected | **Confirmed.** | `D/procurement/supplier-invoice.ts:10,224-285` |
| 5 | Store-to-warehouse stock lands ready | **Confirmed.** The inspection queue reads receipts only, so it must learn transfers first. | `D/stock/transfer.ts:206-231`, `M/stock/inspection/inspection-queue.tsx`, `D/stock/receipt-stock.ts:102` |
| 6 | Late landed cost stays in inventory | **Confirmed, and worse than reported** (below). | |

**Fault 6 in detail**
- Cost of sales = quantity × average, using all cost events up to the sale date (`cogs`, `D/finance/valuation.ts:92`). No builder emits `issue` events, so this is an average over everything ever received, not a running balance.
- There are **two cost-event builders**. Posting (`costEventsOf`, `M/money/posting.ts:158`) has receipts, customs transfers and conversions, but **no landed cost**. Stock value (`costEvents`, `M/money/landed-costs/data.ts:84`) has landed cost, but **no customs transfers**.
- So landed cost never reaches cost of sales, **even for sales made after it is posted**.
- `loadPostingData` (`posting.ts:440`) does not load landed costs. The seeded posted LC-000001 therefore never gets a journal.

**Also found**
- Stock value leaves out held, rejected and on-the-way stock (`COUNTED_STATES`, `valuation.ts:115`), while the ledger includes it. Not changed here (risk 1).
- "send-back" in `D/production/inspection.ts:19` is a factory inspection result. It moves no stock and stays as it is.

## 2. Rules

**R1 Goods return: a "Sent" step.** Raised → **Sent** → Acknowledged → Settled, for goods returns only.
- Stock leaves and the books post on the **sent** date (today). Acknowledging a goods return needs Sent first.
- Permission: `return.raise` (already includes warehouse).
- **What can leave:** `rejected`, `held` or `ready` stock, owned by the order's company, at one chosen place (default: the receipt's place). Stock awaiting inspection must be inspected first; reserved stock cannot go.
- **Picking:** the dialog lists stock rows by size, bin, roll and state, prefilled rejected → held → ready, unbinned first. The user can change quantities.
- **Short:** sending less than raised is allowed. The note's lines drop to what was sent and the history says "40 raised, 35 sent". Zero or more than raised is refused.
- A line with no item, or goods already cleared to ENZI India on a Singapore order, is refused with a sentence.
- New movement kind `supplier-return`, reference = the note. Movements are written first, then the note, in one queue. A retry after a half-saved send only completes the note.

**R2 Goods return in the books** *(demo rule: accountant to confirm)*.
- Dr supplier with the credit asked for, tax included. Cr 1400 tax. Cr inventory at the **average cost on the sent date**. The difference goes to 5100.
- The source stays `debit-note:<id>`, so nothing posts twice. A closed or locked month gives an exception, as today.
- **Old notes** (acknowledged with no Sent record) keep today's posting. No seed changes: GRT-000001 and GRT-000002 are fabric and cartons that were never in the stock ledger.

**R3 Replenishment.**
- Need = max − ready − on the way − **asked for** (requested quantity, or picked quantity once picked).
- Warehouse free = ready − quantities on **requested** transfers leaving it. Picked stock has already left ready, and dispatched stock is already on the way, so nothing counts twice.
- Same owner only. The "Warehouse has" column, the quantity limit and the "similar item" hint use the same free figure.

**R4 Manual journals.**
- Control accounts: every `inventory` sub-type, plus 1250, 2000, 2100, 2300, 2400, 2410 and 2500 (the `CONTROL` list, `D/finance/bank-account.ts:28`).
- **Recommended: founder only, and the memo must say why.** A full refusal would leave no way to correct a real error.
- Checked in `postJournals` only when the source is `manual` and it is not a reversal. Opening balances, reversals and system postings are not affected.
- Cash accounts, 2150, 2160 and 2170 stay open: paying freight, duty and TDS needs them.

**R5 Reject an invoice.**
- Allowed from draft, matched, difference, or on hold from one of those. Needs `invoice.decide` and a reason. Rejected is final.
- **An approved invoice is refused**, also when on hold: "This invoice is approved and in the books; ask the supplier for a credit note." Payment runs, credits and TDS all need approval first, so those cases cannot arise.
- A rejected invoice does not count as billed. The order's invoiced quantity is recalculated and the invoices after it are matched again.
- **Its supplier number can be used again**, because suppliers often resend a corrected invoice with the same number.

**R6 Store returns.** Store → warehouse pieces land as `awaiting-inspection`, including pieces found later when a shortage is resolved. All other routes stay as they are.

**R7 One set of cost events.** Posting and stock value use one builder: receipts, landed costs, customs transfers, conversions. Landed costs are loaded into the posting run.

**R8 Late landed cost** *(demo rule: accountant to confirm)*. Per paying company and SKU, on posting date D:
- L = the SKU's share. Q = pieces costed into that book up to D. Held = pieces of that SKU the book still holds on D, in any state.
- Kept in inventory = L × min(Held, Q) ÷ Q. The rest is expensed: pieces cleared to India to 5010, all others to 5000. The journal balances to the paisa.
- A sale, loss or return on day D counts as gone only if it is already posted; the others take the new average.
- (Changed by the orchestrator 2026-12-25: the plan counted pieces gone "since the receipt date". Our average runs over everything ever received, so that would strand part of the cost in inventory. ENZI-ERP-V1 also works from units still held, docs/design/fn10.)
- No cost-in yet (Q = 0): all stays in inventory.
- Fabric: only customs clearance counts. Used fabric stays in inventory, because its cost moved to the garments.
- Posted cost of sales is never edited (ADR-059 stands).

*Example:* 100 pieces at ₹100, 30 sold, then ₹1,000 freight. Dr 1300 700, Dr 5000 300, Cr 2150 1,000. The next 10 sell at ₹110. Inventory ₹6,600 = 60 × ₹110, so **the stock value check agrees**.

| Option for fault 6 | Points | Result |
|---|---|---|
| Small: split only (E31.10) | 2 | Sold share fixed; the rest still never leaves inventory. Not recommended. |
| **Recommended: E31.9 + E31.10** | 4 | Correct from now on. |
| Full: running average with `issue` events | about 7 or more | Changes every cost figure and needs history restated. Not needed now. |

## 3. Stories
"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`; "+ dstd" = `pnpm --filter @enzi/domain lint`. Run from the worktree root under a light slot. Own tests do not count toward the 5 files.

### E31.1 Send a goods return: rules and stock (M) — Dev B
- **Files:** `D/procurement/return-note.ts`, `D/stock/ledger.ts` (kind and builder), `M/buying/returns/data.ts` (`sendReturnNow`).
- **AC:**
  1. All of R1.
  2. A roll and a bin leave the exact row chosen; the ledger never goes below zero.
  3. A double click sends once.
  4. Debit notes and credit note requests are unchanged; stored notes still load.
- **Verify:** `cd packages/domain && npx vitest run src/procurement src/stock --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/buying/returns src/modules/stock --maxWorkers=1` + dstd + std
- **Deps:** none.

### E31.2 Send dialog (M) — Dev B
- **Files:** `M/buying/returns/send-dialog.tsx` (new), `return-detail.tsx`, `return-list.tsx`, `ui.tsx`.
- **AC:**
  1. "Mark as sent" shows on a raised goods return, with place and prefilled rows.
  2. Short and refused cases show their sentence in the dialog.
  3. The detail shows sent date and place; the list filters by Sent.
  4. "Supplier acknowledged it" appears only after Sent. Roles without the right see no button.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/returns src/modules/buying/reports src/modules/attention --maxWorkers=1` + std
- **Deps:** E31.1.

### E31.3 Post a sent return (S) — Dev A
- **Files:** `D/finance/post-buying.ts` (`postDebitNote`), `M/money/posting.ts`.
- **AC:**
  1. R2 in both books, including the 1250/2500 legs.
  2. A sent, not yet acknowledged return posts; acknowledging it later posts nothing more.
  3. An old note posts exactly as today.
  4. No cost gives an exception, not a wrong amount.
- **Verify:** `cd packages/domain && npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money --maxWorkers=1` + dstd + std
- **Deps:** E31.1, E31.9.

### E31.4 Replenishment counts open transfers (S) — Dev C
- **Files:** `D/stock/levels.ts` (optional `transfers` input), `M/stock/replenishment/replenishment.tsx`.
- **AC:**
  1. R3 at each stage: requested, picked, picked short, dispatched, received short, cancelled.
  2. Creating transfers and reloading suggests nothing again.
  3. The reason says "5 already asked for".
  4. The check on Create reads transfers fresh.
- **Verify:** `cd packages/domain && npx vitest run src/stock src/procurement --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/stock/levels src/modules/stock/replenishment src/modules/warehouse/store-split --maxWorkers=1` + dstd + std
- **Deps:** none.

### E31.5 Control accounts in manual journals (S) — Dev C
- **Files:** `D/finance/bank-account.ts` (share the list), `D/access.ts` (action `journal.control`, founder only), `M/money/data.ts`, `M/money/journals/manual-form.tsx`.
- **AC:**
  1. R4: finance does not see these accounts and is refused by name, also from an old draft.
  2. The founder can post with a memo; a blank memo is refused.
  3. Opening balances, reversals of any journal, bank lines and "Post new events" still work.
- **Verify:** `cd packages/domain && npx vitest run src/finance src/access --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/money src/modules/settings --maxWorkers=1` + dstd + std
- **Deps:** none.

### E31.6 Reject a supplier invoice (M) — Dev C
- **Files:** `D/procurement/supplier-invoice.ts`, `M/buying/invoices/data.ts`, `invoice-detail.tsx`, `invoice-list.tsx`, `ui.tsx`.
- **AC:**
  1. R5 for every status.
  2. `matchInvoice`, `invoicedByLine` and `duplicateRefProblem` skip rejected invoices.
  3. The same number can be entered again, also as a bill without an order.
  4. A rejected invoice is never posted, paid or listed in Needs attention.
- **Verify:** `cd packages/domain && npx vitest run src/procurement src/finance --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/buying src/modules/attention src/modules/money/payables src/modules/money/payment-runs --maxWorkers=1` + dstd + std
- **Deps:** none.

### E31.7 Inspection queue takes transfers (S) — Dev B
- **Files:** `D/stock/receipt-stock.ts` (`releaseStock` accepts a transfer), `M/stock/inspection/data.ts`, `inspection-queue.tsx`.
- **AC:**
  1. A transfer with waiting or held pieces shows as a card with its number; Pass, Hold and Reject work, also after putaway.
  2. No receipt is changed by a transfer decision. Receipt cards work as before.
- **Verify:** `cd packages/domain && npx vitest run src/stock --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/stock src/modules/buying/receipts src/modules/warehouse --maxWorkers=1` + dstd + std
- **Deps:** none (order only).

### E31.8 Store returns wait for inspection (S) — Dev B
- **Files:** `D/stock/transfer.ts`, `M/stock/transfers/transfer-detail.tsx`, `M/handheld/receive/receive.tsx`.
- **AC:**
  1. R6 on desktop, handheld and "found" pieces.
  2. Warehouse → store and store → store are unchanged.
  3. The pieces cannot be sold or suggested until passed.
- **Verify:** `cd packages/domain && npx vitest run src/stock src/warehouse --maxWorkers=1 && cd ../../apps/web && npx vitest run src/modules/stock src/modules/handheld src/modules/warehouse --maxWorkers=1` + dstd + std
- **Deps:** E31.7 merged first, or stock gets stuck.

### E31.9 One set of cost events (M) — Dev A
- **Files:** `M/money/landed-costs/data.ts`, `M/money/posting.ts`.
- **AC:**
  1. Both callers use one builder; `costEventsOf` is deleted.
  2. A sale after a landed cost carries it; a sale dated before does not.
  3. LC-000001 posts once per paying company, and never again after "Post to the books".
  4. Without landed or customs data, every figure is as today.
- **Verify:** `cd apps/web && npx vitest run src/modules/money src/modules/making/wip src/modules/stock/reports src/modules/stock/conversions --maxWorkers=1` + std
- **Deps:** none.

### E31.10 Split late landed cost (M) — Dev A
- **Files:** `D/finance/post-buying.ts` (`postLandedCost`), `M/money/landed-costs/data.ts`, `M/money/posting.ts`, `M/money/landed-costs/form.tsx` (one line before posting: "₹300.00 goes to cost of sales").
- **AC:**
  1. The R8 example, to the paisa, and the stock value check agrees.
  2. None sold, all sold, returned, two receipts, two payers, a foreign charge, same-day sales.
  3. "Post to the books" and "Post new events" give the same journal. Import IGST is unchanged.
- **Verify:** same command as E31.3.
- **Deps:** E31.9, E31.3.

### E31.11 Epic e2e and gate (S) — Dev C
- **Files:** `apps/web/e2e/e31-stock-money-fixes.spec.ts` (new).
- **AC:**
  1. QC rejects garments on GRN-000018; a return is raised and sent; stock falls and one journal posts.
  2. Replenishment creates a transfer and does not suggest it again.
  3. Finance rejects an invoice and re-enters its number; finance is refused on account 2000.
  4. A store return waits in Inspection until passed.
  5. A landed cost after a sale shows a 5000 line.
- **Verify:** heavy ticket: `cd apps/web && pnpm e2e e2e/e31-stock-money-fixes.spec.ts e2e/money-stock-ic.spec.ts e2e/money-posting.spec.ts e2e/money-roles.spec.ts e2e/invoice-match.spec.ts e2e/stock-transfers.spec.ts e2e/selling-replenishment.spec.ts e2e/e4-fabric-rolls.spec.ts --workers=1`. Then the epic gate.
- **Deps:** all.

## 4. Order and balance
| Wave | Dev A | Dev B | Dev C |
|---|---|---|---|
| 1 | E31.9 (2) | E31.1 (2) | E31.4 (1), E31.5 (1) |
| 2 | E31.3 (1) | E31.2 (2) | E31.6 (2) |
| 3 | E31.10 (2) | E31.7 (1), E31.8 (1) | E31.11 (1), last |

**A 5, B 6, C 5 = 16 points.** No file is in two queues. `posting.ts`, `post-buying.ts` and `landed-costs/data.ts` are A's; `ledger.ts`, `transfer.ts` and `receipt-stock.ts` are B's; `money/data.ts` and `access.ts` are C's. One cross-developer wait: E31.3 needs E31.1 merged.

## 5. Seeds and existing tests that change
- **Seeds:** no file changes. No seeded low-stock line overlaps a seeded requested transfer, so the first replenishment list stays the same.
- **E31.5:** `M/money/money-data.test.tsx:63,81` and `money-data.edge.test.tsx:203` post manual journals to 1310/2100 as finance. Change the fixture accounts, not the assertions.
- **E31.9:** LC-000001 now posts, and the seeded customs transfer (400 m of fabric, 8 Dec) costs more because freight is included. Any fixed journal count or amount in `posting*.test`, `intercompany*.test` or `money-stock-ic.spec.ts` must be recalculated by hand and the reason noted.
- **E31.10:** existing `postLandedCost` tests pass no split and should stay green.

## 6. Proposed ADRs
- **ADR-233** A goods return leaves stock and posts when it is sent, at average cost; the difference goes to 5100.
- **ADR-234** Replenishment counts requested and picked transfers on both sides.
- **ADR-235** Control accounts in manual journals are founder only, with a reason.
- **ADR-236** An invoice can be rejected only before approval; its number is then free.
- **ADR-237** Store-to-warehouse stock waits for inspection.
- **ADR-238** One cost-event builder; late landed cost is split between inventory and cost of sales. Extends ADR-059; posted cost of sales is still never restated.

## 7. Founder questions
| # | Question | Default |
|---|---|---|
| FQ1 | Do returned goods leave stock when sent, not when the supplier agrees? | Yes. |
| FQ2 | Accountant: reduce what we owe on the sent date, with the cost difference to 5100? | Yes; demo rule. |
| FQ3 | May good (ready) stock be returned, not only rejected or held? | Yes. |
| FQ4 | Control accounts: founder only with a reason, or refuse for everyone? | Founder only. |
| FQ5 | Should an approved, unpaid invoice also be rejectable? It needs an automatic reversal and TDS handling (about 2 more points). | No; use a supplier credit note. |
| FQ6 | May a rejected invoice's number be used again? | Yes. |
| FQ7 | Only quality control or the founder can pass store returns. Is that right? | Yes. |
| FQ8 | Accountant: charge the sold share of late freight and duty to cost of sales in the month it is posted? | Yes; demo rule. |

## 8. Out of scope
- Cancelling or undoing a sent return; returning goods already cleared to India.
- Reasons, claims and defect codes (E32).
- A running average or restated history.
- Correcting landed costs posted before this epic; the founder can use a manual journal.
- Changes to store split.

## 9. Risks
1. **The stock value check will not reach zero.** Held, rejected and on-the-way stock is in the ledger but not in stock value. Sending a rejected return closes its part.
2. **Landed cost paid by India on Singapore goods** joins the first pieces that clear customs. If only part has cleared, those pieces carry all of it (LC-000001: 400 of 1,000 m).
3. **Converted garments:** pieces converted before a late landed cost keep that share in inventory.
4. **Cost figures change** for anyone comparing earlier demo screenshots.

## 10. Retrospective
(Empty until built and approved.)
