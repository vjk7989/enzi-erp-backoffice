# Epic E19: WIP value, stuck-WIP write-off, cost sheet to MRP

Status: inception done (2026-12-19). Planner: lean-planner (Opus), acting as BMAD product owner and analyst.
This is Thread A (Production). The ADR range is **ADR-200 to ADR-209**. This plan uses ADR-200 to ADR-204.
Initiative row: `docs/benchmark/census/ginesys/gap-matrix.md:253` (E19, size **M**, depends on E8 and E18). It equals S6D.6 + S6D.7 + S6D.8 (`docs/plan.md:1015-1017`).
This plan has **5 stories and 12 points**. E2 was also size M, with 5 stories and 11 points. There is one e2e spec.

**No new account and no new dependency.** The plan uses the existing 1330 Work in progress (E18), 1300, 1310, 1320 and 5300 Stock shrinkage (E9). The counts stay at 39 system accounts and 47 seeded accounts.

ADR-075 is binding:
- list, form and detail screens first;
- a rule only where money or stock correctness needs it;
- about 10-20 edge tests per story;
- one e2e spec.

## 0. Inputs

| Source | Finding used here |
|---|---|
| `docs/plan.md:1015-1017` | S6D.6 WIP per order and stage = materials issued + job work booked − completed, split material vs labour, cleared to finished goods. S6D.7 cost sheet + overhead + landed + margin → MRP at a price point with GST; sample run actual vs plan. S6D.8 list WIP older than N days; clear by complete, scrap or return, each with a reason and an approver. |
| `gap-matrix.md:138, 141, 144, 149, 73` | M5 issue is already built (`issueToFactory`). M8 WIP clearance → E19. M11 the cost sheet is already built (`production/costing.ts`, cost tab); markup-to-MRP → E19. M16 "WIP valuation report only". P9 markup-to-MRP → E19 (WSP is E25). |
| Ginesys `notes-video2-part1.md:23, 103` | WIP Clearance is its own step between WIP Material Transactions and Job Receipt. The Cost Sheet is a separate master beside the BOM. **Ours:** clearing on complete happens automatically at close-out. Only a write-off needs a screen. The cost sheet stays a tab on the tech pack. |
| ENZI-ERP-V1 (`enzi-erp-v1-review-2.md:29`) | One WIP location per factory. WIP per roll = opening + issued − consumed − wasted − returned (RULE-B3-10). Garment cost = fabric consumed + CMT + trims, and a DOUBLE_COUNT refusal stops counting fabric twice (RULE-E1-22). **We take** the factory place as the WIP location (it already exists: `Supplier.locationId`, ADR-047). WIP is issued − consumed − written off − returned. Fabric is counted once: it stays in 1310 until close-out. |
| ERPNext (manufacturing) | "Material Transfer for Manufacture" moves raw material into a *WIP warehouse*. "Manufacture" consumes it and books FG at raw material + additional/operating cost. **Ours** works the same way with fewer parts. The factory place is the WIP warehouse. Its stock is already in 1310 and already in Money's stock value, and close-out capitalisation already moves it to 1300. Only the job work (1330) needs clearing. |
| Odoo MRP | Components go to the virtual Production location. In v17+ a manual "WIP" entry posts work-order cost, and the MO's done step values the FG at components + operations. **Not taken:** a manual WIP accounting button (we post through the runner) and work-center cost rates (we use jobber bills). |
| ADR-047 (`architecture-record-document.md:271-272`) | Issue to a factory = a transfer pair into `Supplier.locationId`, with no posting. `consumption` is posted at close-out. **Leftover stays at the factory (4.3 undecided).** |
| ADR-079 (E18) | Jobber bills post Dr 1330 / Dr 1400 / Cr 2500. "E19 clears 1330 to finished goods." |
| ADR-106 (`:656`) | Losses post Dr 5300 / Cr 1300 at the average on the movement date. |
| ADR-107 (`:665`) | Month close is a checklist. Unposted sources show there. |
| Runner-only rule | Every new journal is a source loop in the posting runner. Nothing posts at save. ADR-183 (track/b-e13; reaches main with E13). |

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Issue to factory | `apps/web/src/modules/buying/purchase-orders/data.ts:30-80` `issueToFactory`; `packages/domain/src/procurement/work-order.ts:11-12` `issuedQty`, `:24-45` `issueMovements` | Ledger transfer pair only, refType `work-order`, refId PO. **No journal.** The material stays in 1310 at the factory place. |
| Close-out | `packages/domain/src/production/close-out.ts:81-131` | `consumption` movements, refType `production-order`, refId order id. Refuses while jobs are out (`:87-88`). |
| Capitalisation | `packages/domain/src/finance/post-stock.ts:139-144` `postCapitalisation` (Dr 1300 co-in / 1320 co-sg, Cr 1310); `postGroups` `:72-96` (not exported) | Driven from the consumption loop in `apps/web/src/modules/money/posting.ts:262-281`. |
| Jobber bill posting | `packages/domain/src/finance/post-buying.ts:171-201` `postJobberBill` | IN: Dr 1330 net / Dr 1400 / Cr 2500. SG: Dr 1330 / Cr 2000. **Nothing credits 1330 yet.** |
| Posting runner | `posting.ts:60-86` `PostingData`, `:110-111` `sourceHref`, `:168-176` `pendingPostings` + `add`, `:195-197` jobber-bill loop, `:262-281` stock loop, `:364-376` `loadPostingData` | `finish()` applies the book, go-live and closed-period checks to every source. |
| Valuation | `packages/domain/src/finance/valuation.ts:42-85` `averageCosts`, `:88-106` `cogs`; web `apps/web/src/modules/money/landed-costs/data.ts:81-131` `costEvents`, `:144-166` `valuation` (GL check over 1300/1310/1320) | Material SKUs have no standard cost, so a material with no posted receipt is **unvalued**. |
| Stage figures | `packages/domain/src/production/stage-jobs.ts:47` `stageBoard`, `:65` `jobsOut`; `order.ts:354` `wipByStage` | Pieces only. |
| Order schema | `packages/domain/src/production/order.ts:50-83` | Status `planned \| in-production \| closed`. `closeOut` is optional. |
| Cost sheet | `packages/domain/src/production/costing.ts:55-102` `costSheet` → `totals {materials, cmt, perGarment, gapToTarget, gapToStyleCost, pctOfMrp}`; UI `apps/web/src/modules/making/tech-packs/cost-sheet.tsx:42-84` | Computed on the spot and never stored. Pace Tee v1 Ember = **₹253.56** (pinned in `cost-sheet.edge.test.tsx:66-79`). |
| GST by price | `packages/domain/src/product/hsn.ts:63-68` `rateFor`, `:76-79` `ruleOn`; seed `hsn-codes.json` 6109 = band 5 % up to ₹2,500, else 18 % | `rateFor` tests a tax-inclusive price. |
| Access | `packages/domain/src/access.ts:98` `production.manage` (sourcing, founder); `:49` `po.changePrice` is the founder-only pattern | |
| Nav | `apps/web/src/shell/nav.ts:112-122` Making: Production, Job work, Tech packs, Inspections, Factory scorecard | |
| Seeds | `making/production-orders.json`, `buying/purchase-orders.json`, `buying/receipts.json`, `stock/*movements*.json` | See §2 for the numbers. |

## 2. Rules (exact sentences, worked examples from the seed)

Input is trimmed before checks. Each domain function returns the **first** failing sentence. Numbers use en-IN grouping. Money is in minor units inside the domain.

### 2.1 What WIP holds (ADR-200)
- **R1 Material WIP.** For an order that is not closed:
  - Material WIP per ENZI-supplied component on its job-work PO = `issuedQty(po, material)` (`work-order.ts:11`).
  - No consumption has happened yet: consumption happens only at close-out.
  - Value = qty × the material's moving average in the order company's book on today (`averageCosts` over the web `costEvents`, the same figures as Money › Stock value).
  - A material with no average is listed as "No cost yet" and left out of the total.
  - **Nothing posts at issue.** The material is already in 1310 at the factory place.
- **R2 Job work (labour) WIP.** Labour WIP = Σ over **approved** jobber bills of the lines for the order (qty × rate, INR), per stage. This equals what the runner debits to 1330.
- **R3 Pieces.** The pieces figures are:
  - Pieces in work = first-stage in − Σ rejected over all stages (lost pieces included) − PO line `receivedQty`.
  - Per stage:
    - in-stage = in − good − rejected;
    - waiting = good − next stage's in;
    - for the last stage, waiting = good − received.
  - "At stage" = the last stage that has a report, else "Not started".
- **R4 Book.** Values are shown for orders whose PO company is `co-in`. Any other order shows "Not valued (Singapore book)". All open orders in the seed are `co-in`.
- **Worked (seed, today 2026-12-19):**
  - **PRD-000001** (PO-IN-000224, issue 8 Dec: 60 kg jer-ember, 500 woven labels):
    - Jer-ember average = GRN-000001 1,080 kg × ₹312 (PO-IN-000212) → ₹312.00/kg.
    - Material: Single jersey 180 gsm 60 kg × ₹312.00 = **₹18,720.00**. Woven main label 500 pcs: no posted receipt → "No cost yet".
    - Job work ₹0.00. Total **₹18,720.00**.
    - Pieces in work = 500 − (8 + 10) − 0 = **482**.
    - Stages: Cut 500/492/8, in-stage 0, waiting 192. Stitch 300/250/10, in-stage 40, waiting 250. Finish 0. Pack 0.
    - At stage Stitch.
  - **PRD-000002**:
    - Material try-charcoal 200 kg and drawcord 800: no cost in the India book → both "No cost yet", material ₹0.00.
    - Pieces in work 800 − 50 − 0 = 750.
  - **PRD-000003**:
    - Pieces in work 600 − 30 − 300 (GRN-000018) = 270.
    - Material try-charcoal 270 kg and drawcord 600: "No cost yet".
  - Page totals: Material ₹18,720.00 · Job work ₹0.00 · Account 1330 (India book) ₹0.00. No seeded bills.

### 2.2 Clearing job work on close-out (ADR-201)
- **R5 Source.** One runner source per (closed order × approved jobber bill that has lines for that order):
  - type `wip-clearance`, id `<orderId>:<billId>`;
  - label "WIP cleared PRD-000005 JB-000001";
  - date = the later of the bill date and the close day (`closeOut.closedAt`, or `writeOff.at`);
  - company = `bill.companyId`.
- **R6 Amount.** The order's share of the bill's booked net is computed as follows:
  - convert the bill net at the bill-date rate exactly as `postJobberBill` does;
  - split it over the bill's orders with `allocateUnits` by line amount;
  - in the INR book, the share = the line total.
- **R7 Accounts.** The debit side depends on how the order closed:
  - closed by close-out: Dr **1300** (co-in) or **1320** (co-sg) / Cr **1330**;
  - written off (§2.3): Dr **5300** / Cr **1330**.
- **R8 Wait, do not refuse.** A clearance is listed only after the bill's own `jobber-bill` journal is posted. Until then it is neither a draft nor an exception, so 1330 never goes negative.
- **R9 No variance account.** All billed job work of a closed order goes to finished goods. Rejected and lost pieces are never billed (E18 D3), so nothing is left over. Leftover material stays at the factory in 1310 (ADR-047, unchanged).
- **Worked (stored data):** PRD-000005 closed by close-out with JB-000001 (690 × ₹6) → "WIP cleared PRD-000005 JB-000001": Dr 1300 4,140.00 / Cr 1330 4,140.00.

### 2.3 Stuck WIP and write-off (ADR-202)
- **R10 Last activity** = the latest of:
  - stage report `on`;
  - job `sentOn`;
  - job receipt `on`;
  - PO issue day;
  - posted receipt `receivedOn` on the order's PO;
  - else the first history day.
  
  Days idle = today − last activity.
- **R11 Stuck** = an open order with days idle ≥ N.
  - N is typed on the page. The default is **30**. It is not stored.
  - Refusal: "Enter the days as a whole number, 1 or more."
- **Worked:**
  - PRD-000001: last activity 11 Dec, 8 days idle.
  - PRD-000002: 11 Dec, 8 days.
  - PRD-000003: 8 Dec (GRN-000018), 11 days.
  - At N = 30, nothing is stuck: "Nothing has been idle for 30 days or more."
  - At N = 10, only PRD-000003 is stuck.
- **R12 Two ways to clear.**
  - **Complete:** the existing close-out on the order detail, unchanged. Capitalisation plus R5 clear the WIP. It needs no reason and no founder.
  - **Write off:** new, founder only (`production.writeOff`). It can be used on any open order, not only stuck ones.
- **R13 Write-off input:** reason, return place, and per ENZI-supplied component a "Back to stock" qty (default 0).
  - At the factory for this order = min(`issuedQty`, on hand at the factory place).
  - Written off = at the factory − back.
- **R14 Refusals (in order):**
  - "Only the founder can write off work in progress."
  - "PRD-000005 is already closed."
  - "Pieces are still out with jobbers on JWC-000002: receive them or close the job short first." (the same sentence as close-out)
  - "Say why the work in progress is written off."
  - "Choose where the materials go back to." (unknown place, or the factory's own place)
  - "<Material> is not a material of this order."
  - "Enter what comes back as a number, zero or more."
  - "Only 100 kg of Single jersey 180 gsm is at the factory for PRD-000005, so 101 kg cannot come back."
- **R15 Effect.** The write-off makes these changes:
  - Ledger movements:
    - per material with back > 0: a transfer-out at the factory place plus a transfer-in `ready` at the return place, refType `production-order`, refId order id;
    - per material with written off > 0: `consumptionOut`, reason "Written off PRD-000005".
  - The order gets `status: closed` and `writeOff {reason, toLocationId, back[], written[], by, at}`.
  - History: "Sujith wrote off PRD-000005: Style dropped."
  - The ledger is written first. A ledger refusal writes nothing.
- **R16 Posting.** One runner source per written-off order:
  - type `wip-write-off`, id order id, label "WIP write-off PRD-000005";
  - its consumption rows are valued with `cogs` on the movement day;
  - Dr **5300** / Cr **1310** (owner's book).
  - The generic consumption loop skips the groups of written-off orders, so they never post as capitalisation.
  - Job work of the order is cleared by R5 to 5300.
- **Worked (e2e data):**
  - PRD-000005 on PO-IN-000222. 100 kg jer-ember is issued from Bhiwandi. JB-000001 (₹4,140.00) is approved and posted. JWC-000002 is closed short "Style dropped".
  - The WIP row before the write-off: Material ₹31,200.00 (100 × 312), Job work ₹4,140.00, Total ₹35,340.00, pieces in work 690.
  - Write-off: 40 kg back to Bhiwandi, 60 kg written off.
  - Post new events gives:
    - "WIP cleared PRD-000005 JB-000001": Dr 5300 4,140.00 / Cr 1330 4,140.00.
    - "WIP write-off PRD-000005": Dr 5300 18,720.00 / Cr 1310 18,720.00. This is the exact share of 1,080 kg / ₹3,36,960.00.

### 2.4 Cost sheet to MRP (ADR-203)
- **R17 Inputs.** These sit on the Cost sheet tab. They are not stored:
  - Job work per garment ₹ (default 0);
  - Overhead % (default 10);
  - Landed cost % (default 0);
  - Target margin % on the price before GST (default 75).
- **R18 Formula.** Every step uses round2:
  - base = perGarment + job work;
  - overhead = base × o %;
  - landed = base × l %;
  - full cost = base + overhead + landed;
  - net = full / (1 − m %).
- **R19 GST and price point.**
  - Take the style's HSN rule on today (`ruleOn`).
  - For a band rule, try the low rate first: p = net × (1 + r %), and the MRP = the next price ending in 99 at or above p (in paise: ceil((P + 100) / 10,000) × 100 − 1).
  - If `rateFor(rule, MRP)` ≠ r, redo it with the high rate.
  - A flat rule takes one pass.
  - Then net at MRP = round2(MRP / (1 + r %)), GST in MRP = MRP − net at MRP, and margin = round1((net at MRP − full) / net at MRP × 100).
  - "Margin at current MRP" uses the same formula on `style.mrp`.
- **R20 Problems.** These show as text, not as an `alert` role. No MRP is shown when any of them applies:
  - "No suggested MRP until every material has a rate." (any cost-sheet flag)
  - "Pace Tee has no HSN code, so GST cannot be worked out."
  - the `ruleOn` sentence;
  - "Enter overhead as a percent, 0 to 100." / "Enter landed cost as a percent, 0 to 100."
  - "Enter a margin of 0 to 99 percent."
  - "Enter job work in rupees, zero or more."
- **R21** The suggestion never changes the style's MRP. The founder edits the style if they agree.
- **Worked (seed, Pace Tee v1, Ember, HSN 6109, current MRP ₹2,499):**
  - Defaults:
    - base 253.56;
    - overhead 25.36;
    - full cost **₹278.92**;
    - net 1,115.68;
    - × 1.05 = 1,171.46, so the suggested MRP is **₹1,199**;
    - GST 5 % in MRP **₹57.10** (net ₹1,141.90);
    - margin **75.6 %**.
    - Current MRP ₹2,499: net ₹2,380.00, margin **88.3 %**.
  - Job work ₹6:
    - base 259.56, overhead 25.96, full 285.52;
    - net 1,142.08;
    - 1,199.18, so the MRP is **₹1,299**;
    - GST ₹61.86, margin 76.9 %.
  - Band crossing (stored data):
    - full 700, margin 75: net 2,800;
    - 5 % pass: 2,940 → 2,999, but 2,999 / 1.05 > 2,500, so the rate is 18 %;
    - 18 % pass: 3,304 → **₹3,399**, GST 18 % ₹518.49, margin 75.7 %.

### 2.5 Sample run actual vs plan (ADR-204)
- Cut from E19 (YAGNI). The WIP card already shows material and job work per order, and the cost sheet shows the plan.
- A per-garment comparison needs the finished-goods cost to include fabric and job work. Today the average uses only the factory PO rate: capitalisation and the R5 clearance are not cost events (see FQ10).

## 3. Data, keys, seeds, migration

| Key / file | Change |
|---|---|
| `enzi:v1:production-orders` (v1) | + optional `writeOff {reason, toLocationId, back: {materialId, qty}[], written: {materialId, qty}[], by, at}` in `order.ts`. No version bump. Status values are unchanged (a written-off order is `closed`). |
| `packages/domain/src/access.ts` | + `production.writeOff`, area making, label "Write off work in progress", description "Close a stopped production order as a loss, with a reason; materials can come back to stock.", roles `["founder"]`. |
| Chart / accounts seed | **No change** (39 system, 47 seeded). |
| Seeds | **No change.** No seeded write-off and no seeded bill, so the seed's pending postings are unchanged. |
| Journals | New source types `wip-clearance`, `wip-write-off` (runner only). |

**Migration:** none.

**Gotchas:**
- Materials with no posted receipt in the India book (labels, try-charcoal) show "No cost yet". A write-off of them refuses in the runner with the existing `No cost for … on …` sentence, listed as an exception. This is the same as capitalisation today.
- Days idle use the device date, so tests inject `today`. The e2e does not depend on the date.

## 4. Screens (labels and ids)

### 4.1 Making › Work in progress (`/making/wip`, E19.3)
- Nav "Work in progress" right after "Job work". Making roles only.
- PageHeader: eyebrow "Making", title **"Work in progress"**, subtitle **"What is at the factories, at cost, and what has stopped moving."**
- Controls:
  - "Stuck after (days)" `wip-days` (default 30; the R11 sentence as a FieldError);
  - Select "Show" `wip-show`: "Every open order" / "Stuck only".
- Facts:
  - "Material at factories";
  - "Job work";
  - "Total";
  - "Account 1330 (India book)";
  - when the job-work fact ≠ the 1330 balance, the line "The books differ until Money posts new events."
- DataTable `aria-label="Work in progress"`. Columns:
  - Order (link to the detail);
  - Style (style · colour);
  - Factory;
  - At stage;
  - Pieces in work;
  - Material;
  - Job work;
  - Total;
  - Last activity;
  - Days idle (with a "Stuck" StatusPill when ≥ N);
  - for `production.writeOff` only, a row button "Write off PRD-000001".
- Under the table, one line per unvalued order: "No cost yet: Woven main label (PRD-000001)."
- Empty states:
  - "No production order is in progress.";
  - "Nothing has been idle for 30 days or more." (Stuck only).
- **Write-off dialog** "Write off PRD-000005":
  - per component the line "Single jersey 180 gsm at the factory: 100 kg", with input "Back to stock (kg)" `wo-back-<materialId>` (default 0) and the live text "Written off: 100 kg";
  - "Back to" Select `wo-place` (ENZI places; default the PO's Deliver-to);
  - "Why is it written off?" `wo-reason`;
  - buttons "Write off" and "Cancel".
  - Toast: "PRD-000005 is written off. Post it from Money › Overview."
  - Refusals show as a FieldError, and nothing is saved. A double click saves once.

### 4.2 Production order detail: "Work in progress" card (E19.5)
- A section `aria-label="Work in progress"`, h2 "Work in progress", placed after the Stage board.
- Facts: Material, Job work, Total, Pieces in work.
- DataTable caption "Work in progress by stage". Columns: Stage, In, Good, Rejected, In the stage, Waiting, Job work.
- An unvalued material shows the same "No cost yet: …" line.
- When the order is closed: "Closed: nothing is in progress."
- When it is written off: "Written off by Sujith on 19 Dec 2026: Style dropped."
- It adds no `alert` role.

### 4.3 Tech pack › Cost sheet: "Price" block (E19.4)
- It sits below the existing facts. The existing table and facts are unchanged.
- Inputs:
  - "Job work per garment (₹)" `cs-jobwork`;
  - "Overhead %" `cs-overhead`;
  - "Landed cost %" `cs-landed`;
  - "Target margin %" `cs-margin`.
- Facts:
  - "Full cost";
  - "Suggested MRP";
  - "GST in MRP" (for example "5% · ₹57.10");
  - "Margin at suggested MRP";
  - "Margin at current MRP".
- R20 sentences show as plain muted text (**not** `role="alert"`; `cost-sheet.edge.test.tsx:199` uses `getByRole("alert")`).

## 5. Draft ADRs (the orchestrator appends them)

- **ADR-200: WIP is a computed report; materials stay in 1310 at the factory place, job work sits in 1330 (E19, 2026-12-19).**
  - Material WIP = issued to the order's job-work PO at the moving average. Job work WIP = approved jobber bill lines.
  - Nothing posts at issue.
  - Posting material to 1330 at issue would mean changing capitalisation to credit 1330 and adding a return posting. It would also break Money › Stock value's GL check (the factory stock would count in both 1310 and 1330).
  - The factory place is the WIP location (V1 RULE-B3-10; ERPNext WIP warehouse).
  - Values are shown for the India book. Other books show "Not valued".
- **ADR-201: Job work leaves 1330 when the order closes (E19, 2026-12-19).**
  - The runner lists one `wip-clearance` source per closed order × approved bill, after the bill's own journal is posted.
  - Closed by close-out: Dr 1300 (co-in) or 1320 (co-sg) / Cr 1330. Written off: Dr 5300 / Cr 1330.
  - There is no variance account. Unpaid rejected or lost pieces leave nothing behind.
  - Clearing on each garment receipt is not done (simpler, and one clearance per bill).
  - It is runner-only. Closed months follow the existing period checks.
- **ADR-202: Stuck WIP is a filter; a write-off is a founder-only close with a reason (E19, 2026-12-19).**
  - Stuck = days since last activity ≥ N (default 30, typed, not stored).
  - Complete = the existing close-out.
  - Write-off is a new action `production.writeOff` (founder):
    - a reason;
    - per material, back to stock (a transfer pair) or written off (`consumption`);
    - the order becomes `closed` with `writeOff`.
  - The runner posts `wip-write-off` Dr 5300 / Cr 1310 instead of capitalisation. No new account: 5300 Stock shrinkage (ADR-106).
  - Single step: the founder records it and is the approver. There is no request/approve flow.
  - The job-work PO is not touched.
- **ADR-203: Cost sheet suggests an MRP; it never sets one (E19, 2026-12-19).**
  - Full cost = cost per garment + job work + overhead % + landed %, all on the same base.
  - Net price = full ÷ (1 − target margin).
  - GST comes from the style's HSN rule, trying the low band first.
  - Round up to the next price ending in 99.
  - Defaults are 10 % overhead, 0 % landed, 75 % margin, job work 0. The inputs are not stored.
  - The founder changes the style MRP by hand.
- **ADR-204: Sample run actual vs plan is cut from E19 (E19, 2026-12-19).**
  - YAGNI. It also depends on the finished-goods average including fabric and job work, which is not the case today (capitalisation and clearance are not cost events). That gap is recorded here and left for a later story (FQ10).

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

### E19.1 Domain: WIP figures, stuck filter, write-off (L)
- **Files:**
  - `packages/domain/src/production/wip.ts` (new)
  - `packages/domain/src/production/write-off.ts` (new)
  - `packages/domain/src/production/order.ts:50-83` (+ `writeOff` optional)
  - `packages/domain/src/access.ts:98` (+ `production.writeOff` after `production.manage`)
  - own tests `wip.test.ts`, `write-off.test.ts`
- **AC:**
  1. `wipOf({order, po, receivedQty, bills, averages, today})` → `{materials: {materialId, qty, valueMinor | null}[], materialMinor, labourMinor, totalMinor, unvalued, piecesInWork, stages: {name, label, in, good, rejected, inStage, waiting, labourMinor}[], atStage, lastActivity, daysIdle}` per R1-R3 and R10. Only `approved` bills count.
  2. `stuckOrders(rows, days)` returns rows with daysIdle ≥ days, most idle first. `idleDaysProblem(text)` returns the R11 sentence.
  3. `writeOffOrder(order, input, c)` returns a Result `{movements, patch: {status, writeOff, history}}` with the R14 sentences, the R15 movements and the history text.
  4. The §2.1 seed figures hold for PRD-000001-3 (with `today` = 2026-12-19). The §2.3 write-off example gives 2 transfer rows plus 1 consumption row of 60.
  5. `order(.edge)`, `close-out(.edge)`, `stage-jobs(.edge)` and `material-need(.edge)` pass unedited.
  6. Edge cases:
     - closed order;
     - jobs out;
     - blank reason;
     - back = at factory (nothing written off, so no consumption row);
     - back 0;
     - back > at factory;
     - a negative or non-number back;
     - return place = the factory place;
     - on hand < issued (min wins);
     - an order with no reports ("Not started");
     - no average (unvalued, total unaffected);
     - a recorded (not approved) bill is ignored;
     - −0 never shown.
- **Verify:** `cd packages/domain && npx vitest run src/production src/access` + dstd. This story changes shared domain code (`access.ts`), so the whole suite runs once (ADR-075 add. 1).
- **Deps:** none. Spec change §7.1 lands with it. **First tool:** lines given.

### E19.2 Posting: clear 1330 on close, post write-offs to 5300 (M)
- **Files:**
  - `packages/domain/src/finance/post-wip.ts` (new: `postWipClearance`, `postWipWriteOff`)
  - `packages/domain/src/finance/post-stock.ts:72` (export `postGroups`, no behaviour change)
  - `apps/web/src/modules/money/posting.ts`:
    - `:60-86` (+ `productionOrders?`);
    - `:110-111` (`sourceHref` for the two types → `/making/wip`);
    - after `:197` (clearance loop, R5-R8);
    - `:262-281` (skip written-off orders' consumption groups and add `wip-write-off` sources, R16);
    - `:364-376` (load production orders)
  - own tests `post-wip.test.ts`, `posting-wip.test.tsx`
- **AC:**
  1. `postWipClearance({rates, books, bill, order})` gives R6/R7 drafts. The INR worked example is 4,140.00. SG book: the shares over two orders add up exactly to the bill's 1330 debit.
  2. `postWipWriteOff(rows, events, order)` gives Dr 5300 / Cr 1310 at `cogs`. The worked example is 18,720.00.
  3. The runner rules:
     - it lists a clearance only after `jobber-bill:<id>` is posted;
     - it posts each source once (idempotent keys);
     - a closed period gives the existing exception;
     - a written-off order's consumption never appears as "Capitalisation".
  4. With the seed, the pending list is unchanged. `posting(.edge)`, `posting-jobber-bills.edge`, `posting-shrinkage(.edge)`, `post-stock` and `post-buying` tests pass unedited.
  5. Edge cases:
     - a bill with lines for two orders, one closed (only that one clears);
     - a bill approved after the close (it clears, dated on the bill);
     - an unapproved bill;
     - a missing INR→SGD rate gives the existing refusal;
     - an order closed by close-out debits 1300, and a co-sg one debits 1320;
     - a write-off with everything returned posts no `wip-write-off` but still clears job work to 5300;
     - a material with no cost gives the `No cost for …` exception.
- **Verify:** `cd packages/domain && npx vitest run src/finance && cd ../../apps/web && npx vitest run src/modules/money` + dstd + std. This story changes shared posting code, so the whole suite runs once.
- **Deps:** E19.1 merged (`writeOff` type). **Overlap:** `posting.ts` (Track B). Rebase on main right before merging.

### E19.3 Making › Work in progress page and the write-off dialog (L)
- **Files:**
  - `apps/web/src/modules/making/wip/data.ts` (new: `useWip`, which loads orders, POs, receipts, approved bills, journals and the `ValuationInputs` of `money/landed-costs/data.ts`; also `writeOff`, queued, ledger first then the order, as `production-orders/data.ts:180-220`)
  - `apps/web/src/modules/making/wip/wip-page.tsx` (new)
  - `apps/web/src/modules/making/wip/write-off-dialog.tsx` (new)
  - thin route `apps/web/app/(console)/making/wip/page.tsx`
  - `apps/web/src/shell/nav.ts:119` (Making: "Work in progress" after "Job work")
  - own test `wip-page.test.tsx`
- **AC:**
  1. §4.1 labels, ids, toast and refusals.
  2. The seed shows the §2.1 rows and totals, with "No cost yet: Woven main label (PRD-000001)." and Account 1330 ₹0.00.
  3. N = 10 with "Stuck only" lists only PRD-000003 (injected today).
  4. Without `production.writeOff` (sourcing) there is no Write-off button.
  5. A write-off on stored data appends the R15 movements, closes the order, and the row disappears.
  6. Edge cases:
     - an N of 0 or "abc" is refused;
     - the empty states;
     - a double click writes once;
     - a ledger refusal (not enough at the factory) writes nothing to the order;
     - Back > at factory is refused;
     - the "books differ" line appears when an approved bill is not posted.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/wip src/shell src/modules/making/production-orders` + std. The menu changes, so the whole suite runs once.
- **Deps:** E19.1 merged. **Merges only after E19.2 is merged** (before that, a write-off's consumption would post as capitalisation). Spec change §7.2 lands with it. **Overlap:** `nav.ts` (Track I).

### E19.4 Cost sheet to suggested MRP (M)
- **Files:**
  - `packages/domain/src/production/costing.ts` (+ `PRICE_DEFAULTS`, `suggestMrp({perGarment, jobWork, overheadPct, landedPct, marginPct, rule, styleMrp})` after `:102`)
  - `apps/web/src/modules/making/tech-packs/cost-sheet.tsx:79-84` (Price block below the facts; HSN record via the existing tax-master hook)
  - own tests `costing-mrp.test.ts`, `cost-sheet-mrp.test.tsx`
- **AC:**
  1. `suggestMrp` follows R18-R20 and returns `{fullCost, mrp, gstPct, gstInMrp, netAtMrp, marginPct, currentMarginPct} | {problem}`.
  2. The §2.4 worked examples hold: 1,199 / 57.10 / 75.6 / 88.3; job work 6 gives 1,299; the band crossing gives 3,399 at 18 %.
  3. The UI shows §4.3 with the defaults. Changing an input recomputes. A material without a rate shows the R20 sentence and no MRP.
  4. `costing(.edge)`, `cost-sheet(.edge)` and `making-tech-packs` e2e pass unedited. The new block adds no `role="alert"`.
  5. Edge cases:
     - margin 0 (MRP covers cost + GST only);
     - margin 99;
     - margin 100 refused;
     - overhead 101 refused;
     - a negative job work refused;
     - a price exactly at x99 stays;
     - p = 50 gives 99;
     - a flat 5 % rule;
     - HSN missing;
     - HSN with no rate on today;
     - style MRP 0 gives "Not set" for the current margin;
     - a float edge such as 1,199.00 exactly.
- **Verify:** `cd packages/domain && npx vitest run src/production/costing && cd ../../apps/web && npx vitest run src/modules/making/tech-packs` + dstd + std.
- **Deps:** none.

### E19.5 Order detail WIP card and the epic e2e (M)
- **Files:**
  - `apps/web/src/modules/making/production-orders/wip-card.tsx` (new; reads `wipOf` and `useWip` from E19.3's `making/wip/data.ts`, read-only)
  - `apps/web/src/modules/making/production-orders/detail.tsx` (mount after the Stage board)
  - `apps/web/e2e/e19-wip-cost-sheet.spec.ts` (new)
  - own test `wip-card.test.tsx`
- **AC:**
  1. §4.2. PRD-000001 shows the §2.1 stage rows, Material ₹18,720.00, pieces in work 482. Closed and written-off orders show their sentence.
  2. `detail(.edge)`, `stage-board(.edge)`, `order-stages-ui(.edge)` and `close-out(.edge)` pass unedited.
  3. **e2e (one spec, happy path):**
     1. The founder (Sujith) opens Pace Tee v1 › Cost sheet › Ember and sees Suggested MRP ₹1,199, GST "5% · ₹57.10", margin 75.6 %. Job work 6 gives ₹1,299.
     2. A sourcing user plans PRD-000005 on PO-IN-000222 and runs the E17/E18 steps (cut, send 700 to Threadline @ 6 and 490 to Kavya @ 6.50, receive 690/8, close short). They issue 100 kg jer-ember from Bhiwandi on PO-IN-000222.
     3. A finance user records and approves JB-000001, then runs Post new events.
     4. Making › Work in progress shows PRD-000005 with Material ₹31,200.00, Job work ₹4,140.00, Account 1330 ₹4,140.00.
     5. The founder tries Write off PRD-000005 and gets the JWC-000002 sentence. They close JWC-000002 short ("Style dropped"), then write off: 40 kg back to Bhiwandi, reason "Style dropped". The toast shows.
     6. Post new events shows Dr 5300 4,140.00 / Cr 1330 and Dr 5300 18,720.00 / Cr 1310.
  4. **e2e key refusals:**
     - the sourcing user sees no "Write off" button;
     - a blank reason is refused.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders src/modules/making/wip` + std, then `pnpm build && nice -n 19 pnpm e2e e2e/e19-wip-cost-sheet.spec.ts e2e/e17-e18-production.spec.ts e2e/making-production.spec.ts e2e/making-tech-packs.spec.ts e2e/money-posting.spec.ts --workers=1`, then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E19.2, E19.3 and E19.4 merged.

### 6.1 Waves and balance (S=1, M=2, L=3)

The work allows 2 parallel writers. A third developer would idle in waves 2-3.

| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E19.1 (L) | E19.4 (M) | E19.1 merged |
| 2 | E19.3 (L), merge waits for E19.2 | E19.2 (M) | E19.2 merged, then E19.3 merged |
| 3 | - | E19.5 (M) + e2e + publish | epic gate, founder approval |

**Points:** A 6 · B 6 (12).
- With 3 developers: A = E19.1, E19.3 (6); B = E19.2 (2); C = E19.4, E19.5 (4).
- E19.5 reads A's `making/wip/data.ts` and never edits it (soft dependency). It goes to B for balance and starts only after E19.3 is green.

**File ownership** (no file in two queues):
- **A:** `production/wip.ts`, `production/write-off.ts`, `production/order.ts`, `access.ts`, `making/wip/*`, the `making/wip` route, `shell/nav.ts`.
- **B:** `production/costing.ts`, `tech-packs/cost-sheet.tsx`, `finance/post-wip.ts`, `finance/post-stock.ts`, `money/posting.ts`, `production-orders/wip-card.tsx`, `production-orders/detail.tsx`, `e2e/e19-wip-cost-sheet.spec.ts`.

### 6.2 Overlaps with running tracks
| Shared file | E19 story | Track | Handling |
|---|---|---|---|
| `apps/web/src/modules/money/posting.ts` | E19.2 | **Track B** (E13, E28, E21: payables / posting) | Additive edits only: one optional field, one new loop after the jobber-bill loop, a skip in the stock loop, one extra list in `loadPostingData`. Rebase right before merging and re-run `src/modules/money`. |
| `packages/domain/src/finance/post-buying.ts` | **not touched** | Track B | Deliberate: the new code lives in `post-wip.ts`, which copies the rate and allocation steps of `postJobberBill`. |
| `apps/web/src/shell/nav.ts` | E19.3 | Track I (E6 may add Stock/handheld entries) | One line in the Making block. Rebase before merging. |
| `packages/domain/src/access.ts` | E19.1 | Track I (E6 may add label permissions) | One action line in the making block. Rebase before merging. |
| `apps/web/e2e/making.ts` helpers | E19.5 (read; extend only if needed) | none | |

## 7. Spec changes (for the test writer; developers do not edit these)

**With E19.1** (new making permission):
1. `packages/domain/src/access-making.edge.test.ts:13`: the KEYS map gains `"production.writeOff": ["founder"]`. At `:30`, "the making area holds exactly these six actions" becomes "seven".
   - Check: `access.test.ts`, `access.edge.test.ts` and `procurement/access-roles.edge.test.ts` for any founder-only list pin. Report any pin as a new §7 item; do not weaken it.
   - `settings.edge.test.tsx:252` uses `ACTIONS.length` and stays green.

**With E19.3** (Making menu):

2. `apps/web/src/shell/making-access.edge.test.tsx:36-42`: CHILDREN gains `["Work in progress", "/making/wip"]` right after "Job work". At `:64`, "exactly the five" becomes "six". The header comment at `:1` changes to match.
   - Check: `nav.test.ts` and the e2e `making-overview`, `roles` and `reports-search` for Making link counts.

- **No chart pins move** (no new account): 39 / 47 are unchanged.
- **Must stay green unedited:**
  - `post-stock` tests (capitalisation), `post-buying(.edge)`, `posting(.edge)`, `posting-jobber-bills.edge`, `posting-shrinkage(.edge)`, `posting-store(.edge)`;
  - `close-out(.edge)`, `close-out-explode(.edge)`, `stage-jobs(.edge)`, `material-need(.edge)`, `order(.edge)`;
  - `costing(.edge)`, `cost-sheet(.edge)`, `detail(.edge)`, `stage-board(.edge)`;
  - Money › Stock value tests;
  - e2e `e17-e18-production`, `making-production`, `making-tech-packs`, `money-posting`.

## 8. Founder questions (none blocking; the labelled demo defaults apply)

| # | Question | Demo default |
|---|---|---|
| FQ1 | Should material sent to a factory be posted to the WIP account at issue, or stay in raw-material stock at the factory until close-out? | **D1:** it stays in 1310 at the factory. WIP is a report. Only job work sits in 1330. |
| FQ2 | When does job work leave the WIP account, and where does any difference go? | **D2:** at close-out, all of it goes to finished goods (1300). There is no variance account. |
| FQ3 | After how many idle days is an order "stuck"? | **D3:** 30, typed on the page and not stored. |
| FQ4 | Who approves a write-off, and in how many steps? | **D4:** only the founder, in one step (the founder records it and is the approver). |
| FQ5 | Which account takes written-off WIP? | **D5:** 5300 Stock shrinkage. No new account. |
| FQ6 | On a write-off, what happens to materials still at the factory? | **D6:** the founder types what comes back to stock (default 0). The rest is written off. |
| FQ7 | Pricing inputs: overhead, landed cost, margin basis, price point? | **D7:** overhead 10 %, landed 0 %, target margin 75 % on the price before GST, rounded up to the next price ending in 99. Not stored, and it never changes the style's MRP. |
| FQ8 | Should job work on the cost sheet be pre-filled from past jobber rates? | **D8:** no. It is typed per garment, default 0. |
| FQ9 | Do you need "sample run actual vs plan" now? | **D9:** cut from E19. |
| FQ10 | Today the finished-goods average cost uses only the factory's making price, not fabric or job work. Fix it in a later story? | **D10:** recorded (ADR-204) and not in E19. |
| FQ11 | Who sees the WIP page? | **D11:** the Making roles. Finance sees 1330 in Money. |

## 9. Retrospective
(placeholder; filled after the epic gate and founder approval)
