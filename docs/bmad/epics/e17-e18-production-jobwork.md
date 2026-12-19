# Epic E17 + E18: BOM shortage feeds Suggested buys; production stage board with job work (send, receive, challan, jobber bill)

Status: inception done (2026-12-19). Planner: lean-planner (Opus), acting as BMAD product owner and analyst. The orchestrator saves the file.
This is Thread A (Production), track P. The ADR range is 076-099 (ADR-073).
Initiative rows: `docs/bmad/initiative-back-office.md:51` (E17, size **S**, depends on E11 and E16) and `:52` (E18, size **L**, depends on E16).
This plan has **6 stories and 15 points**:
- E17 is 1 story (M, 2 points). That is one story, so it stays inside S. It is rated M only because the domain rule and its one screen column ship together.
- E18 is 5 stories (13 points), so it stays inside L. For comparison, E2 (size M) was 5 stories and 11 points.
- One e2e spec covers both epics.

Founder answers that apply:
- Q14 (`initiative-back-office.md:117`): one stage of one order may be split across jobbers, with a quantity per jobber.
- E16 §6 Q6 (`docs/bmad/epics/e16-stage-list-multilevel-bom.md:321`, approved with every default at `:323`): a semi-finished item bought ready-made is job work in E18.
- Q7: no new library.
- ADR-075 is binding:
  - list, form and detail screens first;
  - a rule only where it protects money, stock (pieces) or tax;
  - about 10-20 edge tests per story;
  - one e2e spec.

## 0. Inputs

| Source | Finding used here |
|---|---|
| `initiative-back-office.md:51-52` | E17: "BOM shortage feeds Suggested buys", S. E18: "Production order with a stage board per jobber: issue, receive (good / rejected), next stage auto, job-work challan on issue, jobber bill to Money", L. |
| `initiative-back-office.md:117-118` | Q14: one stage may be split across jobbers, with a quantity per jobber. The other questions get labelled demo defaults. |
| `e16-stage-list-multilevel-bom.md:80-82, 321, 323` | E16 left jobber issue/receive, the challan, the jobber bill and semi-finished stage tracking to E18. The `explodeBom` call with `pieces` is the hook for E17. Q6: a semi-finished item bought ready-made is job work. All defaults were kept. |
| `docs/bmad/epics/e11-suggested-buys.md:47, 70, 90` | `source` already includes `bom-shortage` (as an enum value only). One line per material × place, and the position subtracts all demand. E17 adds BOM demand into the same position. |
| ADR-069 (`architecture-record-document.md:445`) | One computed list. Drafts count as on order. Lines are not stored. `bom-shortage` is reserved for E17. |
| ADR-070 (`:481`) | "Consequence: E17 reads explode × open order pieces." Semi-finished items are exploded to raw leaves. Consumption stays at close-out. |
| ADR-071 (`:484`) | A stage is `{name, mode: in-house \| job-work, minutes?}`. Job-work = another jobber, and E18 does issue, challan and bill. A stage takes in at most the previous stage's good. |
| ADR-072 (`:487`) | MTO/MTS is unchanged by E17/E18. |
| ADR-075 (`:540-551`) | Lean scope. Each story runs its own folders on the rebased branch (addendum 2). A story that changes a seed, shared domain code or the menu runs the whole suite (addendum 1). |
| `docs/plan.md:1012-1014` (S6D.3-S6D.5) | Jobber master and rate cards; job orders end to end (shortage charged or written off, jobber bill = good × rate − debits, to Buying and Money); auto issue by consumption factor. **Cut here (YAGNI):** rate-card master, debits, backflush and auto issue. Kept: issue, receive good/rejected, close short with a reason, bill = good × rate, posting. |
| Ginesys `docs/benchmark/census/ginesys/notes-video2-part2.md:39-43, 57-64, 75` | One Job Order per process per jobber, with 6 fields typed by hand (including a mandatory "Previous Process"). The Job Receipt carries the jobber's challan reference and the service amount (qty × rate). WIP clearance is a separate step. **Ours:** no job-order form. "Send to jobber" on the stage card creates the job and the challan. The previous stage comes from the order's stage list. |
| `ginesys/gap-matrix.md:136-149, 251-252, 259` | M3/M5/M7 → E18: "no Previous Process field, no Tag Job Order popup, order inferred". X7 → E17: "explode x order qty - stock - on order → lines in the E11 list". M14: jobber stock point is HAVE (`Supplier.locationId`). E21 adds e-way bill fields to the challan later. |
| `docs/benchmark/census/production.md:24, 27, 142, 154` | Ginesys/Logic: job orders to jobbers with process rates, stage WIP and shortage alerts. U21/U29: the job-work PO with supplied components is already built. |
| ENZI-ERP-V1 (`enzi-erp-v1-review.md:20`, `review-2.md:28`; B3 frd RULE-B3-04, RULE-B3-10, RULE-B3-11) | Requirements = BOM qty × pieces × (1 + waste %), frozen at creation (we explode the pinned tech pack). Balance = issued − consumed − wasted − returned. Stage caps are applied to the previous stage in our list. **V1 has no subcontracting or jobbers** (BR-B3-11; `gh api search/code` found 0 hits for "jobber" and for "job work"). E18's job flow is therefore our own design. |

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Suggestion engine | `packages/domain/src/procurement/suggested-buy.ts:11` (`BUY_SOURCES` incl. `bom-shortage`), `:59-71` input, `:88-160` keys / position / source, `:192-204` why, `:212` inputs | Position = ready + inspection + on the way + on order − waiting. There is no production demand. |
| Draft POs from ticks | `procurement/suggested-po.ts:6-19, 59` | Unchanged. The `why` text flows into the PO notes as it does today. |
| Suggested buys screen | `apps/web/src/modules/buying/suggested-buys/suggested-buys.tsx:35-38` (the `"bom-shortage"` label **"Production need"** already exists), `:121-134` columns; `data.ts:32-54` `useSuggestedBuys` | No production orders are loaded. |
| Explode | `packages/domain/src/production/bom.ts:136-150` `explodeBom(bom, colourCode, materials, pieces)` → `{lines, problem}` | Rounded to 3 dp. Semi-finished items are replaced by their leaves. |
| Job-work PO components and issue | `procurement/purchase-order.ts:76-91, 129-133` (`components`, `issues`); `procurement/work-order.ts:9-15` (`requiredQty`, `issuedQty`, `toIssueQty`) | `components` = the materials **ENZI supplies**, typed per unit on the PO. Issues move raw material to the factory (ADR-047). |
| Production order | `production/order.ts:50-78` schema (repo v1); `:194-267` create; `:280-333` `addStageReport` (the cap is at `:300-310`); `:336-340` `wipByStage`; `:345-355` `lateStages` | Stage reports are append-only, `{stage,on,in,good,rejected,done?}`. There are no jobs and no jobbers. |
| Stage lists | `production/stages.ts:3-14` (`STAGE_MODES`, `StageDefSchema`), `:21` `stageLabel`, `:26` `stagesOf` | A zod-only module, imported by order.ts. |
| Close-out | `production/close-out.ts:80-86` (first refusals of `closeOut`) | It does not check for pieces still out at a jobber. |
| Web production order | `apps/web/src/modules/making/production-orders/data.ts:33-40` (repo), `:58-80` `reportStage` (moves the PO to in-production on the first report), `:154` `FABRIC_LABELS`; `detail.tsx:239-241` (Stages section), `:260-265` (Materials) | E16 pins the Stages table (`detail.edge.test.tsx:142`). |
| Suppliers | `packages/domain/src/masters.ts:95` `SUPPLIER_KINDS` (mill, factory, trims, forwarder, packaging), `:133-163` schema | There is no jobber kind. The seed has 14 suppliers. **Kavya Apparels Tiruppur (`sup-kavya`) is the only INR factory.** |
| Supplier invoice | `procurement/supplier-invoice.ts:12-42` | Needs `poId` + `poLineId` and a three-way match against receipts. **So a jobber bill cannot be a supplier invoice.** |
| Posting | `packages/domain/src/finance/post-buying.ts:103-166` `postSupplierInvoice` | Shape for an India PO: IN book Cr 2500 IC payable; SG book Dr 1250 / Cr 2000 (ADR-058 add. 1). |
| Chart | `finance/books.ts:66-70` `STARTER_CHART` assets; seed `apps/web/src/data/seed/money/accounts.json` (45 rows) | There is no work-in-progress account. |
| Posting runner | `apps/web/src/modules/money/posting.ts:60-86` `PostingData`, `:94-104` `HREF_KIND`, `:161-185` `pendingPostings`, `:353-368` `loadPostingData` | "Post new events" on Money › Overview. |
| Payment runs | `apps/web/src/modules/money/payment-runs/data.ts:62, 110-118, 170-212` | Supplier invoices only. **Paying jobber bills here is E20 work (TDS 194C).** |
| Access | `packages/domain/src/access.ts:33` (the Making area has no finance role), `:51-52` `invoice.match` / `invoice.decide`, `:98` `production.manage` | E18 reuses these and adds none. |
| Nav | `apps/web/src/shell/nav.ts:53-67` Buying, `:109-118` Making | Pinned by `nav.test.ts:29-46` (Buying, 14 sub-pages). |
| Nothing exists for | challan, jobber, rate card, job order (grep: 0 hits) | |
| Seeds | `making/production-orders.json`: PRD-000001 (mixed, Pace Tee ember 500, PO-IN-000224); PRD-000002 (enzi, Flex Jogger charcoal 800, PO-IN-000223); PRD-000003 (enzi, 600, PO-IN-000225); PRD-000004 (closed) | PO-IN-000222 (Pace Tee ember 1,200, sent, components jer-ember / rib-ember / lbl-wov-main) is the only unplanned job-work line. Pace Tee has the alternate "With embroidery" list (embroidery = job work), style cost ₹820, HSN 6109. |

## 2. Rules (exact sentences, worked examples)

Input is trimmed before checks. Each domain function returns the **first** failing sentence. Numbers in sentences use en-IN grouping.

### 2.1 E17: production need (`productionNeeds`)
- **R1 Which orders count.** A production order counts when all of these hold:
  - its status is `planned` or `in-production`;
  - its job-work PO exists and is not `cancelled`, `received` or `closed`;
  - `fabricBy` is not `factory`.
- **R2 Need per material.** For each counted order:
  - pieces = Σ `sizeRatio.qty`;
  - leaves = `explodeBom(pinned tech pack bom, order.colourCode, materials, pieces)`;
  - only leaves whose material is on the PO's `components` count (what ENZI supplies, D1);
  - need = max(0, leaf qty − `issuedQty(po, material)`), rounded to 3 dp, never −0;
  - garment-kind leaves never count.
- **R3 Where.** The need sits at the PO's `deliverToId` (D2). It is summed per (place, material), and each sum keeps the order numbers sorted.
- **R4 Problems.** An order whose tech pack is missing or whose explode has a problem gives no need. It gives one sentence instead:
  - "PRD-000003 is left out of production needs: <explode problem>"
  - "PRD-000003 is left out of production needs: its tech pack is not loaded."
- **R5 Into Suggested buys.** `suggestBuys` takes an optional `needs`. With no `needs`, the output is identical to E11.
  - Position = ready + inspection + on the way + on order − waiting − need.
  - A (place, material) with need > 0 and no level becomes a key.
  - Source:
    - `order-shortage` when waiting > supply;
    - else `bom-shortage` when need > 0 and waiting + need > supply;
    - else `reorder-level` (with a level).
  - Without a level, the line exists only when position < 0.
  - `inputs.production` = need, present only when need > 0.
- **R6 Why sentences.**
  - Reorder: the E11 sentence plus the part "<need> for production" after "waiting in orders": "Below reorder level: 440 ready, 800 on order, 80 for production, position 1,160 kg; minimum 1,500, maximum 2,500. Used <n> kg in 28 days."
  - BOM shortage: "Production PRD-000002, PRD-000003 need 300 kg not yet issued; 100 ready; 0 on order." With one order the verb is "needs".
- **Worked (seed, today's data):**
  - PRD-000001: jer-ember 0.28 × 500 = 140 − 60 issued = **80 kg**.
  - PRD-000002: try-charcoal 0.55 × 800 = 440 − 200 = 240. Drawcord 800 − 800 = 0.
  - PRD-000003: try-charcoal 330 − 270 = 60.
  - Elastic and care label are not on the components, so they are left out.
  - The needs are therefore jer-ember 80 (PRD-000001) and try-charcoal 300 (PRD-000002, PRD-000003), both at `loc-bhiwandi`.
  - Suggested buys: FAB-JER-EMB position 1,240 → 1,160, Buy **1,260 → 1,340**. FAB-TRY-CHA position 530 → 230, Buy **670 → 970**. Both stay `reorder-level`, and the line count stays 5.
  - After the e2e plans PO-IN-000222 (1,200 Pace Tee ember): jer-ember need 80 + 336 = **416**, position 824, Buy **1,676**.
- **Worked (stored data):**
  - No level, ready 100, on order 0, need 300 → qty 200, `bom-shortage`.
  - Level 1,500-2,500, ready 200, need 400 → position −200, qty 2,700, `bom-shortage` (400 > 200).

### 2.2 E18: send to a jobber (`sendToJobber`)
- **R7 Job.** A job is `{id, challan, stage, jobberId, sentOn, qty, rate, receipts[], closed?, by, at}` on the production order (`jobs`, optional).
  - The challan number is `nextNumber("JWC", every challan on every order)`, for example JWC-000001.
  - The pieces stay outside the stock ledger (as stage reports do today). E19 values them.
- **R8 Jobber.** An active supplier of kind `factory` with currency INR (D6). Any number of jobs per stage, and any mix of jobbers (Q14).
- **R9 Ready.**
  - First stage: ready = floor(planned × (1 + PO tolerance)) − stage in − out.
  - Any other stage: ready = previous stage good − stage in − out.
  - "Out" = Σ over the stage's open jobs of qty − good − rejected received.
- **R10 Refusals (in order):**
  - "Only sourcing or the founder can do that."
  - "PRD-000005 is closed, so nothing more can be sent."
  - A stage not in the list: the existing "Choose cut, embroidery, stitch, finish or pack."
  - "Cut is done in-house; only job-work stages are sent to jobbers."
  - "The embroidery stage is already marked done."
  - "Choose a jobber." (unknown, not a factory, or not INR)
  - "Padma Garments Dhaka is on hold, so nothing can be sent to them."
  - "Enter the pieces to send, a whole number above zero."
  - "Enter the rate per piece in rupees, above zero."
  - "Give the day as a real date, YYYY-MM-DD."
  - "A challan cannot be dated in the future."
  - "Only 490 pieces are ready for embroidery, so 491 cannot be sent."
- **R11 History:** "<user> sent 700 embroidery pieces to Threadline Embroidery Tiruppur on JWC-000001 at ₹6 a piece."
- **R12 Rate prefill:** the last rate used for the same jobber and stage name on any order, else blank. There is no rate-card master (D9).

### 2.3 E18: receive and close short (`receiveFromJobber`, `closeJobShort`)
- **R13 Receive** adds `{on, good, rejected, by, at}` to the job, then writes one stage report through `addStageReport`: in = good + rejected, note "Received from <jobber> on JWC-000001". The caps, `done` and the first-report PO move work as today.
- **R14 Receive refusals:**
  - "Only sourcing or the founder can do that."
  - "PRD-000005 is closed, so nothing more can be received."
  - "That job is not on this order."
  - "JWC-000001 is closed."
  - "Quantities must be whole numbers, zero or more."
  - "Enter the good or rejected pieces received."
  - "Only 2 pieces are still out on JWC-000001, so 3 cannot come back."
  - "Give the day as a real date, YYYY-MM-DD."
  - "A report cannot be dated in the future."
  - "Pieces cannot come back before they were sent on 19 Dec 2026."
  - With "Stage done" ticked while another job of the stage is out: "JWC-000002 is still out with Kavya Apparels Tiruppur; receive it before marking embroidery done."
- **R15 Close short** sets `closed = {lost: out, reason}` and writes a stage report with in = lost, good 0, rejected = lost, note "Lost at <jobber>: <reason>".
  - Refusals:
    - "Say why the pieces are missing."
    - "Nothing is out on JWC-000001, so there is nothing to close."
  - History: "<user> closed JWC-000001 short: 2 pieces lost (Lost in transit)."
- **R16 Manual stage reports stay allowed** on every stage. For a stage with pieces out, the cap counts them: totalIn + out ≤ previous good. The sentence is then "Only 1,190 good pieces came out of cut and 700 are out with jobbers, so embroidery cannot take in 600." With nothing out, the E16 sentence is unchanged.
- **R17 Close-out** refuses after its status checks and before the inspection check: "Pieces are still out with jobbers on JWC-000002: receive them or close the job short first."
- **R18 Next stage auto:** a receipt's good pieces raise the next stage's "Ready" at once (R9). Nothing is typed. No issue is created for the next stage.
- **R19 Q6 (semi-finished bought ready-made):**
  - Printing or embroidering panels is a job-work stage on the style's list, for example "print". It is sent and received like any job.
  - Its raw materials count in E17 only when they are on the PO components.
  - There is no separate "buy a semi-finished item" flow.
- **Worked (e2e data).** PRD-000005 on PO-IN-000222, 1,200 pieces, tolerance 5 %, list "With embroidery":
  - Cut 1,200 in, 1,190 good, 10 rejected. Embroidery ready 1,190.
  - Send 700 to Threadline @ ₹6 (JWC-000001). Sending 491 to Kavya is refused: "Only 490 pieces are ready for embroidery, so 491 cannot be sent." Send 490 @ ₹6.50 (JWC-000002). Ready 0.
  - Receive JWC-000001: 690 good, 8 rejected. Out 2.
  - Close short "Lost in transit". Embroidery in 700, good 690, rejected 10, out 490. Stitch ready **690**.

### 2.4 E18: job-work challan
- **R20** Printed from a job: `/making/job-work/challan?order=<id>&job=<jobId>`.
- **Principal:** the PO company's name and the GSTIN registered for the state of the PO's Deliver-to place (Bhiwandi → 27AAEZD1234A1Z5) (D5).
- **Sent from:** the order's maker (PO supplier) name and address.
- **To:** the jobber's name, address and GSTIN, or "Not registered".
- **Line:** "<Style> · <Colour>, pieces for <stage label>". HSN = style HSN. Pieces. Value = pieces × style cost (D5).
  - Example: Pace Tee · Ember, pieces for Embroidery, HSN 6109, 700, ₹5,74,000.00.
- **Purpose:** "Sent for embroidery under job work, to be returned to the principal. Production PRD-000005, order PO-IN-000222."

### 2.5 E18: jobber bills (`procurement/jobber-bill.ts`)
- **R21 Billable** = per job, good received − good already on bills. Rejected and lost pieces are not paid (D3).
- **R22 Record** (`invoice.match`). Refusals:
  - "Only sourcing, finance or the founder can record a jobber bill."
  - "Tick at least one job to bill."
  - "Tick jobs of one jobber only."
  - "Bill jobs of one company at a time."
  - "Enter the number on the jobber's bill."
  - "Give the bill date as a real date."
  - "A bill cannot be dated in the future."
  - "Threadline Embroidery Tiruppur bill TE/118 is already recorded as JB-000001."
  - "JWC-000001 has nothing left to bill."
- **R23 Bill amounts.**
  - Bill = `{number JB-000001, supplierId, companyId, supplierRef, billDate, taxPct 5, lines [{orderId, orderNumber, jobId, challan, stage, qty, rate}], status recorded|approved, history}`.
  - Line amount = round2(qty × rate). Net = Σ. GST = round2(net × 5 %). Total = net + GST (D4).
- **R24 Approve** (`invoice.decide`). Refusals:
  - "Only finance or the founder can approve a jobber bill."
  - "JB-000001 is already approved."
- **R25 Posting** (approved bills, through "Post new events"; source type `jobber-bill`):
  - IN book: Dr **1330 Work in progress** net; Dr 1400 GST; Cr 2500 total.
  - SG book: Dr 1250 / Cr 2000 of the total at the INR→SGD rate on the bill date, the same shape as `post-buying.ts:150-166`.
  - A missing rate or book gives the existing refusal sentences.
- **Worked:** 690 × ₹6 = ₹4,140.00. GST ₹207.00. Total ₹4,347.00. Journal: Dr 1330 4,140.00 · Dr 1400 207.00 · Cr 2500 4,347.00.

## 3. Data, keys, seeds, migration

| Key / file | Change |
|---|---|
| `enzi:v1:production-orders` (v1) | + optional `jobs: StageJob[]`. No version bump; seeds parse. `StageJobSchema` lives in `production/stages.ts` (zod-only, so there is no import cycle with order.ts). |
| `enzi:v1:jobber-bills` | **new**, repo `jobber-bills`, idPrefix `jb`, version 1, empty seed. |
| `apps/web/src/data/seed/suppliers.json` | + `sup-threadline` "Threadline Embroidery Tiruppur": kind factory, India, INR, Tiruppur address, a valid-format GSTIN `33…` with a matching PAN, status active, a generic contact "Accounts desk". No `locationId`. Field shape as `sup-kavya`. 14 → 15. |
| `packages/domain/src/finance/books.ts:66-70` + `seed/money/accounts.json` | + `1330 Work in progress`, asset, subtype `inventory`, system. Starter chart 37 → 38; seeded chart 45 → 46. |
| No change | `buying-reorder-levels`, POs, materials, tech packs, styles. **No seeded job or bill** (D8). |

**Migration:** none.
**Gotcha:** a browser that already stored `suppliers` or `money-accounts` has no Threadline and no 1330 until "Reset demo data". The posting runner then lists the bill as an exception. Say so in the hand-off and in the publish note.

## 4. Screens (labels and ids)

### 4.1 Suggested buys (`/buying/suggested-buys`, E17)
- New numeric column **"For production"** right after "Waiting" (`inputs.production ?? 0`).
- When `productionNeeds` returns problems, an Alert above the table shows each sentence of R4.
- Subtitle, buttons and checkbox labels are unchanged.

### 4.2 Production order detail: "Stage board" (E18.3)
- A section `aria-label="Stage board"`, h2 "Stage board", placed after the Stages section. The Stages table is unchanged.
- One Card per stage, `aria-label="<Label> stage"`, showing "Ready: 1,190". Job-work cards also show "Out with jobbers: 490".
- On job-work cards:
  - a DataTable with caption "Jobs for <stage>". Columns: Challan (link to the print view), Jobber, Sent on, Sent, Good, Rejected, Lost, Out, Rate.
  - a button "Send to jobber" (`aria-label="Send <stage> pieces to a jobber"`);
  - a row button "Receive JWC-000001" while out > 0.
- Buttons need `production.manage` and an order that is not closed.
- **Send dialog** "Send embroidery pieces":
  - "Jobber" `js-jobber`: eligible suppliers;
  - "Pieces to send" `js-qty`: default the ready count;
  - "Rate per piece (₹)" `js-rate`: R12 prefill;
  - "Sent on" `js-on`: default today;
  - the line "Ready: 1,190";
  - buttons "Send" and "Cancel".
  - Toast: "JWC-000001: 700 pieces sent to Threadline Embroidery Tiruppur."
- **Receive dialog** "Receive JWC-000001":
  - "Good pieces" `jr-good`;
  - "Rejected pieces" `jr-rej`;
  - "Received on" `jr-on`;
  - checkbox "Embroidery is done" `jr-done`;
  - checkbox "Close this job; pieces not received are lost" `jr-close`. When ticked, it shows "Why are pieces missing?" `jr-reason`, and Save runs R15. Good and rejected may then be 0.
  - Toasts: "Received 690 good and 8 rejected on JWC-000001." / "JWC-000001 is closed: 2 pieces lost."
- Refusals show as a FieldError, and nothing is saved. A double click saves once.

### 4.3 Making › Job work (`/making/job-work`, E18.4)
- Nav "Job work" right after "Production".
- PageHeader: eyebrow "Making", title **"Job work"**, subtitle **"Pieces out with jobbers, by challan."**
- "Jobber" Select `jw-jobber`: "Every jobber" plus the jobbers that have jobs.
- DataTable `aria-label="Out with jobbers"`. Columns: Challan (link to the print view), Order (link to the detail), Style (style · colour), Stage, Jobber, Sent on, Sent, Back, Out, Days out. Only jobs with out > 0 are listed.
- Empty state: "Nothing is out with jobbers."
- The view is read-only. Receiving happens on the order's Stage board, through the Order link.

### 4.4 Challan print (`/making/job-work/challan`, E18.4)
- Title **"Delivery challan for job work"**.
- "Challan JWC-000001 · 19 Dec 2026".
- Blocks "Principal", "Sent from", "To (job worker)".
- Table caption "Goods sent": Description, HSN, Pieces, Value.
- The Purpose line (R20).
- A "Print" button that calls `window.print` (the po-print pattern).
- An unknown order or job shows "That challan was not found."

### 4.5 Buying › Jobber bills (`/buying/jobber-bills`, E18.5)
- Nav "Jobber bills" right after "Supplier invoices".
- PageHeader: eyebrow "Buying", title **"Jobber bills"**, subtitle **"Job work received back and not billed yet, and the bills from jobbers."**
- **"Not billed yet"** DataTable `aria-label="Not billed yet"`:
  - with `invoice.match`: `selection` with label "Select JWC-000001";
  - columns: Challan, Order, Stage, Jobber, Good back, Rate, Amount;
  - button "Record bill";
  - empty state: "Nothing to bill right now."
- **Record bill Dialog** "Record a jobber bill":
  - "Jobber's bill number" `jb-ref`;
  - "Bill date" `jb-date` (default today);
  - the line "Net ₹4,140.00 · GST 5% ₹207.00 · Total ₹4,347.00";
  - buttons "Record bill" and "Cancel".
  - Toast: "JB-000001 is recorded."
- **"Jobber bills"** DataTable `aria-label="Jobber bills"`:
  - columns: Bill, Jobber, Jobber's number, Bill date, Net, GST, Total, Status ("Recorded" / "Approved" StatusPill);
  - with `invoice.decide`: a button "Approve JB-000001" on recorded rows;
  - toast: "JB-000001 is approved. Post it from Money › Overview.";
  - empty state: "No jobber bills yet."

## 5. Draft ADRs (the orchestrator appends them)

- **ADR-076: BOM shortage feeds Suggested buys (E17, 2026-12-19).**
  - Production need = explode of the pinned tech pack × planned pieces − already issued.
  - Need counts only for open production orders (planned or in production, PO not cancelled, received or closed, fabric not bought by the factory) and only for materials on the job-work PO's components (what ENZI supplies).
  - It sits at the PO's Deliver-to place.
  - `suggestBuys` takes the needs as plain data, adds them to the same line (position subtracts them) and marks a line `bom-shortage` when waiting + need exceed supply.
  - Lines are still computed, not stored.
  - An order whose explode fails is named, not silently skipped.
- **ADR-077: Job-work stages are sent and received as jobs on the production order (E18, 2026-12-19).**
  - A job-work stage is sent to one or more jobbers (Q14) as jobs on the order record (`jobs`), each with a challan number `JWC-`, pieces, rate and receipts.
  - Jobbers are active INR suppliers of kind factory. There is no jobber kind and no rate-card master (the last rate pre-fills).
  - Ready = previous good − in − out, and the first stage keeps the planned × tolerance cap.
  - Receipts write stage reports through `addStageReport`, so ADR-071's caps, done and late rules hold.
  - Closing a job short records the missing pieces as rejected, with a reason.
  - Close-out is refused while pieces are out.
  - WIP pieces stay outside the stock ledger (E19 values them).
  - A semi-finished item bought ready-made is a job-work stage (E16 Q6).
- **ADR-078: Job-work delivery challan (E18, 2026-12-19).**
  - Printed from the job.
  - Principal = the PO company and its GSTIN for the Deliver-to state. Value = pieces × style cost.
  - These are demo values until the tax adviser confirms them. E-way bill fields remain E21.
- **ADR-079: Jobber bills post to a new Work-in-progress account (E18, 2026-12-19).**
  - A jobber bill is its own record (store `jobber-bills`), not a supplier invoice, because there is no PO or receipt to match.
  - It bills good pieces × job rate, plus GST 5 % (demo).
  - Recorded with `invoice.match` and approved with `invoice.decide`.
  - Posted by "Post new events": IN Dr 1330 Work in progress / Dr 1400 / Cr 2500, and SG Dr 1250 / Cr 2000 (ADR-058 add. 1).
  - 1330 joins the starter chart.
  - Paying jobber bills in payment runs, with TDS 194C, is E20. E19 clears 1330 to finished goods.

## 6. Stories (build order)

Common commands:
- "+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`.
- "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.

Common rules:
- Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit.
- Heavy runs use `nice -n 19` and `--maxWorkers=1`.
- Re-run the touched folders on the rebased branch right before each merge.
- Edge tests: about 10-20 per story.
- Developers never edit existing tests. §7 items go to the test writer.

### E17.1 Production need in Suggested buys (M)
- **Files:**
  - `packages/domain/src/production/material-need.ts` (new)
  - `packages/domain/src/procurement/suggested-buy.ts:59-71, 88-160, 192-204, 212`
  - `apps/web/src/modules/buying/suggested-buys/data.ts:32-54`
  - `apps/web/src/modules/buying/suggested-buys/suggested-buys.tsx:121-134` (column and alert)
  - own tests `material-need.test.ts`, `suggested-buys-production.test.tsx`
- **AC:**
  1. `productionNeeds({orders, pos, techPacks, materials})` → `{needs: {materialId, locationId, qty, orders: string[]}[], problems: string[]}` per R1-R4. The seed gives exactly jer-ember 80 [PRD-000001] and try-charcoal 300 [PRD-000002, PRD-000003] at loc-bhiwandi.
  2. `suggestBuys` takes `needs?` (R5, R6). Without it, every E11 domain test and `seed(.edge).test.ts` passes unedited.
  3. The web hook loads production orders (`productionOrderHooks`) and tech packs (`techPackHooks`). With the seed: FAB-JER-EMB Buy 1,340, For production 80; FAB-TRY-CHA 970, 300; still 5 lines.
  4. The `bom-shortage` worked examples of §2.1 hold, with the "Production need" pill.
  5. Edge cases:
     - fabricBy factory gives nothing;
     - cancelled or closed PO gives nothing;
     - closed PRD gives nothing;
     - over-issued gives 0, never negative;
     - a leaf not on the components is skipped;
     - an explode problem is named, and the other orders still count;
     - a garment leaf is skipped;
     - a created draft PO clears the line (on order covers the need);
     - no −0.
- **Verify:** `cd packages/domain && npx vitest run src/production/material-need src/procurement/suggested-buy && cd ../../apps/web && npx vitest run src/modules/buying/suggested-buys` + dstd + std
- **Deps:** none. Spec changes §7.1-7.4 land with it. **First tool:** lines given.

### E18.1 Domain: send, receive, close short, stage board figures (L)
- **Files:**
  - `packages/domain/src/production/stages.ts` (+ `StageJobSchema`)
  - `production/order.ts:50-78` (`jobs` optional), `:300-310` (cap counts out, R16)
  - `production/stage-jobs.ts` (new)
  - `production/close-out.ts:80-86` (R17)
  - own test `stage-jobs.test.ts`
- **AC:**
  1. `stageBoard(order, tolerance)` → per stage `{name, label, mode, ready, in, good, rejected, out, jobs: [{…job, good, rejected, lost, out}]}` per R9.
  2. `sendToJobber(order, input, {jobbers, challans, ctx, today, tolerance})`, `receiveFromJobber(order, jobId, input, ctx, today, tolerance)` and `closeJobShort(order, jobId, reason, ctx, today, tolerance)` return a Result patch `{jobs, reports, status, history, movePoToInProduction}` with the R10, R14 and R15 sentences and history texts.
  3. `lastJobRate(orders, jobberId, stage)`. `jobsOut(order)` (used by close-out).
  4. The §2.3 worked example holds end to end (ready 1,190 → 0; stitch ready 690; embroidery 700/690/10).
  5. Orders without `jobs` behave exactly as today. `order(.edge)`, `order-stages(.edge)`, `close-out(.edge)`, `scorecard(.edge)` and `stages(.edge)` pass unedited.
  6. Edge cases:
     - in-house stage refused;
     - first stage job-work capped at planned × tolerance;
     - split 700 + 490 across two jobbers;
     - over-receive refused;
     - receive dated before sent;
     - done with another job out refused;
     - closing short with nothing out refused;
     - a manual report on embroidery while 700 are out is capped (R16 sentence);
     - challan numbers continue across orders;
     - a closed order refuses all three.
- **Verify:** `cd packages/domain && npx vitest run src/production` + dstd
- **Deps:** none.

### E18.2 Domain: jobber bills, posting, Work-in-progress account (M)
- **Files:**
  - `packages/domain/src/procurement/jobber-bill.ts` (new)
  - `packages/domain/src/finance/post-buying.ts` (+ `postJobberBill` after `:166`)
  - `packages/domain/src/finance/books.ts:66-70` (+1330)
  - `apps/web/src/data/seed/money/accounts.json` (+1330)
  - own test `jobber-bill.test.ts`
- **AC:**
  1. `BillableJob = {orderId, orderNumber, jobId, challan, stage, jobberId, companyId, good, rate}` is the plain input, so the story runs in parallel with E18.1.
  2. `unbilled(jobs, bills)` (R21), `recordJobberBill` (R22 sentences, numbers `JB-`), `billTotals` (R23) and `approveJobberBill` (R24).
  3. `postJobberBill({rates, books, bill})` gives the R25 drafts. The worked example: 4,140.00 / 207.00 / 4,347.00 IN, plus the SG pair.
  4. `STARTER_CHART` and the seed carry 1330 Work in progress, asset, inventory. The chart seed and the starter chart still agree.
  5. Edge cases:
     - two jobbers ticked;
     - duplicate jobber bill number (case and space trimmed);
     - a bill dated tomorrow;
     - a job partly billed bills only the rest;
     - rate 6.5 × 3 rounds to 19.50;
     - a recorded bill does not post;
     - a missing INR→SGD rate gives the existing refusal.
- **Verify:** `cd packages/domain && npx vitest run src/procurement/jobber-bill src/finance && cd ../../apps/web && npx vitest run src/modules/money` + dstd + std. This story changes shared domain code and a seed, so the whole suite runs once (ADR-075 add. 1).
- **Deps:** none. Spec changes §7.5 land with it.

### E18.3 Stage board on the production order, send and receive dialogs, Threadline seed (L)
- **Files:**
  - `apps/web/src/modules/making/production-orders/stage-board.tsx` (new)
  - `production-orders/job-dialogs.tsx` (new)
  - `production-orders/detail.tsx:239-241` (mount after Stages)
  - `production-orders/data.ts:58-80` (+ `sendJob`, `receiveJob`, `closeJob` with `serial`, the PO tolerance and the same first-report PO move as `reportStage`)
  - `apps/web/src/data/seed/suppliers.json` (+ `sup-threadline`)
  - own test `stage-board.test.tsx`
- **AC:**
  1. §4.2 labels, ids, toasts and refusals.
  2. The §2.3 worked example on stored data shows the right Ready, Out and job rows.
  3. Receiving the first report ever moves the PO to in-production (as `reportStage` does).
  4. A Standard in-house order shows four cards and no job tables. `detail(.edge)`, `order-stages-ui(.edge)`, `raw-materials(.edge)` and `close-out(.edge)` pass unedited.
  5. Without `production.manage` there are no Send or Receive buttons.
  6. The Threadline row passes `SupplierSchema` and the E10 seed checks.
  7. Edge cases:
     - Padma is not offered;
     - the rate is pre-filled from an earlier job;
     - a double click sends once;
     - close short without a reason is refused;
     - the challan link has the right `order` and `job`.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders src/data/seed src/modules/buying/suppliers` + std. The seed changes, so the whole suite runs once.
- **Deps:** E18.1 merged. Spec changes §7.6 land with it.

### E18.4 Making › Job work page and the challan print (M)
- **Files:**
  - `apps/web/src/modules/making/job-work/job-work-page.tsx` (new)
  - `apps/web/src/modules/making/job-work/challan.tsx` (new)
  - thin routes `apps/web/app/(console)/making/job-work/page.tsx`, `.../job-work/challan/page.tsx`
  - `apps/web/src/shell/nav.ts:114-118` (Making: "Job work")
  - own test `job-work.test.tsx`
- **AC:**
  1. §4.3 and §4.4 labels. Rows come from `stageBoard` over all orders. The jobber filter works.
  2. Challan JWC-000001 (stored data) shows the R20 values: 27AAEZD1234A1Z5, HSN 6109, 700, ₹5,74,000.00, the Purpose line.
  3. An unknown challan shows the not-found sentence.
  4. Edge cases:
     - a closed-short job is not listed;
     - Days out = today − sentOn;
     - a jobber with no GSTIN prints "Not registered";
     - the empty state.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/job-work src/shell` + std. The menu changes, so the whole suite runs once.
- **Deps:** E18.1 merged; E18.3 for the seeded jobber in tests (use stored data until then).

### E18.5 Buying › Jobber bills, posting, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/buying/jobber-bills/data.ts` (new: repo `jobber-bills`, `recordBill`, `approveBill`, `useBillable` mapping orders → `BillableJob` via `stageBoard`, with the company from the PO)
  - `apps/web/src/modules/buying/jobber-bills/jobber-bills-page.tsx` (new) + thin route `apps/web/app/(console)/buying/jobber-bills/page.tsx`
  - `apps/web/src/shell/nav.ts:53-67` (Buying: "Jobber bills" after "Supplier invoices")
  - `apps/web/src/modules/money/posting.ts:60-86, 161-185, 353-368` (`jobberBills` in the data; approved bills become `jobber-bill` sources)
  - `apps/web/e2e/e17-e18-production.spec.ts` (new)
  - own test `jobber-bills.test.tsx`
- **AC:**
  1. §4.5 labels, toasts and R22/R24 sentences. Recording and approving are each one write plus one history line.
  2. After approval, Money › Overview "Post new events" posts the R25 journal. Without 1330 in the stored chart, the exception is listed.
  3. Without `invoice.match` there are no ticks and no Record. Without `invoice.decide` there is no Approve.
  4. Edge cases:
     - a partly billed job shows only the rest;
     - two jobbers ticked is refused;
     - a duplicate bill number is refused;
     - a double click records once.
  5. **e2e (one spec, happy path):**
     1. A sourcing user sees FAB-JER-EMB with For production 80 and Buy 1,340.
     2. They plan production on PO-IN-000222 (1:2:2:1, "With embroidery", Stock). FAB-JER-EMB then shows 416 and 1,676.
     3. They report cut 1,200 / 1,190 / 10.
     4. They send 700 to Threadline @ 6, and 490 to Kavya @ 6.50.
     5. The challan JWC-000001 shows 700 and ₹5,74,000.00.
     6. They receive JWC-000001 690 / 8, then close it short "Lost in transit". Stitch ready shows 690.
     7. Job work lists JWC-000002 with 490 out.
     8. A finance user records bill "TE/118" for JWC-000001 (₹4,347.00) and approves it.
     9. Post new events shows the Dr 1330 4,140.00 line.
  6. **e2e key refusals:**
     - sending 491 when 490 are ready;
     - the same jobber bill number again;
     - a user without `production.manage` sees no Send button.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/jobber-bills src/modules/money src/shell` + std, then `pnpm build && nice -n 19 pnpm e2e e2e/e17-e18-production.spec.ts e2e/e11-suggested-buys.spec.ts e2e/e16-stage-list-bom.spec.ts e2e/making-production.spec.ts --workers=1`, then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E18.2 and E18.4 merged (same developer for E18.4, because of `nav.ts`). The e2e waits for E17.1 and E18.3. Spec change §7.7 lands with it.

### 6.1 Waves and balance (3 developers; S=1, M=2, L=3)

| Wave | Dev A | Dev B | Dev C | Gate before next |
|---|---|---|---|---|
| 1 | E17.1 (M) | E18.1 (L) | (free) | E18.1 merged |
| 2 | E18.2 (M) | E18.3 (L) | E18.4 (M) | each merged |
| 3 | - | - | E18.5 (L) + e2e + publish | epic gate, founder approval |

**Points:** A 4 · B 6 · C 5 (15).
- Dev C waits in wave 1 because E18.4 and E18.5 share `nav.ts` and both read E18.1. This keeps every file in one queue.
- E18.2 has no code dependency. It could start in wave 1 on a fourth developer, but `resources.py` caps the work at 3 parallel writers. With 2 developers: A = E17.1, E18.2, E18.4, E18.5 (9); B = E18.1, E18.3 (6).

**File ownership** (no file in two queues):
- **A:** `production/material-need.ts`, `procurement/suggested-buy.ts`, `suggested-buys/data.ts`, `suggested-buys.tsx`, `procurement/jobber-bill.ts`, `finance/post-buying.ts`, `finance/books.ts`, `seed/money/accounts.json`.
- **B:** `production/stages.ts`, `production/order.ts`, `production/stage-jobs.ts`, `production/close-out.ts`, `production-orders/stage-board.tsx`, `job-dialogs.tsx`, `detail.tsx`, `production-orders/data.ts`, `seed/suppliers.json`.
- **C:** `making/job-work/*`, its two routes, `shell/nav.ts` (E18.4 then E18.5), `buying/jobber-bills/*`, its route, `money/posting.ts`, `e2e/e17-e18-production.spec.ts`.

**Cross-developer deps (start only after merge):**
- E18.3 ← E18.1 (same developer, B).
- E18.4 ← E18.1 (B).
- E18.5 ← E18.2 (A) and E18.4 (C).
- E18.5's e2e ← E17.1 (A) and E18.3 (B).

## 7. Spec changes (for the test writer; developers do not edit these)

**With E17.1** (the hook now feeds the seeded production need):
1. `apps/web/src/modules/buying/suggested-buys/suggested-buys.edge.test.tsx:110`: `["mat-jer-ember", 1260, …]` → `1340`. Comments `:15` "1,260" → "1,340" and `:16` "670" → "970".
2. Same file `:222` `setQty(JER, "1260")` → `"1340"`; `:228` `toBe(1260)` → `toBe(1340)`.
3. Same file `:294` "Changed from 1,260 to 1,260.5 kg: Round to the roll." → "Changed from 1,340 to 1,260.5 kg: Round to the roll." (`:288`, `:293` unchanged).
4. `apps/web/e2e/e11-suggested-buys.spec.ts:59`: "Changed from 1,260 to 1,300 kg" → "Changed from 1,340 to 1,300 kg".
- Must stay green unedited:
  - `suggested-buys/seed.test.ts:53-59` and `seed.edge.test.ts:30-31` (they call `suggestBuys` without `needs`);
  - `suggested-buys.edge.test.tsx:137, 146, 157, 321, 386` ("Below reorder level" prefix, 5 lines);
  - `suggested-buys.test.tsx:31, 45`;
  - domain `suggested-buy(.edge)`, `suggested-po(.edge)`.

**With E18.2** (1330 joins the chart):

5. 37 → 38:
   - `packages/domain/src/finance/books.test.ts:16`
   - `chart.test.ts:19`
   - `apps/web/src/modules/money/money-data.edge.test.tsx:283`

   45 → 46 (and `:182` 46 → 47):
   - `apps/web/src/modules/money/chart/chart-page.edge.test.tsx:131, 149, 163, 197, 248, 273, 451`
   - `chart-page.test.tsx:89`
   - `chart/seed.edge.test.ts:37, 51, 81, 107, 126`
   - `chart/seed.test.ts:16, 29`

   Check (no planned edit; report the right value): `packages/domain/src/finance/chart.edge.test.ts:164` (`toHaveLength(42)`).

**With E18.3** (Threadline added):

6. 14 → 15 suppliers:
   - `apps/web/src/data/seed/suppliers-seed.edge.test.ts:20-21` (title "4 of them Indian" → "5 of them Indian");
   - `apps/web/src/modules/buying/suppliers/onboarding.edge.test.tsx:83, 245`;
   - `onboarding.test.tsx:77, 169`;
   - `suppliers.edge.test.tsx:58, 68` ("1 of 14 suppliers" / "0 of 14 suppliers" → "of 15").

   Also check: tests that count factory options in PO or supplier Selects, and the E10 scorecard and KYC seed tests. Report any count pin as a new §7 item; do not weaken it.

**With E18.5:**

7. `apps/web/src/shell/nav.test.ts:29-46`: Buying 14 → 15 sub-pages, `/buying/jobber-bills` right after `/buying/invoices`. Retitle to match. Check any nav or search test that lists Making children ("Job work" after "Production", added in E18.4).

- **Must stay green unedited (E18):**
  - `order.test.ts`, `order.edge.test.ts`, `order-stages(.edge)`, `close-out(.edge)`, `scorecard(.edge)`;
  - `detail.edge.test.tsx:134-148`, `detail.test.tsx`, `order-stages-ui(.edge)`;
  - `post-buying` tests, `payment-runs` tests;
  - e2e `e16-stage-list-bom` (embroidery manual report with nothing out keeps the E16 sentence), `making-production`, `making-overview`.

## 8. Founder questions (none blocking; the labelled demo defaults apply)

| # | Question | Demo default |
|---|---|---|
| FQ1 | Should production need count only the materials ENZI supplies on the job-work order (its component list), or every material in the BOM? | **D1:** only the components. What the factory buys is never bought by ENZI. |
| FQ2 | Where should production need be bought into? | **D2:** the job-work order's Deliver-to place (Bhiwandi today). |
| FQ3 | Are jobbers paid for rejected pieces, and are lost pieces charged to them? | **D3:** pay for good pieces only. Lost pieces are recorded with a reason and not charged. |
| FQ4 | GST on job-work bills (adviser)? | **D4:** 5 % (demo, labelled). |
| FQ5 | Challan details (adviser): which GSTIN is the principal's, and what value is shown? | **D5:** the GSTIN for the Deliver-to state; value = pieces × style cost price. |
| FQ6 | Who can be a jobber? | **D6:** any active INR supplier of kind factory. There is no separate jobber kind. |
| FQ7 | How are jobber bills paid until TDS (E20)? | **D7:** approved bills post to the books. Payment is by manual journal. Payment runs take jobber bills in E20, with TDS 194C. |
| FQ8 | Should the demo data include an order with embroidery already out with a jobber? | **D8:** no. The demo path plans one in about a minute (E11 D7 precedent). |
| FQ9 | Do you need rate cards per jobber and process, or is "last rate used pre-fills" enough? | **D9:** last rate pre-fills. There is no rate-card master. |

## 9. Retrospective
