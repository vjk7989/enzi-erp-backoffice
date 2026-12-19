# Epic E10: Supplier onboarding and KYC, the MSME 45-day due date, and supplier scorecard standing

Status: inception done (2026-12-18). **Approved by the founder 2026-12-19.** Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track B, first epic, ADR range 160-189 (`docs/tracks/track-B-buying.md:5,11`).
Initiative row: `docs/bmad/initiative-back-office.md:66` (size **M** = 4-6 stories, no dependencies). **E10 blocks track F's E20** (`initiative-back-office.md:75`; `track-B-buying.md:20`). Open the PR as "E10 … (blocking F)" as soon as it is green.
Founder answers that apply (`initiative-back-office.md` §5): none answer E10 directly. Q7 (CSV export, no new library) applies to the report. Q9 (adviser: MSME supplier share) is open, so every MSME detail below is a **labelled demo default** (§8).

> **Shaped by ADR-075 (simple admin console).** The plan has 5 stories and 10 points, inside the M size, so no justification is needed.
> - Screens come first: the supplier form, the supplier detail, the suppliers list, and one report.
> - Only three rules are enforced, because each protects money or tax:
>   - a supplier waiting for approval cannot get an order (KYC: paying an unverified party);
>   - an MSME invoice due date cannot pass the statutory limit (interest at 3 times the bank rate, and the s.43B(h) disallowance);
>   - Udyam number format.
> - The scorecard standing is information only. It never blocks anything; the manual hold remains the block.
> - Cut: document uploads, re-approval after an edit, an MSME-1 report, an MSME attention item, a PO warning for Watch, a factory compliance tick, and MOQ round-up (all are in §8 as questions).
> - Edge tests: about 10-20 per story. E2E: one spec.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| `docs/tracks/track-B-buying.md:15,24-26` | E10 = onboarding/KYC + MSME 45-day + scorecard standing. Take V1 RULE-B1-34 (scorecard), RULE-B1-03/11 (MOQ and lead days on the price-list row) and RULE-B1-21 (late-PO attention item) into E10 or E12. The PO repo is at schema v2; never reset stored data. |
| Ginesys research (`docs/benchmark/census/ginesys/research-procurement.md:115,132-135,143-145,172-177,198`; `gap-matrix.md:165-166,175,239`) | Must 1: Udyam + category; due date = min(terms, 45 days); an alert 7 days before; an MSME-1 list. Must 2: a KYC checklist (GST certificate, PAN, cancelled cheque, Udyam, compliance audit); a new supplier is `onboarding`; Send is refused until the founder approves. Should 11: a weighted scorecard with standing Preferred / Watch / Blocked (ERPNext pattern). E10 takes the must parts minimally and the standing as display only. |
| `docs/benchmark/census/procurement.md:285,287,291,393` | U5 onboarding is missing. U7: `supplier-performance.ts` has on-time %, short % and spend, with no quality, claim or standing. U11: price lists have no lead time. Late delivery: the reason, flag and dashboard item exist. |
| ENZI-ERP-V1 B1 FRD (`gh api repos/Cloudspears-Nik/ENZI-ERP-V1/contents/docs/requirements/B1-procurement/frd.md`, lines 67, 98, 143, 227, 234) | **RULE-B1-34:** OTIF = PO lines received in full by the planned date ÷ lines due. QC pass rate = quantity released ÷ quantity inspected (first inspections, incoming and pre-dispatch). Claim rate = claims value ÷ PO value (two places, null when the PO value is 0). Lead-time variance needs a receipt date. Worked: 9 of 10 = 90 %. **RULE-B1-03/11:** MOQ and lead-time days on the quote and the line. **RULE-B1-21:** a planned date passed with no actual raises `po_milestone_late`. |
| `docs/benchmark/census/enzi-erp-v1-review-2.md:32`, `-review-3.md:23,30,31` | V1 has no MSME and no onboarding checklist. Lead time and MOQ go on the price-list row, so E11's due date comes from data. Late-PO exception: take the rule. Scorecard: take the rule for a buying report. |
| MSMED Act 2006 (well-known facts, `research-procurement.md:143-145,259-260`) | **Demo default; the adviser should confirm.** Only micro and small enterprises are "suppliers" under s.2(n). s.15: pay within the agreed period, which may not exceed 45 days from the day of acceptance (or deemed acceptance). With no agreement, pay by the "appointed day", 15 days after acceptance. s.16: compound interest at 3 times the RBI bank rate. Income-tax s.43B(h): unpaid micro/small dues past the limit are not deductible that year. Udyam number format: `UDYAM-XX-00-0000000`. |
| E11 (`docs/bmad/epics/e11-suggested-buys.md:50,79,135-137`; ADR-069 `architecture-record-document.md:445-458`) | `draftPos` sets the due date to today + `leadDays` (default 21, D2). A supplier on hold is refused. E10 replaces the constant with the price-list row's lead days. |
| ADR-075 (`architecture-record-document.md:540-551`) | Scope and test budget as in the note above. Addendum 1: run the whole suite for a story that changes seeds or shared domain code. Addendum 2: run the touched folders on the rebased branch. |

**Planner rulings (the orchestrator confirms):**
- **(a)** RULE-B1-21 (late-PO attention) is **already built**. See `apps/web/src/modules/attention/engine.ts:160-180,255-280` (the `late-po` item with the reason) and `purchase-order.ts:264-286`. E10 adds nothing for it.
- **(b)** The MOQ of RULE-B1-03/11 is already on the price-list row as `minQty` ("From quantity", a price break, `price-list.ts:15-16`). E10 adds **only `leadDays`**. Rounding suggested buys up to an MOQ is FQ10.
- **(c)** OTIF reuses the existing `onTimePct`. `supplier-performance.ts:24-25` already counts a line only when it is fully received on or before its due date, and `aggregate.ts:149-151` counts a line once it has goods in or is past due. No new OTIF definition is written.
- **(d)** The factory scorecard (`packages/domain/src/production/scorecard.ts`, ADR-051) stays as it is. The supplier scorecard is per supplier, from receipts and return notes.
- **(e)** The onboarding marker is **opt-in**. A supplier without `onboarding` is approved, so the 14 existing suppliers keep working. Only suppliers created after E10 start as `"pending"`.

## 1. Current code (grounding)

| What | Where | Note |
|---|---|---|
| Supplier schema | `packages/domain/src/masters.ts:128-150` | Has `status: active \| on-hold`, `holdReason`, `gstin` (format only), `pan`, `bank` with `changedBy/verifiedBy` (second-person check, BR-E1-06), and `rating`. No MSME field and no onboarding field. `SupplierInputSchema` at `:150`. |
| Supplier repo | `apps/web/src/modules/buying/suppliers/data.ts:10-15` | `suppliers` **v1**. `verifyBank` at `:30-44` (VERIFIERS = finance and the founder). |
| Supplier seed | `apps/web/src/data/seed/suppliers.json` | 14 rows. 4 Indian: `sup-shree` (Net 45), `sup-kavya` (Net 30 days after delivery), `sup-metro` (Net 30, bank not verified), `sup-packcraft` (Net 30). `sup-padma` is on hold. Seed test `apps/web/src/data/seed/suppliers-seed.edge.test.ts:20-22` (14 rows, 4 Indian). |
| Supplier form | `apps/web/src/modules/buying/suppliers/supplier-form.tsx:43-110` (state and submit), `:200-220` (GSTIN, PAN, bank fields) | Create toast "`<name>` is added to your suppliers." (`:106`). |
| Supplier detail | `supplier-detail.tsx:82-89` (performance inputs), `:130-190` (header, hold), `:192-205` ("How they perform" tiles), `:270-290` (facts, "Terms" at `:276`) | Hold sets `status: "on-hold"`. |
| Suppliers list | `suppliers-list.tsx:27-46` | Columns: Supplier, Kind, Country, Currency, Payment terms, Status (`SupplierStatusPill`, `status-pill.tsx:1-11`). |
| Hold gate on new orders | `purchase-orders/po-form.tsx:308-311,363,453-466`; `format.ts:35-38` `holdSentence`; `suggested-po.ts:26-31` `pickProblem` | The pattern E10 follows for "waiting for approval". |
| Payment run | `packages/domain/src/finance/payment-run.ts:109` | Refuses suppliers that are not `active`. Unchanged. |
| Performance | `packages/domain/src/procurement/supplier-performance.ts:1-35`; `apps/web/src/modules/buying/reports/aggregate.ts:120-172` (`supplierRows`); `reports-page.tsx:169-187` | Gives orders, on-time %, short % and spend. Also used by `attention/engine.ts:180` and `buying-numbers`; keep the signature. |
| QC and claims data | `procurement/receipt.ts:20-26,31-37` (`qc` per receipt line: awaiting-inspection, passed, held, rejected); `return-note.ts:8,34-48,63-68` (`returnTotals().totalInr`) | Seed: 19 receipts (qc passed, awaiting and held) and 6 return notes. |
| Price list | `packages/domain/src/procurement/price-list.ts:5-22`; form `price-lists/price-list-form.tsx:40-60,134-142`; seed `apps/web/src/data/seed/buying/price-lists.json` (12 rows); repo `price-lists/data.ts:12` v1 | `minQty` = "From quantity". No lead time. |
| E11 due date | `packages/domain/src/procurement/suggested-po.ts:52,59,103,117` | `leadDays = 21`. `agreedRate(...)` is already looked up per line at `:103`. |
| Invoice due date | `apps/web/src/modules/buying/invoices/invoice-form.tsx:132-135` (regex `/Net (\d+)/`, default today + N or 30), `:219-221` (Due date field) | Invoice repo v1. Seeded invoices for the 4 Indian suppliers are all inside the 45-day limit with the §3.3 categories (checked). |
| PO repo | `purchase-orders/data.ts` | **v2.** E10 does not change the PO schema. |
| Late PO (RULE-B1-21) | `attention/engine.ts:255-280`, `po-late*.test.tsx` | Built (ruling a). |
| Permissions | `packages/domain/src/access.ts:42,64,83` | `supplier.manage` = BUYERS (sourcing, founder). `template.approve` is the founder-only precedent. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

"India" means the supplier's `country`, trimmed, equals `India` (case-insensitive). Udyam input is trimmed and upper-cased before every check.

- **R1 Onboarding marker.**
  - A supplier created after E10 is saved with `onboarding: "pending"`. A supplier with no `onboarding` field is approved (ruling e).
  - Approval removes the field. The activity log records who approved and when (the audit trail; no extra fields).
  - The create toast stays "`<name>` is added to your suppliers."
- **R2 KYC checklist (derived; nobody ticks boxes).** Items in this order. Each gap sentence is used as-is:

  | # | Label | Applies to | Done when | Gap sentence |
  |---|---|---|---|---|
  | 1 | GSTIN | India | `gstin` set | **"Add their GSTIN."** |
  | 2 | PAN | India | `pan` set | **"Add their PAN."** |
  | 3 | MSME status | India | `msme` set | **"Choose their MSME status."** |
  | 4 | Bank details | all | `bank` set | **"Add their bank details."** |
  | 5 | Bank verified by a second person | all | `bank.verifiedBy` set | **"Have a second person verify their bank details."** |
  | 6 | Contact | all | some contact has an email or a phone | **"Add a contact with an email or a phone number."** |

  - Worked: a new Indian mill with a GSTIN, a micro MSME status, a bank entered by a sourcing user and one contact with a phone, but no PAN, has gaps [2, 5]. A foreign mill has only items 4-6.
- **R3 Approve.** `approveProblem(supplier, user)` returns the first sentence that fails:
  1. The user is not the founder (`supplier.approve`): **"Only the founder approves new suppliers."**
  2. The supplier is not pending: **"`<name>` is already approved."**
  3. There are gaps: **"Finish the checklist first. `<first gap sentence>`"**, e.g. "Finish the checklist first. Add their PAN."

  On success the toast is **"`<name>` is approved. Orders can be raised now."** and the activity line is "Approved the supplier".
- **R4 No order for a pending supplier** (the same places as the hold gate, checked after hold):
  - PO form (new order, or a change of supplier on a draft): under Supplier, **"`<name>` is waiting for approval. The founder approves new suppliers before their first order."** Nothing is saved.
  - Suggested buys (`pickProblem`): **"`<name>` is waiting for approval: pick another supplier for `<code>`."**
  - The PO supplier select shows the suffix " · awaiting approval".
  - Orders that already exist are untouched. Payment runs are unchanged (`status` stays `active`).
- **R5 MSME status and Udyam** (India only; the form hides both fields for other countries and saves them as undefined).
  - `msme` is one of `micro`, `small`, `medium` or `no`. Labels: "Micro", "Small", "Medium", "Not an MSME".
  - Micro, small or medium needs a Udyam number matching `^UDYAM-[A-Z]{2}-\d{2}-\d{7}$`.
    - Blank: **"Enter the Udyam registration number."**
    - Bad shape: **"Enter a Udyam number like UDYAM-MH-19-0012345."**
  - `no` saves `udyam` as undefined.
  - Worked: `udyam-mh-19-0012345 ` is accepted as `UDYAM-MH-19-0012345`. `UDYAM-MH-19-12345` is refused. `UDYAM-M1-19-0012345` is refused.
- **R6 MSME pay-by limit on a supplier invoice** (micro and small only; medium and `no` have no limit; demo default, see FQ4-FQ6).
  - Acceptance date = the latest `receivedOn` of the order's **posted** receipts. With none, it is the invoice date.
  - `termDays(terms)` = N from `/Net (\d+)/i`, or null. This moves the regex out of `invoice-form.tsx:132`.
  - Limit = 45 days when `termDays` is not null, otherwise 15 days (the "appointed day").
  - `payBy` = acceptance date + limit.
  - Form default due date = the earlier of today's existing default (today + N, or 30 when null) and `payBy`.
  - Save refused when the due date is after `payBy`, with the sentence under Due date and nothing saved. Dates use `formatDate` ("8 Jan"): **"`<name>` is a `<micro|small>` enterprise (MSME), so pay by `<payBy>`: `<45|15>` days after the goods arrived on `<acceptance>`."**
  - The hint under Due date becomes "Terms: `<terms>`. MSME: pay by `<payBy>` at the latest." for MSME suppliers. The existing "Terms: …" hint is unchanged otherwise.
  - Only invoices saved after E10 are checked. Stored invoices are not changed.
  - Worked examples:
    1. Metro Trims (micro, Net 30), goods arrived 24 Nov 2026, form opened 25 Nov 2026: default = min(25 Dec, 8 Jan) = **25 Dec**. 8 Jan saves. **9 Jan** is refused: "Metro Trims is a micro enterprise (MSME), so pay by 8 Jan: 45 days after the goods arrived on 24 Nov." (24 Nov + 45 = 8 Jan 2027.)
    2. A micro supplier on Net 60, the same dates: the terms default is 24 Jan, so the default is capped to **8 Jan**.
    3. A small supplier with terms "Advance", goods arrived 1 Dec 2026: the limit is 15, so `payBy` = **16 Dec**. 17 Dec is refused with "…so pay by 16 Dec: 15 days after the goods arrived on 1 Dec."
    4. Shree Textiles Surat (medium, Net 45): no limit. 18 Jan 2027 saves.
    5. A foreign supplier, or an Indian one with no `msme`: no limit.
- **R7 Scorecard (RULE-B1-34), per supplier, over the committed orders in the report range** (all time on the supplier page and the list):
  - **On time in full** = the existing `onTimePct` (ruling c).
    - Worked: 10 counted lines, 9 fully received on or before the due date = **90 %**.
  - **QC pass rate** = quantity of posted receipt lines with `qc = passed` ÷ quantity with `qc` in {passed, held, rejected}. Awaiting inspection is left out. One decimal place; null when nothing was inspected.
    - Worked: 1,000 m passed, 30 m held, 50 m rejected, 200 m awaiting = 1000/1080 = **92.6 %**.
  - **Claims** = Σ `returnTotals(note).totalInr` of the supplier's return notes on those orders (all statuses) ÷ Σ `poTotals(po).totalInr` × 100. One decimal place; null when the PO value is 0.
    - Worked: ₹12,000 ÷ ₹4,00,000 = **3.0 %**.
  - **Lead-time variance** = the average of (last receipt date − due date) in days over fully received lines. One decimal place; positive means late; null when no line is fully received. Shown as "2.5 days late", "0.7 days early" or "On the day".
    - Worked: +2, 0 and −4 days give (2+0−4)/3 = **−0.7**, shown as "0.7 days early".
- **R8 Standing (demo thresholds, FQ8; information only, FQ9).**
  - "New" when there are fewer than 3 orders: **"Fewer than 3 orders so far."**
  - Otherwise "Watch" on the first failing measure, ignoring null measures:
    - on time < 80: **"On time in full is `<x>` %, below 80 %."**
    - QC pass < 90: **"QC pass rate is `<x>` %, below 90 %."**
    - claims > 5: **"Claims are `<x>` % of order value, above 5 %."**
  - Otherwise "Good": **"Meets every target."**
  - Worked: 5 orders at 90 / 100 / 1.0 = Good. 5 orders at 70 / 95 / 0 = Watch, "On time in full is 70 %, below 80 %." 2 orders = New.
- **R9 Lead time on the price-list row.**
  - `leadDays` is an optional whole number from 1 to 365. Otherwise: **"Enter lead time as whole days from 1 to 365."**
  - `draftPos` sets each line's due date to today + (`agreedRate(...)?.leadDays` ?? `ctx.leadDays` ?? 21).
  - Worked:
    - Suggested jersey from Shree (row `leadDays` 30) on 18 Dec 2026 is due **17 Jan 2027**.
    - Woven labels from Metro (10) are due **28 Dec 2026**.
    - Polymailers from PackCraft (7) are due **25 Dec 2026**.
    - A material with no price-list row is due **8 Jan 2027** (21 days).
- **R10 Save and permission.**
  - Save is never disabled. Refusals appear under the field.
  - Approve is founder only (`supplier.approve`, new, founder). Editing MSME fields follows `supplier.manage`.
  - Editing an approved supplier does not send it back to approval (FQ3). A changed bank already needs re-verification.

### 2.2 Constraints
- Every schema change is an optional field, so old rows parse. The one store bump is suppliers v1 to v2 (§3.4).
- E10 adds no new dependency, no new `@enzi/ui` component and no nav change. It adds one permission (`supplier.approve`).
- `supplierPerformance` and `supplierRows` keep their signatures and outputs. The scorecard adds fields beside them.
- Developers never edit `*.edge.test.*` files. Spec changes (§7) go to the test writer.

### 2.3 Done when
1. Every story is `[x]` with its commit. The gate is green: lint, typecheck, domain, the 6 web chunks (`hand-off.md:47`) and build.
2. The E10.5 Playwright spec passes, and Pages is republished.
3. The founder approves. The E10 PR is opened as "(blocking F)".

### 2.4 Out of scope (YAGNI)
- Document uploads, document expiry, a supplier portal, a compliance or social audit tick (FQ1, FQ11).
- Re-approval after an edit (FQ3), a check digit on supplier GSTINs.
- An MSME attention item, an MSME-1 half-yearly list, an MSME badge in Money, and interest calculation (FQ7).
- Weighted scores, price and response-time criteria, and Watch or Blocked acting on the PO (FQ9). Blocked = the existing hold.
- MOQ round-up in suggested buys (FQ10), lead time on quotes or PO lines, and an import of price lists.

## 3. Data

### 3.1 Schemas
- `SupplierSchema` (`masters.ts:128-148`) gains optional fields:
  - `msme: z.enum(["micro","small","medium","no"])`
  - `udyam: z.string().regex(UDYAM_FORMAT)`
  - `onboarding: z.literal("pending")`
- `SupplierInputSchema` (`:150`) gains a `superRefine` for R5 (Udyam required and well-formed when `msme` is micro, small or medium; path `udyam`).
- `PriceListSchema` fields (`price-list.ts:5-17`) gain `leadDays: z.number().int().min(1).max(365).optional()` with the R9 message.
- New `packages/domain/src/procurement/supplier-kyc.ts` exports:
  - `UDYAM_FORMAT`
  - `kycChecklist(s)` → `{label, done, gap}[]`
  - `kycGaps(s)`
  - `approveProblem(s, user)`
  - `awaitingApproval(s)` → R4 PO sentence or null
  - `termDays(terms)`
  - `msmePayBy(s, terms, acceptedOn)` → `{payBy, acceptedOn, limitDays} | null`
  - `msmeDueProblem(dueDate, s, pay, fmt)` → R6 sentence or null
- `supplier-performance.ts` gains:
  - `qcPassPct(lines: {qty, qc}[])`
  - `claimPct(claimsInr, poValueInr)`
  - `leadVarianceDays(lines: SupplierOrderLine[])`
  - `standing({orders, onTimePct, qcPassPct, claimPct})` → `{standing: "new"|"good"|"watch", reason}`

### 3.2 Permission
`access.ts` after `:64`: `{ key: "supplier.approve", area: "buying", label: "Approve new suppliers", description: "Check the KYC list and allow the first order.", roles: ["founder"] }`.

### 3.3 localStorage keys and seeds
| Key | Status | Seed change |
|---|---|---|
| `enzi:v2:suppliers` | version bumped from **v1** | The 4 Indian rows gain fictional demo values (labelled "(demo)" in the seed test name): `sup-shree` msme `medium`, udyam `UDYAM-GJ-22-0001234` · `sup-kavya` `micro`, `UDYAM-TN-27-0004567` · `sup-metro` `micro`, `UDYAM-MH-19-0012345` · `sup-packcraft` `small`, `UDYAM-MH-17-0098765`. No row gains `onboarding`. The row count stays 14. |
| `enzi:v1:price-lists` | version unchanged (the field is optional; missing gives today's 21 days) | `leadDays`: the 5 `pl-shree-*` rows 30 · `pl-valbiella-lin-ember` 60 · `pl-bursa-twl-ember` 45 · the 3 `pl-metro-*` rows 10 · the 2 `pl-packcraft-*` rows 7. |
| `enzi:v1:invoices`, `enzi:v2:purchase-orders`, receipts, returns | unchanged | none |

Check: with these categories, every seeded invoice of sup-kavya, sup-metro and sup-packcraft is inside its `payBy` (e.g. INV-000012 for Metro: arrived 3 Dec, due 3 Jan, `payBy` 17 Jan). Shree is medium on purpose: its Net-45 invoices dated the day after arrival would be 1 day over a 45-day limit.

### 3.4 Migration
- **Suppliers go from v1 to v2.** This discards a visitor's saved supplier edits and reseeds them, so the founder's demo shows the MSME data (precedent: locations v3 in E3).
- **Price lists need no bump.** A stored row without `leadDays` falls back to 21, which is today's behaviour.
- **Invoices:** the rule applies only on save. Stored due dates are not re-checked.

## 4. Screens

### 4.1 Supplier form (`/buying/suppliers/new`, edit) — `supplier-form.tsx`
- India only, after PAN:
  - "MSME status" `Select` `s-msme`, placeholder "Choose", options "Not an MSME" · "Micro" · "Small" · "Medium".
  - "Udyam number" `Input` `s-udyam`, shown when Micro, Small or Medium, hint "Like UDYAM-MH-19-0012345."
- R5 errors appear under `s-udyam`. A new supplier is saved with `onboarding: "pending"`.

### 4.2 Supplier detail (`/buying/suppliers/view?id=`) — `supplier-detail.tsx`
- When pending, the header line (beside the hold line) shows the pill **"Awaiting approval"**.
- `Card` **"Onboarding"** (pending only), description "The founder approves a new supplier before the first order."
  - One row per R2 item: the label and a `StatusPill` "Done" or "Missing".
  - Button **"Approve supplier"**, visible with `supplier.approve`. A refusal shows as `role="alert"` text in the card.
  - Without the permission, the card shows "Only the founder approves new suppliers."
- Facts (India): "MSME" shows "Micro · UDYAM-MH-19-0012345", "Not an MSME" or "Not recorded".
- "How they perform" (E10.4) adds tiles "QC pass rate", "Claims" and "Lead-time variance", plus a line "Standing: `<Good|Watch|New>` — `<reason>`".

### 4.3 Suppliers list — `suppliers-list.tsx`, `status-pill.tsx`
- New column **"Standing"** (Good / Watch / New) after Status.
- The status pill reads On hold (amber) > Awaiting approval (amber) > Active.

### 4.4 PO form — `po-form.tsx`
- The R4 sentence appears under Supplier (`po-supplier`), and the save is refused.
- The option suffix is " · awaiting approval".

### 4.5 Supplier invoice form — `invoice-form.tsx`
- R6 default, hint and refusal under "Due date" (`iv-due`).

### 4.6 Price list form — `price-list-form.tsx`
- "Lead time in days" `Input` `pl-lead`, after "From quantity", hint "Days from order to arrival. Suggested buys use it for the due date; blank means 21."

### 4.7 Buying › Reports › Supplier performance — `reports-page.tsx`
- Columns: Supplier · Orders · On time · Short · **QC pass** · **Claims** · **Lead-time variance (days)** · **Standing** · Spend.
- New note: "Orders placed in the range. An order not yet due is not counted as late or short. Standing: Watch below 80 % on time, 90 % QC pass, or above 5 % claims (demo targets)."
- CSV follows the columns.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-160 — New suppliers wait for the founder's approval; the KYC checklist is derived (E10, 2026-12-18).**
  - Suppliers created after E10 carry `onboarding: "pending"`. A supplier without the field is approved, so existing suppliers are unaffected.
  - The checklist is computed from fields the supplier already has: GSTIN, PAN, MSME status (India), bank, second-person bank verification, and a contact. There are no document uploads.
  - The founder approves (new permission `supplier.approve`). Approval removes the marker, and the activity log is the record.
  - A pending supplier is refused by the PO form and by suggested buys, the same places as the hold. Payment runs are unchanged.
  - Editing an approved supplier does not reset approval (ADR-075).
- **ADR-161 — MSME status and the statutory pay-by limit on supplier invoices (E10, 2026-12-18; demo default until the adviser confirms).**
  - Indian suppliers get `msme` (micro, small, medium or no) and a Udyam number.
  - For micro and small suppliers, an invoice due date may not pass acceptance + 45 days, or + 15 days when the terms state no "Net N" (MSMED s.15).
  - Acceptance = the latest posted receipt date of the order. Medium is recorded with no limit (MSMED s.2(n)).
  - Only invoices saved from now on are checked. There is no MSME-1 list and no attention item yet.
  - The suppliers store goes to v2 to seed the MSME values.
- **ADR-162 — Supplier scorecard: RULE-B1-34 measures and a display-only standing (E10, 2026-12-18).**
  - On time in full reuses `onTimePct`.
  - QC pass rate comes from receipt-line QC quantities, excluding awaiting.
  - Claims = return-note value ÷ order value.
  - Lead-time variance = the average of last receipt − due over fully received lines.
  - Standing New (< 3 orders) / Watch (< 80 % on time, < 90 % QC, > 5 % claims) / Good. These are demo thresholds.
  - The standing never blocks or warns on a PO. Blocking stays the manual hold. The factory scorecard (ADR-051) is unchanged.
- **ADR-163 — Lead time lives on the price-list row and drives suggested-buy due dates (E10, 2026-12-18).**
  - `PriceListEntry.leadDays` (1-365, optional).
  - `draftPos` uses the matched row's lead days, falling back to 21 (supersedes ADR-069's fixed "due today + 21 days" for rows that have it).
  - `minQty` stays a price break, not an MOQ. Late POs (RULE-B1-21) were already built, so nothing is added.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`; "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. The developer's own new `*.test.*` files do not count toward the 5-file limit. Heavy runs use `nice -n 19` and `--maxWorkers=1`. Seed rule (ADR-075 Addendum 1): E10.2 and E10.3 both change seeds. Run the whole web suite (the 6 chunks, `hand-off.md:47`) **once**, on the branch of whichever of the two merges second, rebased onto the first, so it covers both. Each still runs its touched folders on its rebased branch (Addendum 2).

### E10.1 Domain: KYC, MSME, approval permission, lead days (M)
- **Files:**
  - `packages/domain/src/masters.ts:128-150`
  - `packages/domain/src/procurement/supplier-kyc.ts` (new)
  - `packages/domain/src/access.ts:64` (one line after it)
  - `packages/domain/src/procurement/price-list.ts:5-17`
  - `packages/domain/src/procurement/suggested-po.ts:26-31,59,103-117`
  - test: `packages/domain/src/procurement/supplier-kyc.test.ts` (new).
- **AC:**
  1. §3.1 schemas. The 14 seed suppliers and 12 price-list rows still parse.
  2. `SupplierInputSchema` gives the R5 sentences on path `udyam`.
  3. `kycChecklist` and `kycGaps` follow the R2 order. The R2 worked example gives gaps ["Add their PAN.", "Have a second person verify their bank details."].
  4. `approveProblem` returns the R3 sentences in order, or null for a founder with no gaps.
  5. `msmePayBy` and `msmeDueProblem` reproduce R6 worked examples 1-5 (8 Jan, capped 8 Jan, 16 Dec / 15 days, none for medium, none for foreign or unset).
  6. `termDays("Net 30 days after delivery")` = 30, `termDays("LC at sight")` = null.
  7. `pickProblem` refuses a pending supplier with the R4 suggested-buys sentence. Hold is still checked first.
  8. `draftPos` uses the row's `leadDays` (R9 worked: 30 → 2027-01-17 from 2026-12-18), and 21 with no row.
  9. `supplier.approve` is founder only.
- **Verify:** `cd packages/domain && npx vitest run src/procurement src/masters src/access && cd ../../apps/web && npx vitest run src/modules/buying/suggested-buys src/modules/settings` + dstd + std
- **Deps:** none. **First tool:** lines given. **Spec changes:** none expected (existing `draftPos` tests use contexts without `leadDays` on rows).

### E10.2 Supplier screens: MSME fields, onboarding card, approve, seed v2 (M)
- **Files:**
  - `apps/web/src/modules/buying/suppliers/supplier-form.tsx:43-110,200-220`
  - `apps/web/src/modules/buying/suppliers/supplier-detail.tsx:130-190,270-290`
  - `apps/web/src/modules/buying/suppliers/status-pill.tsx:1-11`
  - `apps/web/src/modules/buying/suppliers/data.ts:14` (version 2)
  - `apps/web/src/data/seed/suppliers.json` (4 rows)
  - test: `apps/web/src/modules/buying/suppliers/onboarding.test.tsx` (new).
- **AC:**
  1. §4.1 fields appear for India only. Micro without Udyam shows the R5 sentence and saves nothing. "Not an MSME" saves `udyam` undefined.
  2. A new supplier is stored with `onboarding: "pending"`. The toast is unchanged. The detail shows "Awaiting approval" and the Onboarding card with Done/Missing per R2.
  3. The founder clicks "Approve supplier" with gaps and gets "Finish the checklist first. `<gap>`"; nothing changes. With no gaps the supplier is approved, the marker is removed, the R3 toast shows, and the activity line "Approved the supplier" is written.
  4. A sourcing user sees no Approve button, and sees "Only the founder approves new suppliers."
  5. The MSME fact matches §4.2. The seed follows §3.3, and the store key is `enzi:v2:suppliers`.
  6. Editing an approved supplier keeps it approved.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/suppliers src/modules/buying/purchase-orders/po-print src/modules/buying/access src/data/seed/suppliers` + std (then the whole-suite rule above).
- **Deps:** E10.1 merged. E10.4 first (same developer, `supplier-detail.tsx`). **Spec changes:** §7 items 1-2.

### E10.3 Order gate, MSME due date on invoices, lead time on price lists (M)
- **Files:**
  - `apps/web/src/modules/buying/purchase-orders/po-form.tsx:308-311,363,453-466`
  - `apps/web/src/modules/buying/invoices/invoice-form.tsx:122-175,219-221`
  - `apps/web/src/modules/buying/price-lists/price-list-form.tsx:40-60,134-142`
  - `apps/web/src/data/seed/buying/price-lists.json` (12 rows)
  - test: `apps/web/src/modules/buying/invoices/msme-due.test.tsx` (new).
- **AC:**
  1. The PO form refuses a pending supplier with the R4 sentence and shows the suffix. Hold behaviour and `holdSentence` are unchanged.
  2. The invoice form loads the order's posted receipts. For Metro (micro), the due default is the earlier of terms and `payBy`. A due date after `payBy` shows the R6 sentence, and nothing is saved. Medium and foreign suppliers are unaffected.
  3. The local `/Net (\d+)/` in `invoice-form.tsx:132` is replaced by `termDays` (no dead code).
  4. The price-list form saves and edits `leadDays`. 0, 1.5 and 366 show the R9 sentence. Blank saves undefined.
  5. The seed follows §3.3. Suggested buys for the seeded jersey, label and polymailer lines get due dates of today + 30, + 10 and + 7.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/buying/invoices src/modules/buying/price-lists src/modules/buying/suggested-buys src/data/seed` + std (then the whole-suite rule above).
- **Deps:** E10.1 (same developer). **Spec change:** §7 item 3.

### E10.4 Scorecard: measures, standing, report, supplier page, list column (M)
- **Files:**
  - `packages/domain/src/procurement/supplier-performance.ts:1-35`
  - `apps/web/src/modules/buying/reports/aggregate.ts:120-172` (add `scorecardRows(pos, receipts, returns, today)`, which spreads `supplierRows` and adds `qcPassPct`, `claimPct`, `leadVarianceDays`, `standing`, `reason`)
  - `apps/web/src/modules/buying/reports/reports-page.tsx:169-187`
  - `apps/web/src/modules/buying/suppliers/supplier-detail.tsx:82-89,192-205`
  - `apps/web/src/modules/buying/suppliers/suppliers-list.tsx:27-46`
  - test: `packages/domain/src/procurement/supplier-scorecard.test.ts` (new).
- **AC:**
  1. The R7 worked examples hold: 90 %, 92.6 %, 3.0 %, −0.7. The null cases hold: no inspections, PO value 0, nothing fully received.
  2. `standing` gives the R8 examples: Good, Watch with the on-time sentence, New. Null measures never cause Watch.
  3. `supplierRows` output is unchanged, so `aggregate*.test.ts` stays green.
  4. The report shows the §4.7 columns and note. CSV includes them.
  5. The supplier page shows 3 new tiles and the standing line. The existing tiles and their values are unchanged.
  6. The suppliers list has the "Standing" column, with values from the same `scorecardRows` over all committed orders.
- **Verify:** `cd packages/domain && npx vitest run src/procurement/supplier-performance src/procurement/supplier-scorecard && cd ../../apps/web && npx vitest run src/modules/buying/reports src/modules/buying/suppliers src/modules/attention src/data/domain-subpaths` + dstd + std
- **Deps:** none (wave 1).

### E10.5 E2E and publish (M)
- **Files:** `apps/web/e2e/e10-suppliers.spec.ts` (new).
- **AC (happy path):**
  1. A sourcing user adds "Loomline Knits Ludhiana" (India, Micro, `UDYAM-PB-03-0004321`, GSTIN, PAN, bank, one contact with a phone). The detail shows "Awaiting approval", and "Bank verified by a second person" is Missing.
  2. A new PO for Loomline is refused with the R4 sentence.
  3. A finance user verifies the bank.
  4. The founder clicks "Approve supplier" and gets the R3 toast. The new PO for Loomline now saves.
  5. On a seeded Metro order with goods in, the invoice form shows the MSME hint.
- **AC (key refusals):**
  - Udyam `UDYAM-MH-19-12345` is refused.
  - Approve with the bank unverified gives "Finish the checklist first. Have a second person verify their bank details."
  - A Metro invoice due 1 day after `payBy` is refused with the R6 sentence.
  - Reports › Supplier performance shows the "QC pass" and "Standing" columns.
- **Verify:** `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e10-suppliers.spec.ts e2e/supplier-hold.spec.ts e2e/e11-suggested-buys.spec.ts e2e/invoice-match.spec.ts --workers=1`, then the whole suite for the epic and the Pages steps in `hand-off.md`.
- **Deps:** all.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E10.1 (M) | E10.4 (M) | both merged |
| 2 | E10.3 (M) | E10.2 (M) | both merged; whole suite once (on the second to merge) |
| 3 | E10.5 (M) | epic gate support | founder approval; PR "(blocking F)" |

Points: A 6 (E10.1, E10.3, E10.5) · B 4 (E10.4, E10.2). The difference of 2 is accepted because E10.5 needs every story and can only run last.

**File ownership:**
- **A:** `masters.ts`, `procurement/supplier-kyc.ts`, `access.ts`, `price-list.ts`, `suggested-po.ts`, `po-form.tsx`, `invoice-form.tsx`, `price-list-form.tsx`, `price-lists.json`, `e2e/e10-suppliers.spec.ts`.
- **B:** `supplier-performance.ts`, `reports/aggregate.ts`, `reports-page.tsx`, `supplier-detail.tsx` (E10.4, then E10.2, in that order), `suppliers-list.tsx`, `supplier-form.tsx`, `status-pill.tsx`, `suppliers/data.ts`, `suppliers.json`.
- No file is in both queues.

**Cross-developer deps:**
- E10.2 (B) needs E10.1 (A) merged (schema, `kycChecklist`, `approveProblem`, the permission).
- E10.5 (A) needs E10.2 and E10.4 (B).
- E10.3's tests that create a pending supplier use stored rows, so they do not wait for E10.2.

## 7. Spec changes (for the test writer; developers do not edit these)
1. `apps/web/src/modules/buying/purchase-orders/po-print-supplier.edge.test.tsx:75`: `"enzi:v1:suppliers"` becomes `"enzi:v2:suppliers"`. (E10.2)
2. `apps/web/src/modules/buying/suppliers/supplier-details.edge.test.tsx:67,370,379`: the same key change. (E10.2)
3. `apps/web/src/modules/buying/suggested-buys/suggested-buys.edge.test.tsx:100-110`:
   - The title becomes "…and due today + the price list's lead days".
   - The expected due dates become `addDays(localToday(), 30)` for `mat-jer-ember` (Shree row), `10` for `mat-lbl-wov-main` (Metro row) and `7` for `mat-pkg-polymailer` (PackCraft row).
   - The test writer confirms that each line's supplier in `buyThreeAcrossTwo` is the one named. A line whose supplier has no price-list row keeps 21. (E10.3)

**Unchanged on purpose:**
- `suggested-po*.test.ts` (contexts have no `leadDays` on rows; `suggested-po.edge.test.ts:211-215` still pass through `ctx.leadDays`).
- `aggregate*.test.ts` (`supplierRows` is unchanged).
- `domain-subpaths.edge.test.ts:20` (`supplierPerformance` is unchanged).
- `suppliers-seed.edge.test.ts:20-22` (still 14 rows and 4 Indian).
- `suppliers.edge.test.tsx:250` (the create toast is unchanged).
- `invoices*.test.tsx` for non-MSME suppliers.
- `supplier-hold.spec.ts`.

**Web chunks for the gate:** buying/stock, money/attention/search/reports, settings (roles screen lists the new permission), data.

## 8. Founder questions (none blocking; the defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Must KYC include uploaded documents (GST certificate, cancelled cheque, Udyam certificate), or are the numbers plus a second person verifying the bank enough? | Numbers only; no uploads. |
| FQ2 | Who approves a new supplier? | The founder only (`supplier.approve`). |
| FQ3 | After approval, does changing GSTIN, PAN or bank send the supplier back for approval? | No. A changed bank already needs a second person to verify it again. |
| FQ4 | MSME "day of acceptance": is the day the goods arrived right (adviser)? | Yes: the latest posted receipt date of the order. |
| FQ5 | MSME supplier with no written "Net N" terms: pay within 15 days of acceptance (adviser)? | Yes, 15 days. |
| FQ6 | Should medium enterprises also get the 45-day limit? | No (the Act covers micro and small); medium is recorded only. |
| FQ7 | Do you want an alert 7 days before an MSME due date, and a half-yearly MSME-1 list? | Not in E10. The capped due date already drives Payments due and ageing. |
| FQ8 | Scorecard targets: Watch below 80 % on time, below 90 % QC pass, or above 5 % claims; New below 3 orders? | Yes, as stated. |
| FQ9 | Should a Watch supplier warn or block on a new PO? | No. The standing is information; the hold is the block. |
| FQ10 | Should suggested buys round up to the price list's "From quantity" as a minimum order? | No; "From quantity" stays a price break. |
| FQ11 | Add a factory compliance or social audit item to the checklist for garment makers? | No. |

## 9. Retrospective
Approved by the founder 2026-12-19 with every demo default (FQ1-FQ11).
- 5 stories in 3 waves with 2 developers; one whole-suite run for the two seed stories, then the epic gate shared with E2; published gh-pages c275e69.
- Fix rounds: 4 (refined schema broke the supplier form's omit; 1.5 lead days said "Fill this in."; double click approved twice; 7 spec changes after the suppliers v2 bump and Metro becoming micro).
- Kept: planning E10 and E2 in parallel while E16 and E3 finished saved a full planning gap.
- Change: before a store version bump, grep test helpers for the store name.
