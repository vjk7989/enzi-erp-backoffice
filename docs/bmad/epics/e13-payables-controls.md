# Epic E13: Payables controls: invoice tolerance, duplicate check, supplier credit notes, advances, vendor credits applied and refunded, packing-list scan receipt

Status: **done.** Built on track-b, merged b7121942 after the epic gate; founder approved the epic 2026-12-21 (ed4b864a). Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track B (Buying), fifth epic. ADR range 160-189. E28 used ADR-173 to ADR-175, so this epic uses **ADR-176 to ADR-182**.
Initiative row: `docs/bmad/initiative-back-office.md:68` (size **L**, depends on E8). It absorbs Ginesys gap rows X6, X9, X15/B11 and F8 (`docs/benchmark/census/ginesys/gap-matrix.md:99,170,173,179,191,242`), plus X8 (packing list scan; the matrix files it under E15 at `:172,244`, but the initiative and `todo.md:429` put it in E13). V1 rules RULE-E1-08, RULE-E1-10 and RULE-E1-12 (`docs/benchmark/census/enzi-erp-v1-review-2.md:33`).
The plan has **8 stories and 19 points**. That is above E14 (12) but inside L. Why: the scope names six separate controls. Each story is the smallest list / form / detail or domain rule that one control needs. Nothing beyond the scope is planned.

Founder answers that apply (`initiative-back-office.md` §5):
- Q5 (consignment), Q6 (receive without a PO), Q10 (advance terms) and Q15 (tolerance ±0.5 % or ±₹500) have no answers yet. They get labelled demo defaults (§2.5, §8).
- Q7: no new library. E13 adds no dependency.
- ADR-075 is binding. Each rule below protects money (payables, credits, advances, tolerance, duplicates) or stock (the packing-list receipt). E13 adds no new list page: advances show on the PO and in Payables › Open credits, and supplier credit notes show on the notes they settle.

**Line numbers** come from `G:/enzi-erp-backoffice.track-b-e28` at `405fca42`, which holds E12, E14 and the E28 doc. **E13 builds on `track/b-e13`, cut from the track B integration branch after E28 merges** (or from `track/b-e28` if main says so). Before each brief, the developer re-maps lines by symbol name.

## Cross-track files (ask before the stories that touch them)
| File | Owner area | E13 change | Story |
|---|---|---|---|
| `apps/web/src/modules/money/posting.ts:190-193` | **ask-first list** (Money runner, main / track F) | 3 expressions. The note filter also lets a credit note request through **when it has a supplier credit note** (`n.type !== "credit-note-request" \|\| n.supplierCredit`). The posting date is `note.supplierCredit?.date ?? acknowledgedOn(note)`. Seed output does not change, because no seeded note has `supplierCredit`. | E13.2 |
| `packages/domain/src/finance/post-buying.ts:248-251` (`postDebitNote`) | finance domain (main / track F; E18.2 owns `postJobberBill` at `:212`) | Additive. The CNR refusal at `:250` applies only when there is no `supplierCredit`. The DN path stays byte-for-byte the same. | E13.2 |
| `packages/domain/src/finance/payables.ts:23-63` | finance domain, payables (shared with track F) | Additive. `PayableNote.type` gains `"advance"`, and the note gains the optional `poId`, `credited` and `appliedTo`. `isOpenCredit` also counts credited CNRs and open advances. `openCredits` leaves out applied credits. New `appliedCreditMinor`. | E13.2, E13.5 |
| `packages/domain/src/finance/payment-run.ts:24-136` (`makeRun`) | finance domain, payment runs (shared with track F) | Additive. Credits applied to a chosen invoice, and open advances on its PO, come off automatically. Two new refusal sentences. | E13.5 |
| `apps/web/src/modules/money/payment-runs/{data.ts:62-213, list.tsx:37-51, detail.tsx:39,150}` | payables part of Money (track B for E13; shared with F) | Additive. Advances become credits, `markPaidNow` books and settles them, and the advance numbers show in the run. `apBooked` is exported. | E13.5 |
| `apps/web/src/modules/money/payables/page.tsx:29-112` | payables part of Money (track B for E13/E14; shared with F) | Additive. Open credits include advances and credited CNRs, with "Apply to an invoice" and "Record a refund" actions. Payments due show the credits applied. | E13.6 |
| `apps/web/src/modules/buying/receipts/data.ts:108-148` (`useReceiveGoods`) | receipt screens (**track-i / E4, ask-first**) | **Import only, no edit.** The arrival page posts its receipt through this hook, as the handheld does. | E13.7 |

**Not touched (checked):**
- `shell/nav.ts` and `shell/links.ts`. No new route: advances live on the PO detail, credits on Money › Payables, and the packing list on the arrival detail.
- `production/*` and `procurement/jobber-bill.ts` (E18). Jobber bills keep their own duplicate check (`jobber-bill.ts:76-86`).
- `finance/books.ts` and `seed/money/accounts.json`. No new account: an advance is a debit on 2000 Trade payables (ADR-179). So no chart-count test changes (39 system / 47 seeded stay).
- E9 period files. `receipt-form.tsx`, `receipt-detail.tsx` and `handheld/receive-goods/*` (E4 / track-i).
- `procurement/purchase-order.ts`: E4 (track-i) also edits it. E13 only **reads** `poTotals` (`:204`), `lineRemaining` and `paymentTerms`. There is no PO schema change, and `purchase-orders` stays v2.

**Main session rulings on the cross-track files (2026-12-19):** all six are approved, and every change is additive. Conditions:
1. Before E13.2 starts, rebase onto `origin/main`. Since this base, main has added the `jobber-bill` source and its `sourceHref` case in `posting.ts`, `postJobberBill` in `post-buying.ts`, `closePeriod` refusing until opening balances are posted (E9.4), and the checklist page at `/money/periods/view` (E9.5). The `posting.ts` edits stay inside the note filter and date expressions at :190-193.
2. Advances book: every advance, refund and settlement posts in the SG book, for Indian INR POs too. ADR-058 addendum 1 says Singapore pays every supplier and 2000 lives only in SG (see the ADR-179 note).
   Main agreed and asked for one edge test (E13.6 test writer): an INR advance on an Indian PO, paid at the paid-on rate and then applied to that PO's invoice, leaves the supplier's SG 2000 at the right net SGD. Any realised FX difference goes to 4900/6900, as for payments.
3. An advance, applied credit or refund dated in a closed month goes through the posting runner as an exception, like other late events (see "late November event after close" in `periods.edge.test.tsx`). One edge test covers it. Any E13 test that closes a period posts opening balances first (`openBooks()` in `periods.edge.test.tsx`).
3a. Runner sources (main, 2026-12-19): `posting.ts` gains three runner sources, `supplier-advance` (E13.4), `credit-settlement` and `vendor-refund` (E13.6), shaped like the jobber-bill loop, each with a `sourceHref` case. A new optional `data.advances` input feeds the advance source. The runner is the ONLY posting path for these three: no `postJournals` at save. The save toast is the normal saved toast, and the journal appears after "Post new events". Source-key idempotency covers re-runs, and a closed month gives the standard exception. Edge tests: an advance posts once across two runner runs; a closed-month advance becomes an exception; after the period reopens, it posts. This supersedes ADR-179 "posted at save" and ADR-181 "post through `postJournals`, outside the runner".
4. If the new store `money-supplier-advances` v1 changes the posting-source counts or the Needs-attention counts, fix those pins to their true values.
5. FQ10 (retire "Mark as settled" for DNs and credited CNRs) goes to the founder with the E13 approval. Build it as planned meanwhile.

## 0. Inputs and what they say
| Source | Finding used here |
|---|---|
| V1 review 2 (`enzi-erp-v1-review-2.md:33`) | RULE-E1-08: tolerance in percent AND absolute per currency; unset = exact; variance causes (price, quantity over received, …), one per cause. RULE-E1-10: held invoices cannot enter a run; **payable = invoice − advances on the same PO**. RULE-E1-12: resolutions accept (within limit) / credit note / adjust PO / reject, each with a reason. Duplicate: the same supplier + invoice number is refused whatever its status (`INVOICE_DUPLICATE`). We take all four. Non-PO invoices (RULE-E1-11) went to E14. |
| Gap matrix (`gap-matrix.md:99,170,173,179,191,242`) | B11/X15: notes go raised → acknowledged → settled, and the **supplier's CN number is not matched**. Target: "system proposes open debit notes when the supplier CN arrives". X6: PO payment schedule (advance on confirm / ship), netted on the invoice. X9: tolerance band + duplicate check, which `supplier-invoice.ts` lacks. F8: vendor credit is netted only inside runs; it should also be applied outside a run and refunded (Bigcapital BC-5). |
| Gap matrix X8 (`:172`) | Supplier ASN / packing list → scan-confirm GRN. Today only the arrival checklist has a "Packing list" tick (`warehouse/arrival.ts:7,17`). |
| Initiative Q5, Q6, Q10, Q15 (`initiative-back-office.md:101,102,106,111`) | Demo defaults, labelled (§2.5). |
| Seed suppliers (`seed/suppliers.json`) | Valbiella "30% advance, 70% on shipment" (EUR) and Lanka "50% advance, 50% before dispatch" (USD) carry advance terms as text. Every seeded bank is verified, so payment runs work. |
| Seed rates (`seed/fx.json`) | On 2026-12-19: EUR→SGD 1.44 (2026-11-01, latest direct), SGD→INR 62 (2026-12-08), so INR→SGD = 1/62. Books: co-sg SGD, co-in INR. |

**Planner rulings (decisions; the orchestrator confirms):**
- **(a) Tolerance changes only the match decision, not the match figures.** `matchInvoice` stays as it is, because posting, attention and reports read its amounts. `runMatch` gains an optional `{ currency }`. Without it the match stays exact, so every existing test holds. A tolerated difference is still booked by `postSupplierInvoice` (price variance to 5100). No posting change.
- **(b) One normaliser for supplier document numbers** (`refKey`) serves invoices, bills without a PO and supplier credit notes.
- **(c) A supplier credit note is a fact recorded on our note**, not a new document. `ReturnNote` gains the optional `supplierCredit {ref, date, amount}`. Amounts must agree exactly. A CNR becomes a credit, and posts, only once it has one.
- **(d) An advance is a credit on the supplier, posted at save** (Dr 2000 / Cr 1100 in the Singapore book). So it joins the existing credit path: runs net it, and `markPaidNow` books it through `apBooked`. New store `money-supplier-advances` v1, seed `[]`.
- **(e) Applying a credit outside a run is a link, not a journal**, because the credit already sits in 2000. Only a full settlement (credits = invoice) posts, and only the FX difference. A refund posts Dr 1100 / Cr 2000 ± FX.
- **(f) The packing list is kept on the arrival.** The scan receipt posts through the existing `useReceiveGoods`. Receipt screens are not edited.
- **(g) Store versions:** `supplier-invoices` v1 (no schema change), `returns` v1 (+2 optional fields), `warehouse-arrivals` v1 (+1 optional field), `purchase-orders` v2 (untouched). New: `money-supplier-advances` v1.
- **(h) No new permission.** The roles are:
  - tolerance and duplicates: `invoice.match`;
  - supplier CN: `return.settle`;
  - advance, apply and refund: `payment.prepare`, with `money.post` checked by `postJournals`;
  - packing list: `receipt.post`.

## 1. Current code (what exists; do not build twice)
| What | Where | Note |
|---|---|---|
| Invoice schema and match | `packages/domain/src/procurement/supplier-invoice.ts:23-41` (`supplierRef`, `resolution`), `:47-67` (`LineMatch` has `payableQty`, `invoicedQty`, `taxPct`, `differenceInclTax`), `:94-129` `matchInvoice`, `:146-154` `runMatch`, `:156-202` `transitionInvoice` (difference needs a note) | No tolerance and no duplicate rule in the domain (X9). |
| Receiving tolerance (name clash) | `purchase-order.ts` `withinTolerance` | Do not reuse the name. Call the new one `invoiceTolerated`. |
| Duplicate checks today | `buying/invoices/invoice-form.tsx:183-186` (case-insensitive and trimmed; sentence "This supplier invoice number is already recorded."), `procurement/service-bill.ts:47-52` (same), `procurement/jobber-bill.ts:76-86` (E18, own store) | "PC 0932" and "PC/0932" slip past "PC-0932" today. |
| Match callers | `invoice-form.tsx:159` (preview), `:200` (`runMatch` at save); `invoice-detail.tsx:88`, `:167` (`runMatch` button), `:152-215` (difference card, accept/hold dialog), `:252` (Accepted row); `money/posting.ts:186`, `attention/engine.ts:415`, `invoice-list.tsx:56`, `buying/reports/aggregate.ts:121` (amounts only) | Only the two `runMatch` callers change. |
| Return notes | `procurement/return-note.ts:8-20` (types DN / CNR / GRT; statuses raised / acknowledged / settled), `:34-50` schema (has `invoiceId?`), `:64` `returnTotals`, `:163-172` `acknowledgeReturn` / `settleReturn` | No supplier CN reference. |
| Note posting | `finance/post-buying.ts:248-297` `postDebitNote` (`:250` refuses a CNR; DN lines credit 5100 and 1400, debit 2000 in SG, or 2500 in IN plus the SG IC entry); `money/posting.ts:190-193` (skips every CNR, date `acknowledgedOn`) | A CNR never reaches the books today. |
| Credits and runs | `finance/payables.ts:23-33` `PayableNote`, `:50` `isOpenCredit` (acknowledged DN only), `:60-63` `openCredits`, `:96-100` `apAgeing` (open credits negative); `finance/payment-run.ts:24-30` `RunItem.creditNoteIds`, `:92-136` `makeRun` (an on-hold invoice is refused at `:119`, which already covers RULE-E1-10 part 1; net ≤ 0 refused at `:134`) | Credits are netted only inside runs (F8). |
| Run money | `money/payment-runs/data.ts:62-93` (`toPayableInvoice`, `toPayableNote`), `:162-167` `apBooked` (SG 2000 per source), `:172-213` `markPaidNow` (books invoices + notes, `postPayment`, settles notes); `list.tsx:37,51` and `detail.tsx:39,150` read credits from returns only; `make-dialog.tsx:15-56` ticks invoices and credits per supplier | |
| Payment posting | `finance/post-buying.ts:300-315` `postPayment` (Dr 2000 booked, ± 6900/4900, Cr 1100) | The pattern for the refund and settlement drafts. |
| Payables page | `money/payables/page.tsx:29-55` (view), `:76-95` due table, `:100-112` Open credits table (read only) | |
| Manual settle | `buying/returns/return-detail.tsx:107-118` ("Mark as settled" on any acknowledged note) | On a DN this closes a credit that is still a debit on 2000, so the money is never used. E13.3 replaces it for DNs and credited CNRs. |
| Post-at-save pattern | `money/expenses/data.ts:14-56` (E14: own queue → `postJournals` → save), `money/data.ts:89-127` `postJournals` | Advances, settlements and refunds follow it. |
| PO totals and terms | `procurement/purchase-order.ts:204-210` `poTotals` (`total` foreign incl. charges and tax); PO `paymentTerms` text copied from the supplier | |
| PO detail cards | `buying/purchase-orders/po-detail.tsx:369-370` (`canRecordInvoice`, `receiveAllowed`), `:608-711` side cards, `:673` `WorkOrderComponents` (kind panel precedent), service panel import `:70` | |
| Arrivals | `packages/domain/src/warehouse/arrival.ts:25-38` (`ArrivalSchema`: `cartons`, `documents.packingList`); `warehouse/arrivals/arrival-detail.tsx:15-72` (`:40` "Receive goods" link); store `warehouse/arrivals/data.ts:12` v1 | |
| Handheld receive hook | `buying/receipts/data.ts:108-148` `useReceiveGoods({poId, arrivalId, counted})`: checks "already received", open qty, posts a GRN | Reused as is (import only). |
| Dates | `@enzi/domain/dates` `localToday()` | Every "today" check uses it. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

**R1 Invoice tolerance (money; V1 RULE-E1-08, Q15).** In `supplier-invoice.ts`:
- `INVOICE_TOLERANCE = { INR: {pct: 0.5, abs: 500}, USD: {pct: 0.5, abs: 6}, EUR: {pct: 0.5, abs: 5}, SGD: {pct: 0.5, abs: 8}, CNY: {pct: 0.5, abs: 40} }` (demo default). A currency that is not listed has band 0, so it must match exactly.
- `billedInclTax(match)` = Σ round2(invoicedQty × invoicedRate) + Σ round2(that × taxPct / 100).
- `toleranceBand(billed, currency)` = round2(min(billed × pct / 100, abs)).
- `invoiceTolerated(match, currency)` is true only when:
  - `match.status === "difference"`;
  - no line bills more than it may pay (`invoicedQty ≤ payableQty` on every line), because over-billed quantity is never tolerated;
  - |`differenceInclTax`| ≤ band.
- `runMatch(invoice, match, ctx, opts?: {currency})`: when tolerated, the status is **matched**, `resolution` = **"Within the invoice tolerance: {diff} of {band} allowed."**, and the history reads **"{user} matched the invoice within tolerance: it differs by {diff}, {band} is allowed."** Without `opts` it behaves as today.
- Variance cause per line, `lineCause(l)`: **"Billed more than delivered"** when invoicedQty > payableQty, otherwise **"Rate differs from the order"** when the rates differ, otherwise none.
- Worked (today 2026-12-19):
  - PackCraft PO-IN-000210 (3,000 received at ₹4.20, 18 %), billed 3,000 × ₹4.21: ₹12,630.00 + ₹2,273.40 = **₹14,903.40**. The difference is ₹30.00, or ₹35.40 with tax. Band = min(₹74.52, ₹500) = **₹74.52**, so it is **matched within tolerance**.
  - Same order at ₹4.23: total ₹14,974.20, difference with tax ₹106.20, band ₹74.87. **Difference.**
  - Shree PO-IN-000208 (400 received at ₹310, 5 %), billed 400 × ₹311: total **₹1,30,620.00**, difference with tax ₹420.00. Band = min(₹653.10, ₹500) = **₹500**, so it is matched. At ₹312: ₹840.00 > ₹500, so **difference** (the absolute cap binds).
  - At 400 × ₹309.50 (billed less): −₹210.00 is within ₹500, so it is matched.
  - Seed INV-000001 ST-2291 bills 1,200 against 1,080 received: 120 × ₹312 = ₹37,440 (₹39,312.00 with tax). It is **never tolerated** (quantity over).
  - Seed INV-000008 PC-0951: ₹1,888.00 against a band of ₹188.80. It stays a difference (the seed does not change).
  - EUR, Valbiella PO-SG-000001 (300 received at €31, 5 %): 300 × €31.01 gives a difference of €3.15 with tax, which is ≤ €5, so it is matched. 300 × €31.02 gives €6.30 > €5, so **difference**.

**R2 Duplicate supplier numbers (money: no double payment).** `refKey(s)` = lower case, with spaces, `-`, `/`, `.` and `_` removed. `duplicateRefProblem(supplierId, ref, existing)` refuses when any record of the **same supplier** has the same `refKey`, **whatever its status**. The sentence stays **"This supplier invoice number is already recorded."** It is used by `invoice-form.tsx` and `service-bill.ts`; E13.2 uses `refKey` for credit notes.
- Worked: PackCraft has PC-0932.
  - "pc 0932", "PC/0932" and " PC.0932 " are refused.
  - "PC-0933" is allowed.
  - "PC-0932" from Shree is allowed (another supplier).

**R3 Supplier credit note against our note (money; B11/X15, RULE-E1-12 "credit note").** `recordSupplierCredit(note, {ref, date, amount}, allNotes, ctx)` in `return-note.ts`. Refusals, checked in this order:
- without `return.settle`: **"You cannot record the supplier's credit note."**
- a goods return: **"A goods return is not settled by a credit note here."**
- settled: **"{number} is settled; nothing is left to credit."**
- already credited: **"{number} already has the supplier's credit note {ref}."**
- blank ref: **"Enter the number on the supplier's credit note."**
- the same supplier already has this `refKey` on another note: **"This supplier credit note number is already recorded."**
- the date is not a real date or is after `localToday()`: **"The credit note date cannot be after today."**
- `amount` ≠ `returnTotals(note).total` to the paisa / cent: **"{ref} is for {amount}; {number} asks for {total}. Record it only when the amounts agree."**

Effect:
- `supplierCredit = {ref, date, amount}`, and the status becomes `acknowledged` (if it was raised).
- History: **"{user} recorded the supplier's credit note {ref} for {amount}."**

`proposeNotes(supplierId, currency, amount, notes)` returns the DNs and CNRs of that supplier and currency that are raised or acknowledged and have no `supplierCredit`. Equal totals come first, then the oldest `raisedOn`.

Posting:
- A CNR with `supplierCredit` posts like a DN (Cr 5100 / 1400, Dr 2000 in SG, or the IN pair) on `supplierCredit.date` (posting.ts change).
- `isOpenCredit` counts an acknowledged DN, a **credited** CNR and an open advance.

Worked:
- Shree "ST-CN-0045", ₹1,95,300.00, 2026-12-19 → proposes **DN-000001** (600 × ₹310 + 5 % = ₹1,95,300.00) → it is acknowledged and credited.
- "ST-CN-0045" for ₹1,95,000.00 gives "ST-CN-0045 is for ₹1,95,000.00; DN-000001 asks for ₹1,95,300.00. Record it only when the amounts agree."
- PackCraft "PC-CN-0077", ₹991.20 → proposes **CNR-000001** (200 × ₹4.20 + 18 % = ₹991.20; acknowledged, no credit yet) → it becomes an open credit. The posting runner then posts it: IN Dr 2500 ₹991.20 / Cr 5100 ₹840.00 / Cr 1400 ₹151.20; SG Dr 2000 **S$15.99** / Cr 1250 S$15.99 (₹99,120 paise ÷ 62).

**R4 Manual settle (money).** On a DN, or a CNR with `supplierCredit`, "Mark as settled" is no longer offered. The detail page says **"Settled by a payment run, by applying it to an invoice, or by a refund (Money › Payables › Open credits)."** Goods returns and uncredited CNRs keep "Mark as settled", because they hold no open money.

**R5 Advances (money; X6, RULE-E1-10, Q10).** New `packages/domain/src/finance/supplier-advance.ts`.
- `advancePct(terms)`: the first `(\d{1,3}(\.\d+)?)\s*%\s*advance` (case-insensitive). 0 when there is none or it is above 100.
  - Worked: "30% advance, 70% on shipment" → 30; "50% advance, 50% before dispatch" → 50; "Net 45 days" → 0.
- `advanceDue(po)` = round2(`poTotals(po).total` × pct / 100). It is due while the PO is `sent`, `confirmed`, `in-production`, `shipped` or `partly-received`.
- `advanceProblems(po, amount, paidOn, existing, today, user)`, checked in this order:
  - without `payment.prepare`: **"Only finance or the founder can record an advance."**
  - pct 0: **"{po.number} has no advance in its terms ({terms})."**
  - wrong status: **"{po.number} is {label}; an advance is paid only on an order that is out with the supplier."**
  - amount ≤ 0 or more than 2 decimals: **"Enter the advance paid, above zero."**
  - a date that is not real or is after today: **"The payment date cannot be after today."**
  - amount > due − Σ (advances of this PO not refunded): **"{po.number} has {due} of advance in its terms and {paid} paid; {amount} is more than the {left} left."**
- `AdvanceSchema`:
  - id, `number` (ADV-000001 via `nextNumber`), poId, supplierId, currency, amount, paidOn, `journalNumber`;
  - `status: "open" | "used" | "refunded"`, `appliedTo?: invoiceId`, `history`.
- `postAdvance` posts in the SG book (Singapore pays every supplier), source `supplier-advance:<id>`: **Dr 2000** (fx) / **Cr 1100**, both at the paid-on rate.
- Worked: Valbiella PO-SG-000001.
  - Total = 500 × €31 = €15,500 + charges €540 + 5 % tax €775 = **€16,815.00**; 30 % = **€5,044.50**.
  - Paid 2026-12-19 at EUR→SGD 1.44 = **S$7,264.08**: Dr 2000 7,264.08 (EUR 5,044.50) / Cr 1100 7,264.08. Toast **"ADV-000001 recorded and posted as {JE number}."**
  - €6,000 gives "PO-SG-000001 has €5,044.50 of advance in its terms and €0.00 paid; €6,000.00 is more than the €5,044.50 left."
  - PO-IN-000210 gives "PO-IN-000210 has no advance in its terms (Net 30 days)."

**R6 Credits in payment runs (money; RULE-E1-10 part 2).** In `makeRun`, for each supplier item:
- (1) every open credit whose `appliedTo` is a chosen invoice is added if it was not ticked;
- (2) every open, unapplied **advance on the PO of a chosen invoice** is added when it is not more than the chosen invoices of that PO (a larger advance stays open);
- (3) a ticked credit applied to an invoice that is not chosen gives **"{credit} is applied to {invoice}; it is paid with that invoice."**

Net and the "nets to … nothing to pay" refusal are as today.

`markPaidNow`:
- adds `apBooked(journals, "supplier-advance", id)` for advances, which is negative because it is a debit;
- sets advances `used` (history **"Used in {run}."**);
- settles notes as today.

Worked:
- Valbiella invoice "TV-2026-881": 300 × €31 = €9,300 + €465 = **€9,765.00**, approved and posted 2026-12-19 (SG Cr 2000 S$14,061.60).
- An EUR run with it takes ADV-000001 automatically. Net = **€4,720.50**.
- Paid 2026-12-19: bank S$6,797.52, booked S$14,061.60 − 7,264.08 = S$6,797.52, so there is no FX line. ADV-000001 becomes used.

**R7 Apply a credit to an invoice, outside a run (money; F8).** `applyCreditProblem(credit, invoice, credits, runs, user)` in new `finance/vendor-credit.ts`. Refusals:
- without `payment.prepare`: **"Only finance or the founder can apply a credit."**
- not open: **"{credit} is not an open credit."**
- already applied: **"{credit} is already applied to {invoice}."**
- held by a live or paid run: **"{credit} is in payment run {run}."**
- invoice not approved: **"{invoice} is {status}; only an approved invoice takes a credit."**
- invoice in a run: **"{invoice} is already in a payment run."**
- other supplier: **"{credit} is from {supplier}; {invoice} is from {other}."**
- other currency: **"{credit} is in {c1}, {invoice} in {c2}; nothing is converted."**
- an advance on another PO: **"{credit} is an advance on {po}; apply it to an invoice of that order."**
- Σ applied + this > invoice total: **"{credit} ({amount}) is more than the {left} left on {invoice}. Apply it to a larger invoice, take it in a payment run with more invoices, or record a refund."**

Effect:
- `appliedTo = invoice.id` on the note or advance. There is no journal (the credit already sits in 2000).
- Payments due shows **"{gross} less {credits} credits = {net}"**.
- **Full settlement:** when Σ applied = invoice total, the invoice must be posted (else **"Post the invoice first (Money › Overview → Post new events): {invoice} has no payable in the books."**). Then:
  - the invoice becomes `paid` (`transitionInvoice`);
  - the notes are settled and the advances used;
  - `postCreditSettlement` posts only the SG FX difference d = booked(invoice) + Σ booked(credits): d > 0 gives Dr 2000 / Cr 4900, d < 0 gives Dr 6900 / Cr 2000, and d = 0 posts nothing. Source `credit-settlement:<invoiceId>`.
- Worked:
  - Shree DN-000001 (₹1,95,300.00, credited per R3) applied to INV-000005 SH-1201 (1,500 × ₹308 + 5 % = **₹4,85,100.00**, approved) leaves **₹2,89,800.00**.
  - An INR run with INV-000005 takes DN-000001 along and nets ₹2,89,800.00.
  - Applying DN-000001 to INV-000004 (₹23,788.80) is refused with the "more than the ₹23,788.80 left" sentence.

**R8 Refund (money; F8).** `refundProblem(credit, date, runs, user, today)`, plus `postRefund`:
- whole credit only;
- open, unapplied and not in a run;
- date ≤ today, otherwise **"The refund date cannot be after today."**;
- posted, otherwise **"Post {credit} first (Money › Overview → Post new events)."**
- SG book, source `vendor-refund:<creditId>`: **Dr 1100** converted at the refund date / **Cr 2000** booked, ± 6900/4900.
- Note → `settled` (history **"{user} recorded the supplier's refund of {amount} on {date}."**); advance → `refunded`.
- Worked:
  - CNR-000001 (₹991.20, credited and posted 2026-12-19, booked S$15.99) refunded 2026-12-19: Dr 1100 S$15.99 / Cr 2000 S$15.99.
  - With an SGD→INR rate of 61.5 added for that day: bank S$16.12 → Dr 1100 16.12 / Cr 2000 15.99 / Cr 4900 0.13.

**R9 Packing-list scan receipt (stock; X8, Q6).** New `packages/domain/src/warehouse/packing-list.ts`. `ArrivalSchema` gains the optional `packingList: {carton, poLineId, qty}[]`.
- `parsePackingList(text, arrival, po, materials)`: one carton per line, "carton, item code, quantity"; blank lines are skipped. Sentences:
  - **"Paste at least one carton: carton, item code, quantity."**
  - **"Line {n}: write it as carton, item code, quantity."**
  - **"Line {n}: {code} is not on {po}."**
  - **"Line {n}: {code} is a garment; count garments by size on the handheld."**
  - **"Line {n}: the quantity must be above zero."**
  - **"Line {n}: carton {c} is listed twice."**
  - **"{code}: the packing list has {x} {uom}, but only {left} are still to come on {po}."** (`left` = the receipt open qty, as `useReceiveGoods` uses it)
  - **"The packing list has {r} cartons; {arrival} says {n}."**
- The list is saved only while the arrival is "Waiting to receive", and only by `receipt.post`.
- `scanCarton(list, scanned, code)` (trimmed, case-insensitive):
  - **"Carton {c} is not on the packing list of {arrival}."**
  - **"Carton {c} is already scanned."**
- Receive: `counted` = Σ qty of the scanned cartons per PO line (good; damaged 0) → `useReceiveGoods({poId, arrivalId, counted})`.
  - With nothing scanned: **"Scan at least one carton."**
  - Toast: **"{GRN} posted: {k} of {n} cartons. Not scanned: {list}."** (the last part only when some are missing)
- Worked: ARR-000002 / PO-IN-000213 (Kavya, FAB-TWL-SAG twill Sage, 500 m at ₹430, 10 cartons).
  - The list is R-01 … R-10 at 50 m each.
  - Scanning R-01 … R-09 posts a GRN for **450 m**. The PO becomes partly-received (450/500): "… posted: 9 of 10 cartons. Not scanned: R-10."
  - Scanning R-11 is refused, and a second R-03 is refused.
  - 11 rows give "The packing list has 11 cartons; ARR-000002 says 10."
  - A row "R-01, FAB-JER-SAG, 50" gives "Line 1: FAB-JER-SAG is not on PO-IN-000213."

### 2.2 Constraints
- No version bump (ruling g). New store `money-supplier-advances` v1, `seed: []`.
- `money/posting.ts` changes only at `:190-193` (with the OK). `shell/nav.ts`, `shell/links.ts`, production, receipt screens, `books.ts` and the chart seed are unchanged.
- All UI comes from `@enzi/ui` (`ScanField`, `Dialog`, `DataTable`, `Field`). No new component.
- Every date check uses `localToday()`. A test that closes a period posts opening balances first (E9.4; pattern `periods.edge.test.tsx` `openBooks()`).
- Journals posted at save (`supplier-advance`, `credit-settlement`, `vendor-refund`) go through `postJournals`. `pendingPostings` must report no exception for them.

### 2.3 Done when
- Sourcing records an invoice slightly off the PO rate and it is matched within tolerance. Over the band, or over-billed in quantity, it needs a decision. "PC 0932" is refused as a duplicate.
- A supplier's credit note is recorded against the proposed DN/CNR at the exact amount, and a credited CNR posts.
- Finance records an advance on a "30% advance" PO and it posts. The next payment run nets it off that PO's invoice.
- Finance applies an open credit to an invoice (Payables shows the net) and records a refund of another credit (posted).
- The warehouse pastes a packing list on an arrival, scans the cartons and posts the receipt for what was scanned.
- One e2e covers the happy paths and key refusals. The epic gate is green.

### 2.4 Out of scope (YAGNI)
- Partial application of a credit or advance (whole only; FQ4). Unapplying a credit. Supplier CN amounts that differ from our note (FQ5).
- Advance milestones other than "on sending" (final pass, ship). Advances on job-work orders. Advance approval workflow.
- RULE-E1-12 "adjust PO" / "reject" resolutions (today's accept-with-note and hold stay). Tax variance cause (invoices carry no own tax).
- A tolerance settings screen (constant table; FQ1/FQ2). Duplicate checks across jobber bills (E18).
- Goods returns as credits. Consignment (Q5). Receiving without a PO (Q6). Garments and rolls in the packing list (FQ9). Supplier ASN import or files.
- New nav entries, an advances list page, and journal back-links in `posting.ts` `HREF_KIND`.

### 2.5 Demo defaults (labelled "demo default, ENZI to confirm"; the founder can change them)
- D1 (Q15): within the band when the difference is within **both** 0.5 % of the billed total with tax **and** ₹500 (USD 6, EUR 5, SGD 8, CNY 40). Billed quantity above delivered is never tolerated.
- D2: duplicate numbers ignore case, spaces and `- / . _`, across every status.
- D3: a supplier credit note must equal our note to the paisa.
- D4 (Q10): the advance % comes from the PO's payment terms text and is due once the order is sent. Singapore pays it from the bank.
- D5: an advance is a debit on Trade payables (2000), with no separate account (adviser to confirm).
- D6: credits and advances apply whole. An advance comes off its own PO's invoices automatically in a run.
- D7 (Q6): no receipt without a PO. The packing list belongs to an arrival of a PO.
- D8 (Q5): no consignment buying.

## 3. Data

### 3.1 Domain
- `procurement/supplier-invoice.ts`: `INVOICE_TOLERANCE`, `billedInclTax`, `toleranceBand`, `invoiceTolerated`, `lineCause`, `refKey`, `duplicateRefProblem`; `runMatch` gains `opts?: {currency}`. There is no schema change.
- `procurement/return-note.ts`: `ReturnNoteSchema` gains `supplierCredit: z.object({ ref: z.string().trim().min(1), date: isoDate, amount: z.number().positive() }).optional()` and `appliedTo: z.string().optional()`. Also `recordSupplierCredit` and `proposeNotes`.
- `finance/supplier-advance.ts` (new): `AdvanceSchema`, `advancePct`, `advanceDue`, `advanceProblems`, `postAdvance`.
- `finance/payables.ts`:
  - `PayableNote.type: ReturnNote["type"] | "advance"`, plus `poId?`, `credited?`, `appliedTo?`;
  - `isOpenCredit` per R3;
  - `openCredits` without applied ones;
  - `appliedCreditMinor(invoiceId, notes)`.
- `finance/payment-run.ts`: `makeRun` per R6.
- `finance/vendor-credit.ts` (new): `applyCreditProblem`, `postCreditSettlement`, `refundProblem`, `postRefund`.
- `warehouse/arrival.ts`: `packingList` (optional). `warehouse/packing-list.ts` (new): `parsePackingList`, `scanCarton`, `countedFrom`.

### 3.2 localStorage keys and seeds
- New `money-supplier-advances` v1, seed `[]`.
- Added in E13.6 under ruling 3a: `money-credit-events` v1, seed `[]` (settlement and refund records the runner posts from; ids `settle-<invoiceId>`, `refund-<creditId>`; repo in `money/payables/credits.ts`). Every other store keeps its version. **No seed file changes**, so there are no count edits.

### 3.3 Web data
- `money/advances/data.ts` (new): `advanceRepo`, `advanceHooks`, `recordAdvance(input, rates, ctx)` (own queue → `postJournals` → save; E14 expense pattern).
- `money/payment-runs/data.ts`: `toPayableAdvance`, `toPayableNote` sets `credited` / `appliedTo` / `poId`, `useOpenCredits()` (returns + advances), and `apBooked` exported.
- `money/payables/credits.ts` (new): `applyCreditNow`, `refundNow` (queue, all-or-nothing, `postJournals`).

### 3.4 Migration
None. Stored invoices, notes, arrivals and runs parse unchanged.

## 4. Screens
- **Invoice form / detail** (`invoice-form.tsx`, `invoice-detail.tsx`): the duplicate check goes through `duplicateRefProblem`, and the toast is unchanged. A tolerated match gives the toast **"{ref} is within the invoice tolerance ({diff} of {band})."** The detail lines table gains a "Cause" column (R1). The "Accepted" row shows the tolerance resolution.
- **Returns list** (`return-list.tsx`): header action **"Record a supplier credit note"** (`return.settle`) opens `SupplierCreditDialog`. The dialog has: supplier, number `sc-ref`, date `sc-date` (default today), amount `sc-amount`, a proposals radio list ("DN-000001 · ₹1,95,300.00 · raised 05 Dec 2026 · amounts agree"), and Save. Toast: **"{ref} recorded on {number}."**
- **Return detail**: a "Supplier credit note" row (ref, date, amount), and the R4 text instead of "Mark as settled".
- **PO detail** (`advance-panel.tsx`, shown when `advancePct > 0`): a card "Advance" with "30 % of €16,815.00 = €5,044.50 · paid €0.00 · left €5,044.50" and a list of ADV numbers with status (Open / Applied to INV-… / Used in PR-… / Refunded). "Record advance paid" (finance, founder) opens a dialog (date, amount defaulting to what is left) and gives the R5 toast.
- **Payment runs**: the detail "Credits" column shows ADV numbers. The make dialog lists advances with the notes.
- **Payables** (`page.tsx`):
  - Open credits lists DNs, credited CNRs and advances (column "Kind"), with row actions "Apply to an invoice" (dialog: approved invoices of that supplier and currency) and "Record a refund" (dialog: date). Toasts **"{credit} applied to {invoice}."**, **"{invoice} is paid with credits."** and **"Refund of {amount} recorded and posted as {JE}."**
  - Payments due gains a "Credits" column and shows the net.
- **Arrival detail** (`packing-scan.tsx`): a card "Packing list". While waiting, a textarea `pl-text` and "Save the packing list". Then a carton table, `ScanField` "Scan a carton", the scanned count "9 of 10 cartons", and **"Receive the scanned cartons"**.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-176: Invoice tolerance is the smaller of a percent and an amount per currency; quantity over-billing is never tolerated (E13, 2026-12-19; demo default for Q15).**
  - `runMatch` marks a difference within the band "matched" with a recorded resolution. `matchInvoice` figures and posting are unchanged, so the tolerated difference still goes to 5100 price variance.
  - A currency without a band must match exactly.
- **ADR-177: Supplier document numbers are compared by `refKey` (case, spaces and `- / . _` ignored), against every status (E13, 2026-12-19; V1 RULE-E1-08 duplicate).**
  - One helper serves invoices, bills without a PO and supplier credit notes.
  - Jobber bills keep their own check.
- **ADR-178: The supplier's credit note is recorded on our DN/CNR at the exact amount; a CNR becomes a credit and posts only once credited (E13, 2026-12-19).**
  - `ReturnNote.supplierCredit` is optional, and `returns` stays v1.
  - The posting runner includes credited CNRs and posts on the credit note date (`posting.ts:190-193`).
  - Manual "Mark as settled" is withdrawn for DNs and credited CNRs.
- **ADR-179: A supplier advance is a debit on Trade payables, posted at save from Singapore (E13, 2026-12-19; demo default for Q10).**
  - The % comes from the PO payment terms text, and the advance is due once the order is sent.
  - Dr 2000 / Cr 1100 in the SG book. No new account and no chart change.
  - New store `money-supplier-advances` v1.
- **ADR-180: Open supplier credits are acknowledged DNs, credited CNRs and open advances; runs take applied credits and same-PO advances automatically (E13, 2026-12-19; V1 RULE-E1-10).**
  - `markPaidNow` books advances through `apBooked`.
  - An advance larger than its PO's chosen invoices stays open.
- **ADR-181: Applying a credit outside a run is a link; a full settlement posts only the FX difference; a refund posts Dr Bank / Cr Trade payables (E13, 2026-12-19; Bigcapital BC-5).**
  - Credits apply whole.
  - Source types `credit-settlement` and `vendor-refund` post through `postJournals`, outside the runner.
- **ADR-182: The packing list lives on the arrival; a carton scan posts the receipt through `useReceiveGoods` (E13, 2026-12-19; demo default for Q6).**
  - The list is pasted text, materials only. Garments are counted by size on the handheld, and rolls stay with E4.
  - Receipt screens are not edited.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && nice -n 19 pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && nice -n 19 pnpm turbo run typecheck --concurrency=1`.
Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit.
Web test runs take a light slot (`source /g/enzi-locks-take.sh` … `rmdir /g/enzi-locks/light-$SLOT`). Heavy jobs take the FIFO ticket (`source /g/enzi-heavy-take.sh <name>` / `source /g/enzi-heavy-release.sh`).
Every vitest run is `nice -n 19 npx vitest run <folders> --maxWorkers=1`. Each story runs on the rebased branch right before its merge (ADR-075 add. 2). A story that changes shared finance domain code runs the whole domain suite (ADR-075 add. 3). The whole suite runs once, at the epic gate (E13.8). Edge tests: about 10-20 per story.

### E13.1 Invoice tolerance and duplicate check (M) — Dev A
- **Files:**
  - `packages/domain/src/procurement/supplier-invoice.ts:94-154` (tolerance helpers, `lineCause`, `refKey`, `duplicateRefProblem`, `runMatch` opts)
  - `packages/domain/src/procurement/service-bill.ts:47-52` (use `duplicateRefProblem`)
  - `apps/web/src/modules/buying/invoices/invoice-form.tsx:159,183-186,200-202` (helper, currency to `runMatch`, toast)
  - `apps/web/src/modules/buying/invoices/invoice-detail.tsx:88,120-135,167,252` (currency to `runMatch`, Cause column, toast)
  - own tests `supplier-invoice-tolerance.test.ts`, `invoice-tolerance.test.tsx`.
- **AC:**
  1. R1 worked numbers: ₹4.21 is matched within tolerance (resolution and history sentences); ₹4.23 is a difference; ₹311 is matched and ₹312 a difference (the cap binds); ₹309.50 is matched; €31.01 is matched and €31.02 a difference; INV-000001 is never tolerated.
  2. `runMatch` without opts gives exactly today's results (every existing `supplier-invoice` test passes unchanged). A currency without a band needs an exact match.
  3. `lineCause` gives the two sentences and none when equal.
  4. R2: "pc 0932", "PC/0932" and " PC.0932 " are refused for PackCraft in the invoice form and in the bill without a PO; "PC-0933" and Shree "PC-0932" save.
  5. The detail shows the Cause column and the Accepted tolerance row. A tolerated invoice offers "Approve for payment" with no note.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/procurement --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/buying/invoices src/modules/attention --maxWorkers=1` + dstd + std
- **Deps:** none. **First tool:** lines given (graph skipped: lines given).

### E13.2 Supplier credit note on our note: domain and posting (M) — Dev B
- **Files:**
  - `packages/domain/src/procurement/return-note.ts:34-50,163-172` (`supplierCredit`, `appliedTo`, `recordSupplierCredit`, `proposeNotes`)
  - `packages/domain/src/finance/post-buying.ts:248-251` (CNR posts when credited). **Cross-track OK.**
  - `packages/domain/src/finance/payables.ts:23-33,50` (`PayableNote` fields, `isOpenCredit` per R3, `"advance"` type). **Cross-track OK.**
  - `apps/web/src/modules/money/posting.ts:190-193`. **Ask-first OK.**
  - own tests `return-note-credit.test.ts`, `post-credit-note.test.ts`.
- **AC:**
  1. Every R3 sentence comes back in order. DN-000001 with ₹1,95,300.00 is credited and acknowledged, and its history line is written. ₹1,95,000.00 is refused. A duplicate `refKey` of a CN ("st cn 0045") is refused.
  2. `proposeNotes(Shree, INR, 195300)` → [DN-000001]. For PackCraft ₹991.20 → CNR-000001 first.
  3. `postDebitNote` on credited CNR-000001 gives the R3 IN and SG entries (S$15.99). An uncredited CNR is still refused. Every existing DN posting test passes unchanged.
  4. `pendingPostings` on the seed is unchanged. With CNR-000001 credited on 2026-12-19, it proposes exactly one new `debit-note` posting dated 2026-12-19.
  5. `isOpenCredit`: an acknowledged DN is true, an acknowledged uncredited CNR false, a credited CNR true, and a GRT false. Seed `openCredits` and `apAgeing` are unchanged.
  6. `appliedTo` parses when set and when absent, and stored notes parse.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money src/modules/buying/returns src/data --maxWorkers=1` + dstd + std
- **Deps:** imports `refKey` from E13.1. It starts in parallel, and **rebases onto E13.1 before its verify**. Cross-track OKs for posting.ts / post-buying.ts / payables.ts. **First tool:** lines given.

### E13.3 Supplier credit note screen and manual-settle guard (M) — Dev B
- **Files:**
  - `apps/web/src/modules/buying/returns/return-list.tsx:65-69` (header action)
  - `apps/web/src/modules/buying/returns/supplier-credit-dialog.tsx` (new)
  - `apps/web/src/modules/buying/returns/return-detail.tsx:95-125` (credit row, R4 text)
  - `apps/web/src/modules/buying/returns/data.ts` (`recordSupplierCreditNow`, serial save)
  - own tests `supplier-credit.test.tsx`.
- **AC:**
  1. Sourcing records "ST-CN-0045" ₹1,95,300.00 for Shree. DN-000001 is proposed with "amounts agree", the save gives the toast, and the detail shows the credit row and "Acknowledged".
  2. The R3 sentences show in the dialog: wrong amount, blank ref, future date and duplicate. Nothing is saved, and a double click saves once.
  3. Supplier PackCraft lists CNR-000001. A supplier with no open notes shows **"No open notes for this supplier."**
  4. R4: an acknowledged DN and a credited CNR show the R4 text with no "Mark as settled". GRT-000001 and an uncredited CNR keep it (existing tests unchanged).
  5. The designer does not see "Record a supplier credit note".
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/buying/returns --maxWorkers=1` + std
- **Deps:** E13.2 (same developer). **First tool:** lines given.

### E13.4 Advances: domain, store, record-and-post, PO card (L) — Dev A
- **Files:**
  - `packages/domain/src/finance/supplier-advance.ts` (new)
  - `apps/web/src/modules/money/advances/data.ts` (new)
  - `apps/web/src/modules/buying/purchase-orders/advance-panel.tsx` (new: card + dialog)
  - `apps/web/src/modules/buying/purchase-orders/po-detail.tsx:69-70,608-711` (mount the card)
  - own tests `supplier-advance.test.ts`, `advances/data.test.ts`, `advance-panel.test.tsx`.
- **AC:**
  1. `advancePct` gives the R5 worked values. `advanceDue(PO-SG-000001)` = €5,044.50.
  2. Every R5 sentence comes back in order, including "after today" against `localToday()`.
  3. `postAdvance` gives Dr 2000 S$7,264.08 (fx EUR 5,044.50) / Cr 1100 S$7,264.08 with source key `supplier-advance:<id>`.
  4. `recordAdvance` posts once, then saves ADV-000001 with `journalNumber`. A refusal (closed period, sourcing user) saves nothing. A double call gives two numbers and no shared journal. `pendingPostings` reports no exception for the journal.
  5. The PO-SG-000001 detail shows the Advance card figures. Finance records €5,044.50 and sees the toast and "paid €5,044.50 · left €0.00". €6,000 shows the sentence. PO-IN-000210 shows no card. Sourcing sees the card without the button.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/advances src/modules/buying/purchase-orders --maxWorkers=1` + dstd + std
- **Deps:** none. **First tool:** lines given (`money/expenses/data.ts:14-56`, `post-buying.ts:300-315`, `purchase-order.ts:204`).

### E13.5 Credits in payment runs: advances and applied credits (L) — Dev B
- **Files:**
  - `packages/domain/src/finance/payables.ts:50-63` (`openCredits` without applied ones, `appliedCreditMinor`). **Cross-track.**
  - `packages/domain/src/finance/payment-run.ts:92-136` (R6). **Cross-track.**
  - `apps/web/src/modules/money/payment-runs/data.ts:62-93,162-213` (`toPayableAdvance`, `useOpenCredits`, `markPaidNow` advances, export `apBooked`)
  - `apps/web/src/modules/money/payment-runs/list.tsx:37,51` (credits from `useOpenCredits`)
  - `apps/web/src/modules/money/payment-runs/detail.tsx:39,150` (ADV numbers)
  - own tests `payment-run-credits.test.ts`, `payment-runs-advances.test.tsx`.
- **AC:**
  1. R6 worked: the Valbiella run takes ADV-000001 automatically, nets €4,720.50, and on paid posts S$6,797.52 with no FX line; ADV-000001 becomes used with "Used in PR-…".
  2. An advance larger than the PO's chosen invoices stays out and open. An advance of another PO is not taken.
  3. A credit applied to INV-000005 comes along when INV-000005 is chosen. Ticked alone, it gives the R6 sentence.
  4. An on-hold invoice is still refused. Cancelling the run frees the advance (open again).
  5. Every existing `payment-run`, `payables` and payment-runs web test passes unchanged (seeds hold no advance).
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/payment-runs src/modules/money/payables src/data --maxWorkers=1` + dstd + std
- **Deps:** E13.2 (same developer, `payables.ts`). **E13.4 merged** (reads `advanceRepo` / `AdvanceSchema`; writes advance status through the repo API, with no edit to A's files). Cross-track OK for `payables.ts`, `payment-run.ts` and payment-runs. **First tool:** lines given.

### E13.6 Apply a credit to an invoice, refunds, Payables credit actions (L) — Dev B
- **Files:**
  - `packages/domain/src/finance/vendor-credit.ts` (new: R7, R8)
  - `apps/web/src/modules/money/payables/credits.ts` (new: `applyCreditNow`, `refundNow`)
  - `apps/web/src/modules/money/payables/credit-actions.tsx` (new: Apply and Refund dialogs)
  - `apps/web/src/modules/money/payables/page.tsx:29-112` (credits from `useOpenCredits`, Kind column, row actions, Credits/net on Payments due). **Shared with F, additive.**
  - own tests `vendor-credit.test.ts`, `payables-credits.test.tsx`.
- **AC:**
  1. Every R7 sentence comes back in order. DN-000001 applied to INV-000005 leaves ₹2,89,800.00, and Payments due shows "₹4,85,100.00 less ₹1,95,300.00 credits = ₹2,89,800.00". DN-000001 leaves Open credits.
  2. Full settlement: a credit equal to an approved, posted invoice makes the invoice paid and the credit settled/used. d = 0 posts nothing; d ≠ 0 posts the R7 FX pair. An unposted invoice gives the "Post the invoice first" sentence and changes nothing.
  3. R8 worked: the CNR-000001 refund gives Dr 1100 S$15.99 / Cr 2000 S$15.99. With rate 61.5 it gives the 4900 S$0.13 line. The note becomes settled with the history line. Refunding ADV-000001 makes it `refunded`. Future date, applied, in-run and unposted credits are refused with their sentences.
  4. All or nothing: a `postJournals` refusal (closed period) changes no record. A double click applies or refunds once.
  5. Sourcing cannot open Money (existing guard). The auditor sees credits without the actions.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/finance --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/money/payables src/modules/money/payment-runs src/modules/buying/returns --maxWorkers=1` + dstd + std
- **Deps:** E13.5 (same developer). **First tool:** lines given (`post-buying.ts:300-315` for the drafts, `payment-runs/data.ts:162-213` for booked values).

### E13.7 Packing-list scan receipt on the arrival (L) — Dev A
- **Files:**
  - `packages/domain/src/warehouse/packing-list.ts` (new: R9)
  - `packages/domain/src/warehouse/arrival.ts:25-38` (`packingList` optional)
  - `apps/web/src/modules/warehouse/arrivals/packing-scan.tsx` (new: card, save, `ScanField`, receive)
  - `apps/web/src/modules/warehouse/arrivals/arrival-detail.tsx:15-72` (mount the card)
  - `apps/web/src/modules/buying/receipts/data.ts:108-148` is **import only** (E4 / track-i; no edit).
  - own tests `packing-list.test.ts`, `packing-scan.test.tsx`.
- **AC:**
  1. Every R9 parse sentence comes back as written. ARR-000002 with R-01 … R-10 at 50 m saves. 11 rows, a foreign code, a garment code, a duplicate carton and an over-quantity are each refused, and nothing is saved.
  2. Scanning R-01 … R-09 then "Receive the scanned cartons" posts a GRN for 450 m on PO-IN-000213, with the R9 toast "Not scanned: R-10". The arrival shows "Received", and the card turns read-only.
  3. Scanning "r-03" twice gives "Carton R-03 is already scanned.", and R-11 is refused. Receive with nothing scanned gives "Scan at least one carton."
  4. A double click posts one GRN (the hook's queue). A second receive gives the hook's "This arrival has already been received."
  5. Without `receipt.post` the card is read-only. Existing arrivals, receipts and handheld tests pass unchanged, and stored arrivals parse.
- **Verify:** `cd packages/domain && nice -n 19 npx vitest run src/warehouse --maxWorkers=1 && cd ../../apps/web && nice -n 19 npx vitest run src/modules/warehouse/arrivals src/modules/handheld/receive-goods src/modules/buying/receipts --maxWorkers=1` + dstd + std
- **Deps:** none (independent). **First tool:** lines given.

### E13.8 Epic e2e and gate (S) — Dev A
- **Files:** `apps/web/e2e/e13-payables-controls.spec.ts` (new). It uses `page.clock.install({ time: new Date("2026-12-19T10:00:00+05:30") })`, the E28 precedent.
- **AC (happy paths):**
  1. Sourcing records PackCraft "PC-1010" on PO-IN-000210, 3,000 × ₹4.21. It is matched within tolerance.
  2. Sourcing records the Shree CN "ST-CN-0045" ₹1,95,300.00 on the proposed DN-000001.
  3. Finance posts new events, then applies DN-000001 to INV-000005. Payables shows ₹2,89,800.00.
  4. Finance records the ₹991.20 CN on CNR-000001, posts, and records a refund (posted).
  5. Finance records ADV-000001 €5,044.50 on PO-SG-000001.
  6. Sourcing records Valbiella "TV-2026-881" (300 × €31). Finance approves it, posts, and makes an EUR run that nets €4,720.50.
  7. The warehouse saves the ARR-000002 packing list, scans 9 cartons and receives 450 m ("Not scanned: R-10").
- **AC (key refusals):**
  1. The duplicate "pc 0932".
  2. The CN for ₹1,95,000.00.
  3. An advance of €6,000.
  4. Carton R-11.
- **Verify:** `cd apps/web && nice -n 19 npx vitest run src/modules/money/payables src/modules/buying/invoices --maxWorkers=1` + std. Then, under the heavy ticket: `pnpm build && nice -n 19 pnpm e2e e2e/e13-payables-controls.spec.ts e2e/invoice-match.spec.ts e2e/money-payments.spec.ts e2e/warehouse-inbound.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E13.1-E13.7 all merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E13.1 (M) | E13.2 (M; rebases on E13.1 before verify) | E13.1 merged first, then E13.2 |
| 2 | E13.4 (L) | E13.3 (M) | E13.4 merged (B needs it) |
| 3 | E13.7 (L) | E13.5 (L) | both merged (one domain-suite run at a time) |
| 4 | E13.8 (S), after E13.6 merges | E13.6 (L) | epic gate, founder approval |

Points: **A 9** (E13.1, E13.4, E13.7, E13.8) · **B 10** (E13.2, E13.3, E13.5, E13.6). The 1-point gap is fine.

**File ownership** (no file in both queues):
- **A:** `procurement/supplier-invoice.ts`, `procurement/service-bill.ts`, `invoices/invoice-form.tsx`, `invoices/invoice-detail.tsx`, `finance/supplier-advance.ts`, `money/advances/data.ts`, `purchase-orders/advance-panel.tsx`, `purchase-orders/po-detail.tsx`, `warehouse/packing-list.ts`, `warehouse/arrival.ts`, `arrivals/packing-scan.tsx`, `arrivals/arrival-detail.tsx`, `e2e/e13-payables-controls.spec.ts`.
- **B:** `procurement/return-note.ts`, `finance/post-buying.ts`, `finance/payables.ts`, `money/posting.ts`, `returns/return-list.tsx`, `returns/supplier-credit-dialog.tsx`, `returns/return-detail.tsx`, `returns/data.ts`, `finance/payment-run.ts`, `payment-runs/data.ts`, `payment-runs/list.tsx`, `payment-runs/detail.tsx`, `finance/vendor-credit.ts`, `payables/credits.ts`, `payables/credit-actions.tsx`, `payables/page.tsx`.

**Cross-developer deps (read only):**
- E13.2 (B) imports `refKey` from A's `supplier-invoice.ts` (E13.1).
- E13.5/E13.6 (B) import `advanceRepo` / `AdvanceSchema` from A's E13.4. They write advance status only through the repo API.
- E13.8 (A) needs all of B's stories merged.
- `payables.ts` is edited by B in E13.2 and E13.5, in order.

## 7. Spec changes (for the test writer; developers do not edit these)
- `buying/returns/returns.test.tsx:81-95` and `returns.edge.test.tsx:355-383` use **GRT-000001**, so they are unchanged. Any test that sets a **DN** acknowledged and clicks "Mark as settled" changes to the R4 text (grep `Mark as settled` with `debit-note` / `ret-dn`).
- `invoices.test.tsx` / `invoices.edge.test.tsx` / `bill-form*.test.tsx` duplicate cases keep their sentence. Only separator variants that were allowed before are now refused (grep `already recorded`).

**Unchanged on purpose (checked):**
- The chart counts (39/47), because no account is added.
- Every seed count, because no seed file changes.
- `purchase-orders` v2.
- `posting.test.ts` seed output (no seeded note has `supplierCredit`).
- `payables.edge.test.tsx:77-93` (`toPayableInvoice`).
- `money-access.edge.test.tsx`, `links.edge.test.ts`, and no access-matrix change (no permission added).
- `matchInvoice` tests and every `post-buying` DN, invoice and payment test.

**Web chunks for the per-story runs:**
- buying: invoices, returns, purchase-orders, receipts;
- money: payables, payment-runs, advances, plus the whole money folder for E13.2;
- warehouse/arrivals, handheld/receive-goods, attention, data/seed.

The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 (Q15) | Invoice tolerance: must a difference be within **both** 0.5 % and ₹500, or within **either**? | D1: both (the smaller band). |
| FQ2 | Tolerance amounts for foreign currencies? | USD 6, EUR 5, SGD 8, CNY 40. Other currencies must match exactly. |
| FQ3 (Q10) | Usual advance terms with factories, and when is the advance due (on confirm, final pass, ship)? | D4: the % in the supplier's payment terms ("30% advance"), due once the order is sent. |
| FQ4 | May an advance or credit be split across invoices? | D6: whole only. A larger advance waits for a larger invoice, a run with more invoices, or a refund. |
| FQ5 | If the supplier's credit note differs from our debit note, record it anyway? | D3: no. Agree the amount first. |
| FQ6 | Should the adviser want supplier advances on their own balance-sheet line? | D5: a debit on Trade payables. A separate account can be added later. |
| FQ7 (Q6) | May the warehouse receive goods without a PO? | D7: no. |
| FQ8 (Q5) | Any consignment buying? | D8: no. |
| FQ9 | Packing lists for garments (by size) and fabric rolls (E4)? | Materials only. Garments are counted by size on the handheld, and rolls stay on the receipt form. |
| FQ10 | Retire "Mark as settled" for debit notes (money would stay unused in the books)? | Yes. Settle by run, apply or refund. |

## 9. Retrospective
Track side, written at hand-over to the main session (2026-12-21). The epic gate and founder approval are still to come.
- 8 stories: E13.1 tolerance and duplicates, E13.2 supplier credit note on our note, E13.3 credit note screen (manual settle withdrawn, FQ10), E13.4 advances (domain, then runner-only posting), E13.5 advances and applied credits in payment runs, E13.6 apply a credit and refunds, E13.7 packing-list scan, E13.8 e2e. At most 2 agents after the memory limit.
- Edge tests: about 32 / 31 / 72 / 30 / 24 / 29 / 27 for E13.1-E13.7 (it/test calls in the edge files each story touched). Track check on main 2fb92632: domain 10,482, web money/buying/warehouse/making/attention 6,108, lint and typecheck 0.
- e2e: first run 10/12. Both misses were in specs, not the app: the E13 spec guessed "₹1,95,300" where money tables print "195300.00 INR", and S6.24's money-payments spec still expected "Mark as settled", which FQ10 retired. One fix round, then E13 2/2 and money-payments 1/1; e14, money-roles, warehouse-inbound and warehouse-roles 8/8.
- Kept: advances, credit settlements and refunds post only through the posting runner (ADR-183). One new store, money-credit-events v1.
- Change: when a story retires a control, search the e2e folder for its label in the same story, so an older spec is updated with it rather than at the epic e2e.


---
Notes for the orchestrator:
- Everything was read from `G:/enzi-erp-backoffice.track-b-e28` at `405fca42` (the repo is read-only). Re-map lines after E28 merges and after main's E4 / track F changes land.
- Ask before E13.2 (`money/posting.ts` ask-first; `post-buying.ts`, `payables.ts` cross-track), E13.5 (`payment-run.ts`, `payment-runs/*`) and E13.6 (`money/payables/page.tsx`). E13.7 imports `buying/receipts/data.ts` (E4 / track-i) without editing it.
- Gotcha: PO-IN-000213 has a draft GRN-000017 (500 m). After the E13.7 scan receipt of 450 m, posting that draft is refused by the existing over-receipt guard. The e2e must not post it.
- Gotcha: `posting.ts` `posted(type,id)` matches by key prefix (`:165`). So the new source types must never reuse `supplier-invoice` or `debit-note`.
