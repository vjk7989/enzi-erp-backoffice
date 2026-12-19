# Epic E4: Fabric rolls (roll, dye lot and shade on receipt, roll-by-roll quality check, issue to the factory by roll); batch, serial and expiry cut

Status: inception done (2026-12-19). **Awaiting founder approval.** Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track I, second epic, ADR range 130-159 (`docs/tracks/track-I-inventory.md:5,12`).
Initiative row: `docs/bmad/initiative-back-office.md:61` (size **M** = 4-6 stories, depends on E1). This plan has **4 stories and 9 points**, so it stays inside M. We stay inside M because three of the five things in the epic title are cut for an athleisure brand: serial numbers, expiry, and garment batches (§2.4, FQ1-FQ3).
Founder answers that apply:
- Own website and own stores only (`initiative-back-office.md` §5). No marketplace lot labels are needed.
- Q7: no new library. E4 adds no dependency and no `@enzi/ui` component.
- ADR-075 is binding. Screens come first: a list, a detail page and two form blocks. The only domain rules are the ones that keep fabric stock right: rolls add up to what was received, a roll that has not passed inspection cannot leave, and a roll cannot give more than it has left.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Track I brief (`docs/tracks/track-I-inventory.md:12`) | E4 = batch, serial, expiry, fabric roll / lot / shade. V1 rules BR-B3-03 (unreleased rolls) and BR-B3-08 (batch-to-roll trace; out of scope before, so ask the founder). Keep stock-ledger changes small and additive (E28 and E21 also touch movements). |
| Plan row S6C.5 (`docs/plan.md:993`) | "Tracking none / batch / serial, expiry on or off, lot master, serials count = qty, FEFO, refuse expired lots, serial history, expiry report." It was written for a generic retailer. For athleisure apparel, every part except "lot master" is N/R (ruling a). |
| Gap matrix (`docs/benchmark/census/ginesys/gap-matrix.md:72,77,178,224`) | P8 "Expiry on item" goes to E4. P13 "Unique barcode per quantity (serials)" is PLANNED. X14 "Roll / lot / shade on fabric receipt" is PLANNED. The E4 row reads "roll + shade on fabric receipt, shade-grouped issue to factory". |
| Procurement research (`research-procurement.md:81,201`) | Musts #14: roll / lot / shade numbers on the fabric receipt. "Shade groups suggested when issuing to the factory, so one garment lot is one shade." |
| Ginesys (`notes-video1.md:173`; `notes-video2-part2.md:33`; `notes-video2-part3.md:42,86`) | The item form has an "Expiry Date" field. Reports take a "Show Batch/Serial" parameter. On the WIP issue, raw material carries a "Batch/Serial No." (NET00001, LCR00001) with an "Order Mode / FIFO Mode" button. So the Ginesys capability is **raw-material batches picked at the issue**. We keep that capability, and keep it only for fabric. |
| ENZI-ERP-V1 (B1 FRD RULE-B1-23 and B1 TRD `fabric_lot`/`fabric_roll`; B3 FRD RULE-B3-06/07/08/16; C1 FRD RULE-C1-28/31) | The packing list gives fabric as "lots with rolls (roll length, width, weight, shade, supplier roll ref)". A roll belongs to a lot (dye lot). Allocation and issue pick **released** rolls; a held roll gets `STOCK_QC_NOT_RELEASED`. Issue, consumption, waste and return are posted per roll. Genealogy (roll → production batch, many-to-many, proportional attribution) is written at output. We take: roll belongs to a dye lot; shade is on the roll; only released rolls are issued; the issue is posted per roll. We do not take allocation, per-roll consumption, waste or return, genealogy, width, weight or GSM per roll. |
| V1 review (`docs/benchmark/census/enzi-erp-v1-review.md:22-23`) | It records "Unreleased rolls cannot be allocated (BR-B3-03): our issue moves only ready stock". **That claim is false for fabric today.** `receiptMovements` posts fabric straight to `ready` (`packages/domain/src/stock/receipt-stock.ts:21,36-39,60`), so fabric never waits for inspection. E4 makes BR-B3-03 true for roll-tracked fabric. |
| E1/E16 | Materials have kinds fabric, trim, packaging, garment and semi-finished (`masters.ts:171`). Seed fabrics are counted in kg (knits) or m (wovens, `mPerRoll` 50/60). |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) Scope cut for athleisure (FQ1-FQ3).**
  - Serial numbers per piece: N/R. One barcode per SKU is enough for apparel; GTINs are E6.
  - Expiry: N/R. Garments, knit and woven fabric have no shelf life. FEFO and the expiry report go with it.
  - Garment production batches and batch-to-roll genealogy (BR-B3-08): not built. Instead the trace stays at **order level**: a roll shows the work orders it was issued to, and a work order shows the rolls it got.
  - "Lot" means the fabric **dye lot**, and "shade" is the shade group on the roll.
- **(b) A roll is a ledger lot.** The ledger already has an unused `lotId` dimension. It is in the balance key and is carried by bin moves, picks, transfers and customs (`ledger.ts:41,84,91`). A roll's code is its `lotId`. E4 changes no ledger schema and adds no new stock state. Roll attributes (quantity, dye lot, shade) live on the receipt line that brought the roll. E4 adds no new store.
- **(c) Rolls are optional on a fabric line (FQ4).** A fabric line without rolls posts `ready`, with no lot, exactly as today. So no existing receipt, seed or test changes. A fabric line with rolls posts one `awaiting-inspection` movement per roll.
- **(d) The roll's identity ends at the factory.** On issue, the roll leaves the warehouse with its `lotId` and arrives at the factory **without** one. The issue record keeps the roll code. So the close-out consumption (`production/close-out.ts:104-115`, material-level and unbinned) and the factory balances work unchanged.
- **(e) Cross-area edits (tell the owners in their inboxes):**
  - Track B (buying): `procurement/receipt.ts`, `procurement/work-order.ts`, `procurement/purchase-order.ts:84-90`, `buying/receipts/*`, `buying/purchase-orders/*`. Each change is optional and additive.
  - Warehouse: `warehouse/tasks/build.ts:53-56`.
  - Shell: `shell/nav.ts:86`.

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Ledger lot dimension | `packages/domain/src/stock/ledger.ts:41` (`lotId` nullish), `:84` (balance key), `:91` (filter), `:110`; guard `validateMovementBatch` `:272-297` (per key, lot included) | No writer sets `lotId` today. All seeds are lot-free. |
| Lot carried through | `bin-move.ts:9,44`, `warehouse/pick.ts:29-60`, `warehouse/putaway.ts:26-38`, `stock/transfer.ts:138-194`, `sales/shipment.ts:94-106`, `receipt-stock.ts:170` (customs) | Already lot-aware. E4 does not touch them. |
| Lot shown | `apps/web/src/modules/stock/sku/sku-detail.tsx:228` ("Lot" column), `warehouse/putaway/putaway.tsx:56` | Putaway and bins are garment-only (`warehouse/putaway/data.ts:27-28`). **Fabric is never binned**, so a roll is always unbinned. |
| Receipt line | `packages/domain/src/procurement/receipt.ts:32-45` (`ReceiptLineSchema`: uom m/kg/roll/pcs, qty, qc, sizes, shipped, damaged) | No roll fields. `receiptProblems` `:84-114` checks the garment sizes. |
| Receipt → ledger | `packages/domain/src/stock/receipt-stock.ts:23-62` (`receiptMovements`) | Garments post `awaiting-inspection` per SKU. **Fabric, trim and packaging post `ready` per material** (`:36-39,60`), so there is no QC on fabric. |
| QC release | `receipt-stock.ts:73-108` (`RELEASE_TARGETS`, `releaseStock`: "Release whole pieces.") | Whole pieces only. It cannot release 40.5 kg. Permission `stock.release` (qc, founder). |
| Receipt line QC from stock | `receipt-stock.ts:115-123` (`lineQcFromStock`), `receiptStock` `:66-67` | Reused as is for roll lines, with `[materialId]` as the SKU list. |
| Inspection queue | `apps/web/src/modules/stock/inspection/inspection-queue.tsx:63-73` (rows = every awaiting/held row of a posted receipt), `inspection/data.ts:55-87` (`useRelease`, garment bins) | Garments only by intent ("Pieces" column, whole-piece input). Roll rows would show up here once rolls post, so they must be filtered out. |
| Receipt screens | `buying/receipts/receipt-form.tsx:119-400` (`FormBody`; per-line checks `:236-245`; line fields `:300-360`, ids `rc-qty-i`, `rc-shipped-i`, `rc-damaged-i`, `rc-size-i-z`), `receipt-detail.tsx:83-190` (lines table, QC buttons for garment lines only), `receipts/data.ts:51-76` (`postNow` → `receiptMovements`) | Posting needs no change once `receiptMovements` handles rolls. |
| Handheld receive | `receipts/data.ts:98-148` (`useReceiveGoods`) | No rolls. Unchanged (fabric without rolls). |
| Issue to a job worker | `packages/domain/src/procurement/work-order.ts:25-45` (`issueMovements`: transfer-out ready unbinned + transfer-in ready at the factory), `:56-70` (`issueMaterials`, 5% over-issue `:6,18,66`); `MaterialIssueSchema` `purchase-order.ts:84-90` | Material level, no lot. |
| Issue UI | `buying/purchase-orders/work-order-panel.tsx:14-47` (components and issues), `:49-110` (`IssueMaterialsDialog`, inputs `issue-<materialId>`, "From" `issue-from`, note `issue-note`); `purchase-orders/data.ts:27-53` (`issueToFactory`); `po-detail.tsx:231,755` | |
| Consumption at close-out | `packages/domain/src/production/close-out.ts:104-115` (`consumptionOut`, material level at the factory) | Unchanged because of ruling (d). |
| Warehouse tasks | `apps/web/src/modules/warehouse/tasks/build.ts:53-56` ("Stock awaiting inspection", sums qty as "pieces") | Roll kilos would count as pieces, so they must be filtered out. |
| Stock nav | `apps/web/src/shell/nav.ts:70-88` (11 children) | E4 adds "Fabric rolls". |
| Seeds | `seed/materials.json` (30 fabrics: knits in kg, wovens in m); `seed/buying/receipts.json` (fabric lines, no rolls; posted fabric receipts have **no** ledger movements); `seed/stock/material-movements.json` (`mat-jer-ember` 500 opening at `loc-bhiwandi`) | E4 adds no seed (§3.2). |
| UI parts | `@enzi/ui`: `DataTable` with `selection`, `Checkbox`, `FilterChips`, `StatusPill`, `PageHeader`, `EmptyState`, `Field`/`FieldHint`, `Dialog` | E4 adds no ui component. |
| Not related | `production/inspection.ts:61-97` ("lot size" = AQL lot), `sales/loyalty.ts:25-54` (point lots), `finance/liabilities.ts:33` (point expiry) | Same words, but these are not stock lots. Leave them alone. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

Input is trimmed before every check. `*Problem` functions return the **first** failing sentence, or `null`. Quantities print with `toLocaleString("en-IN")`, followed by the line's unit (`m` or `kg`).

- **R1 Rolls on a fabric receipt line** (`rollsProblem(line)`, called from `receiptProblems` for each line that has `rolls`, in this order):
  - The UI offers rolls only on fabric lines. A line counted in `roll` or `pcs` gets **"Count this line in m or kg to record its rolls."**
  - Quantity not above 0, or more than 3 decimals: **"Enter a quantity above 0 for roll 2, with at most 3 decimals."** The sentence is `"...for roll <n>, ..."`, where n is the roll's 1-based place on the line.
  - Blank dye lot: **"Enter the dye lot of roll 2."** More than 20 characters: **"Use 20 characters or fewer for the dye lot of roll 2."**
  - Shade more than 10 characters: **"Use 10 characters or fewer for the shade of roll 2."** The shade is optional.
  - The sum (round3) is not the line quantity: **"The rolls add up to 250 m, not the 300 m received."** The sentence is `"The rolls add up to <sum> <uom>, not the <qty> <uom> received."`
  - An empty `rolls` array counts as "no rolls".
- **R2 Roll codes and posting.**
  - Roll code = `<receipt number>-<n>`, where n is 2-digit zero-padded (3 digits from 100 on). n counts the receipt's rolls in line order, then roll order. Example: line 1 has rolls 01-03 and line 2 has rolls 04-05. Codes are fixed once the receipt is posted.
  - `receiptMovements` posts, for a **fabric** line with rolls, one `receipt` movement per roll:
    - `skuId` = materialId, `lotId` = roll code, state `awaiting-inspection`, unbinned, owner = the PO company, `refType "receipt"`, `refId` = the receipt id.
  - Fabric lines without rolls, trims, packaging and garments post exactly as today.
  - Worked example: PO-IN-000218 line 1 is Ember jersey (FAB-JER-EMB), 800 m ordered. A receipt GRN-000020 receives 300 m at Bhiwandi with rolls 100 m DL-118 A, 100 m DL-118 A and 100 m DL-121 B. That writes 3 movements of +100 `awaiting-inspection` with lots GRN-000020-01/02/03. The PO's received quantity becomes 300 (existing logic).
  - Refusals on the same line: rolls of 100 + 100 + 50 give the R1 sum sentence. A roll of 40.0005 gives the R1 quantity sentence.
- **R3 Roll quality check (BR-B3-03)** (`rollDecision`). It always decides the **whole roll**, meaning its full balance in its current state at its place.
  - Targets follow `RELEASE_TARGETS` (`receipt-stock.ts:76-79`):
    - waiting → ready (Pass), held (Hold) or rejected (Reject);
    - held → ready or rejected.
  - Without `stock.release`: **"Only quality control or the founder can pass, hold or reject a roll."**
  - No stock left at its place: **"Roll GRN-000020-01 has no stock left."**
  - A state the decision cannot come from: **"Roll GRN-000020-01 is ready, so it cannot be passed."** The sentence is `"Roll <code> is <state>, so it cannot be <verb>."`
    - States: waiting for inspection, ready, on hold, rejected.
    - Verbs: passed, put on hold, rejected.
  - The movements are one `stateChange` pair, carrying `lotId`, `refType "receipt"` and `refId` = the receipt id. The roll line's `qc` is then re-read with `lineQcFromStock(receiptStock(...), [materialId])`.
  - Bulk decisions on ticked rolls are all-or-none: the first refusal is shown and nothing is written.
  - Toasts: **"2 rolls passed."**, **"1 roll put on hold."**, **"1 roll rejected."**
  - Worked example: pass 01 and 03, then hold 02. The receipt line reads "Held". Then pass 02, and the line reads "Passed". Passing 01 again gives "Roll GRN-000020-01 is ready, so it cannot be passed."
- **R4 Issue by roll** (`rollIssueProblem`, then `issueMovements` with `lotId`).
  - Only `ready` rolls at the "From" place are offered. A roll that is waiting, on hold or rejected is refused with **"Roll GRN-000020-02 is on hold, so it cannot be issued."** The sentence is `"Roll <code> is <state>, so it cannot be issued."`
  - Quantity above what is left: **"Roll GRN-000020-03 has 30 m left; issue at most that."** A roll with nothing left gets the R3 "no stock left" sentence.
  - A partial roll is fine. What is left stays at the warehouse as that roll.
  - The existing 5% over-issue rule (`work-order.ts:6,66`) counts roll and loose quantities together. Its sentence is unchanged.
  - Movements per roll line:
    - `transferOut` from the place, `ready`, **with** `lotId`;
    - `transferIn` at the factory, `ready`, **without** `lotId` (ruling d).
  - The issue record line keeps `lotId`.
  - Shade note (not a refusal, FQ6): with 2 or more shade keys among the ticked rolls of one material, **"Rolls of 2 shades: A, B. Ask the factory to cut each shade separately."** The shade key is the shade, or the dye lot when the shade is blank. Keys are listed in sorted order.
  - Worked example: PO-IN-000222 needs 264 m of FAB-JER-EMB (1,200 pieces × 0.22). Its maximum is 277.2 m.
    - Roll 01 100 m + roll 03 70 m + loose 70 m = 240 m is accepted, with the 2-shade note. Roll 03 has 30 m left; roll 01 reads "Used up".
    - Roll 03 at 40 m gives the "30 m left" sentence.
    - Ticking roll 02 (on hold) is not offered; the domain gives the "on hold" sentence.
    - 280 m in total gives the existing 5% sentence.
- **R5 Roll state shown** (`rollRows`).
  - The state is that of the roll's balance rows above 0 at its receipt place: "Waiting for inspection", "Ready", "On hold", "Rejected".
  - No rows above 0: "Used up".
  - "Left" is the sum of those rows.
  - "Issued to" lists every PO issue line with this `lotId`: work order, quantity, date, by.
- **R6 Permission.**
  - Every user who can open the Stock area may see rolls.
  - Pass, Hold and Reject need `stock.release`. Everyone else sees no ticks and no buttons, and the sentence **"Only quality control or the founder can pass, hold or reject rolls."**
  - Issuing follows the existing `canIssueMaterials` (`receipt.post`).
  - E4 adds no permission.
- **R7 Save behaviour** (as in E2 R10). Save, Post and Confirm are never disabled. Refusals appear under the field or line, and nothing is written.

### 2.2 Constraints
- `MovementSchema`, `STOCK_STATES`, `releaseStock` and `RELEASE_TARGETS` do not change.
- Existing schemas gain optional fields only: `ReceiptLine.rolls`, and `lotId` on `MaterialIssue` lines. There are no store version bumps.
- `receiptMovements(receipt, ...)` widens its type to `Pick<Receipt, "id" | "lines" | "locationId"> & { number?: string }`, so existing callers and tests compile unchanged.
- `issueMovements` and `issueMaterials` keep their signatures. A line type gains `lotId?: string`.
- No dependency, no `@enzi/ui` component, no permission, no seed. One nav entry (it changes 3 nav pins, §7).
- Developers never edit `*.edge.test.*`.

### 2.3 Done when
1. All 4 stories are `[x]` with their commits.
2. The epic gate is green. E4 touches shared domain code and the menu, so the **whole suite** (all 6 web chunks, domain, lint, typecheck, build) runs once (ADR-075 addendum 1).
3. The E4.4 e2e spec passes, and Pages is republished.
4. The founder approves.

### 2.4 Out of scope (YAGNI)
- Serial numbers, serial history, unique barcode per piece (P13): N/R (FQ1).
- Expiry dates, FEFO, refusing expired lots, the expiry report (P8 expiry): N/R (FQ2).
- Garment production batches, batch-to-roll genealogy and trace graphs (BR-B3-08): FQ3.
- Lots on trims and packaging (FQ7). Width, weight, GSM or supplier roll number per roll. 4-point fabric scoring (FQ8).
- Roll labels and barcodes (E6). Roll allocation before issue. Return of rolls from the factory. Consumption or waste per roll.
- Counts and adjustments per roll. Counts and adjustments of a material act on its loose (lot-free) stock only, and the ledger guard refuses taking more than that (E9 can add rolls).
- Bins for fabric. Moving rolls between places (transfers already carry `lotId`; no screen is added).
- Making rolls mandatory (FQ4), blocking mixed shades (FQ6), a roll seed.

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Question | Demo default |
|---|---|---|
| D1 | Serial numbers per piece | Not needed (N/R). |
| D2 | Expiry dates | Not needed (N/R). |
| D3 | Garment batch → roll trace | Order level only: roll ↔ work order. |
| D4 | Rolls on fabric receipts | Optional. A fabric line without rolls goes to ready stock as today. |
| D5 | Roll fields | Quantity and dye lot required; shade optional (the dye lot stands in for it). |
| D6 | Mixed shades on one issue | Allowed, shown with a note. |
| D7 | Lots on trims and packaging | No. |
| D8 | Roll inspection | Pass, hold or reject the whole roll. No 4-point score. |

## 3. Data

### 3.1 Domain
- `packages/domain/src/procurement/receipt.ts`:
  - `ReceiptRollSchema = {qty: number > 0, dyeLot: string 1-20, shade?: string ≤ 10}`.
  - `ReceiptLineSchema.rolls = z.array(ReceiptRollSchema).optional()`.
  - `rollsProblem(line)` (R1), called in `receiptProblems`' line loop (`:96-101`).
- `packages/domain/src/stock/roll.ts` (new). It uses type-only imports from `procurement/*` (no import cycle).
  - `rollCode(number, n)`
  - `receiptRolls(receipt)`: returns `[{code, lineIndex, materialId, uom, qty, dyeLot, shade?}]`
  - `ROLL_STATE_LABELS`
  - `rollRows({receipts, ledger, pos})`: returns `RollRow[] {code, materialId, receiptId, receiptNumber, poId, locationId, receivedOn, received, uom, dyeLot, shade?, state, left, ownerId?, issuedTo[]}`
  - `rollDecision(row, to, user, at, ledger)`: returns `NewMovement[]`, or throws an R3 sentence
  - `rollIssueProblem(row | undefined, code, qty)` (R4)
  - `shadeKey(roll)`, `shadeNote(rolls)` (R4)
- `packages/domain/src/stock/receipt-stock.ts:23-62`: the fabric-with-rolls branch (R2).
- `packages/domain/src/procurement/purchase-order.ts:84-90`: issue line `lotId: z.string().min(1).optional()`.
- `packages/domain/src/procurement/work-order.ts`:
  - `:25-45` `issueMovements`: carry `lotId` on the out-leg only.
  - `:56-70` `issueMaterials`: keep `lotId` in the record line.

### 3.2 localStorage keys and seeds
| Key | Status | Seed |
|---|---|---|
| `enzi:v1:receipts` (existing, v1) | unchanged version; lines may carry `rolls` | none |
| `enzi:v1:purchase-orders` (existing, v2) | unchanged version; issue lines may carry `lotId` | none |
| `enzi:v1:stock-movements` (existing) | movements may carry `lotId` (field exists) | none |

There is no roll seed. Every seeded PO and receipt is pinned by many tests (PO-IN-000222 alone by 15+ files). The demo shows rolls by receiving PO-IN-000218 (the e2e path), which takes under a minute.

### 3.3 Web data (`apps/web/src/modules/stock/rolls/data.ts`, new)
- `useRolls()`: `rollRows` over posted receipts, ledger and POs.
- `useRollDecision()`: reads the ledger, runs `rollDecision` for each ticked roll, appends in one batch, then re-syncs the line `qc` on each touched receipt with one history line "Inspection · 2 rolls passed". It returns a sentence when refused.
- `rollHref(code) = withId("/stock/rolls/view", code)`, defined locally (no `links.ts` edit).

### 3.4 Migration
None. Old receipts, POs and movements parse as they are, and every new field is optional.

## 4. Screens

### 4.1 Receipt form: rolls on a fabric line (`receipt-form.tsx` + new `roll-rows.tsx`)
- Under each **fabric** line there is a "Rolls" block, `RollRows`, shown for every fabric line:
  - Button **"Add a roll, line 1"**.
  - Per roll r:
    - "Roll 1 quantity, line 1" `rc-roll-qty-<i>-<r>`
    - "Roll 1 dye lot, line 1" `rc-roll-lot-<i>-<r>`
    - "Roll 1 shade, line 1" `rc-roll-shade-<i>-<r>`
    - button "Remove roll 1, line 1"
  - `FieldHint`:
    - with rolls: **"3 rolls · 300 m"**;
    - without: **"No rolls recorded: this fabric goes straight to ready stock."**
- The R1 refusal for the line shows in the existing per-line error slot.
- Rolls are saved on the draft line. Posting uses the existing button.

### 4.2 Receipt detail (`receipt-detail.tsx`)
- When any line has rolls: a `DataTable` aria-label **"Rolls on GRN-000020"**.
  - Columns: "Roll" (mono; a link to the roll once posted), "Material", "Quantity", "Dye lot", "Shade" ("Not set").
- The line's QC pill follows R3. Garment buttons are unchanged.

### 4.3 Inspection queue (`inspection-queue.tsx:70-73`)
Rows whose `skuId` is a material (`isMaterialSku`) are left out. The page stays garments-only, and its texts do not change.

### 4.4 `/stock/rolls` (thin route, `RollsPage`)
- PageHeader:
  - eyebrow "Stock", title **"Fabric rolls"**
  - subtitle **"Every fabric roll received, with its dye lot, shade and quality check. Only passed rolls can be issued to a factory."**
  - back "Stock" → `/stock`.
- `FilterChips` aria-label **"Roll state"**: "In stock" (default: waiting, ready, on hold), "Waiting for inspection", "On hold", "Rejected", "Used up", "All".
- `DataTable` aria-label **"Fabric rolls"**. Columns:
  - "Roll" (mono link → detail)
  - "Material" ("FAB-JER-EMB · Ember jersey")
  - "Dye lot", "Shade" ("Not set")
  - "Left" and "Received" (`formatQty` + unit)
  - "State" (`StatusPill`: neutral waiting, green ready, amber on hold, red rejected, muted used up)
  - "Place"
  - "Receipt" (GRN link)
  - "Received on".
- With `stock.release`:
  - selection with the checkbox **"Select roll GRN-000020-01"**, only on rows that are waiting or on hold;
  - actions while N ≥ 1 rows are ticked: **"Pass N rolls"**, **"Hold N rolls"**, **"Reject N rolls"** ("1 roll" when N = 1).
- Without it: the R6 sentence, no ticks and no buttons.
- Empty: **"No fabric rolls yet. Record rolls on a fabric receipt line."**
- Nav: Stock → **"Fabric rolls"** `/stock/rolls`, right after "Inspection".

### 4.5 `/stock/rolls/view?id=<code>` (thin route, `RollDetail`)
- PageHeader:
  - eyebrow "Stock · Fabric rolls", title **"Roll GRN-000020-01"**, subtitle "FAB-JER-EMB · Ember jersey"
  - back "Fabric rolls".
- Facts: "State", "Left", "Received", "Dye lot", "Shade", "Place", "Receipt" (link), "Purchase order" (link), "Received on".
- Actions (with `stock.release`, and only when R3 allows): "Pass", "Hold", "Reject".
- `DataTable` aria-label **"Issued to work orders"**: "Work order" (link), "Quantity", "On", "By". Empty: "Not issued yet."
- `DataTable` aria-label **"Roll history"** (ledger rows with this `lotId`): "When", "What", "State", "Quantity", "By".
- Unknown id: EmptyState **"That roll does not exist."**

### 4.6 Issue materials dialog (`work-order-panel.tsx:49-110`)
- The existing input `issue-<materialId>` and its label stay. They now mean loose (lot-free) stock.
- Below them, when the material has `ready` rolls at the chosen "From" place, a group aria-label **"Rolls of FAB-JER-EMB · Ember jersey"** shows one row per roll:
  - `Checkbox` **"Issue roll GRN-000020-01"**
  - Input **"Quantity from roll GRN-000020-01"** `issue-roll-<code>`, prefilled with what is left
  - the text "100 m left · lot DL-118 · shade A".
- The R4 shade note shows above the buttons. R4 refusals show in the existing error slot.
- In the issues list (`:23-47`), a roll line reads "FAB-JER-EMB 100 m · roll GRN-000020-01".

### 4.7 Warehouse tasks (`warehouse/tasks/build.ts:53-56`)
- "Stock awaiting inspection" leaves out material SKUs.
- New task **"Fabric rolls to inspect"**: count = distinct roll lots waiting at the user's place, unit "rolls", href `/stock/rolls`, same `stock.release` check.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-135: E4 covers fabric rolls only; serial numbers and expiry are N/R for athleisure (E4, 2026-12-19).**
  - Apparel and fabric have no shelf life, and one barcode per SKU is enough, so S6C.5's serial, expiry, FEFO and expiry-report parts are not built.
  - Garment production batches and batch-to-roll genealogy (V1 BR-B3-08) are not built. The trace is roll ↔ work order.
  - Gap matrix: P13 and P8 (expiry) become N/R; X14 becomes HAVE.
  - The founder confirms (FQ1-FQ3).
- **ADR-136: A fabric roll is a ledger lot; its facts live on the receipt line (E4, 2026-12-19).**
  - Roll code = `<receipt number>-<nn>`, used as the movement `lotId`.
  - Quantity, dye lot and shade live on `ReceiptLine.rolls`.
  - No roll store, no ledger schema change, no new stock state.
  - Rolls are optional; a fabric line without rolls posts ready stock as before.
- **ADR-137: Roll-tracked fabric waits for inspection; only passed rolls can leave (BR-B3-03) (E4, 2026-12-19).**
  - Rolls post `awaiting-inspection`.
  - QC passes, holds or rejects a whole roll with `stock.release`, using the existing release targets.
  - The issue offers and accepts only `ready` rolls.
  - This fixes the V1 review's note: fabric used to post straight to ready.
- **ADR-138: Issue by roll; the roll's identity ends at the factory; mixed shades are shown, not blocked (E4, 2026-12-19).**
  - The out-leg carries the roll's `lotId`. The in-leg at the factory has none, so close-out consumption and factory balances do not change.
  - The issue record keeps the roll code.
  - A partial roll is allowed. The 5% over-issue rule covers roll and loose quantities together.
  - Mixed shades produce a note, not a refusal (FQ6).
- **ADR-139: Fabric rolls page under Stock; garment inspection stays garments-only (E4, 2026-12-19).**
  - `/stock/rolls` (list with ticks for bulk QC) and `/stock/rolls/view` (detail and trace).
  - A nav entry after Inspection. No new permission.
  - The garment inspection queue and its warehouse task leave out material stock. Rolls get their own task.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit. Heavy runs use `nice -n 19` and `--maxWorkers=1`. Each story runs on the rebased branch right before its merge (ADR-075 addendum 2). Edge tests: about 10-20 per story, aimed at R1-R5.

### E4.1 Domain: rolls on receipt lines, roll posting, roll view, QC decision, issue by roll (M)
- **Files:**
  - `packages/domain/src/procurement/receipt.ts:32-45,84-114`
  - `packages/domain/src/stock/roll.ts` (new)
  - `packages/domain/src/stock/receipt-stock.ts:23-62`
  - `packages/domain/src/procurement/work-order.ts:25-45,56-70`
  - `packages/domain/src/procurement/purchase-order.ts:84-90`
  - own test `packages/domain/src/stock/roll.test.ts`.
- **AC:**
  1. The §3.1 exports exist. The R1 sentences come back as written and in that order. A line without `rolls`, or with `[]`, gives `null`.
  2. `receiptMovements` on the R2 worked example writes 3 `awaiting-inspection` movements with lots GRN-000020-01..03. A fabric line without rolls still writes one `ready` movement with no lot. Garment, trim and packaging output is unchanged. A receipt object without `number` still compiles and posts.
  3. `rollCode` pads to 2 digits and gives `-100` for the 100th roll. Numbering runs across lines in order.
  4. `rollDecision` follows the R3 worked example: the movements carry `lotId`, `refType "receipt"` and the receipt id. Every R3 refusal sentence is exact, including the permission one for a warehouse user.
  5. `rollRows` gives the state, left and issued-to of R5, including "used-up" after a full issue.
  6. `rollIssueProblem` and `issueMovements` follow the R4 worked example. The out-leg has `lotId`, and the factory in-leg has none. `issueMaterials` keeps `lotId` on the record and still applies the 5% rule to the material total. `shadeNote` gives the R4 sentence for 2 keys and `null` for 1.
  7. Every existing test in `src/stock`, `src/procurement` and `src/production` passes unchanged.
- **Verify:** `cd packages/domain && npx vitest run src/stock src/procurement/receipt src/procurement/work-order src/procurement/purchase-order src/production && cd ../../apps/web && npx vitest run src/modules/buying/receipts src/modules/buying/purchase-orders src/modules/stock/inspection` + dstd + std
- **Deps:** none. **First tool:** lines given.

### E4.2 Receipt form and detail: record rolls; garment queue leaves out fabric (M)
- **Files:**
  - `apps/web/src/modules/buying/receipts/roll-rows.tsx` (new)
  - `apps/web/src/modules/buying/receipts/receipt-form.tsx:119-260,300-360`
  - `apps/web/src/modules/buying/receipts/receipt-detail.tsx:83-190`
  - `apps/web/src/modules/stock/inspection/inspection-queue.tsx:70-73`
  - own test `apps/web/src/modules/buying/receipts/receipt-rolls.test.tsx`.
- **AC:**
  1. A fabric line shows the §4.1 block with its labels and ids. A garment line has no rolls block.
  2. On the PO-IN-000218 example, three rolls of 100 m save on the draft. Posting writes 3 waiting roll movements, and the hint reads "3 rolls · 300 m".
  3. Rolls adding up to 250 m show "The rolls add up to 250 m, not the 300 m received." and nothing is saved or posted. A blank dye lot shows "Enter the dye lot of roll 2.". A line switched to "roll" units shows the R1 units sentence.
  4. A fabric line without rolls posts as today, and the hint reads "No rolls recorded: this fabric goes straight to ready stock."
  5. The receipt detail shows the "Rolls on GRN-…" table with its 5 columns.
  6. The Inspection page lists no material rows when rolls are waiting. The garment rows and texts are unchanged.
  7. Every existing receipts and inspection test passes unchanged.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/receipts src/modules/stock/inspection` + std
- **Deps:** E4.1 merged (same developer).

### E4.3 Fabric rolls page: list, detail, QC decisions, nav and the warehouse task (M)
- **Files:**
  - `apps/web/src/modules/stock/rolls/data.ts` (new)
  - `apps/web/src/modules/stock/rolls/rolls-page.tsx` (new)
  - `apps/web/src/modules/stock/rolls/roll-detail.tsx` (new)
  - `apps/web/src/shell/nav.ts:86`
  - `apps/web/src/modules/warehouse/tasks/build.ts:53-56`
  - thin routes `apps/web/app/(console)/stock/rolls/page.tsx`, `apps/web/app/(console)/stock/rolls/view/page.tsx`
  - own test `apps/web/src/modules/stock/rolls/rolls.test.tsx`.
- **AC:**
  1. The §4.4 labels and ids. With three posted rolls (fixture appended through `receiptRepo` and `ledgerRepo`), "In stock" shows 3 rows with "Waiting for inspection". The chips filter as named.
  2. QC ticks 01 and 03, then "Pass 2 rolls" gives the toast "2 rolls passed.". The rows read "Ready", and the receipt line `qc` reads "held" after 02 is held on the detail page, then "passed" after 02 passes.
  3. Ticking a ready roll is not possible. The domain refusal from a stale tick shows its R3 sentence, and nothing is written (all-or-none).
  4. A warehouse user sees the R6 sentence, no checkboxes and no buttons.
  5. The detail shows the facts, "Not issued yet.", and a "Roll history" with the receipt and state-change rows. An unknown id shows "That roll does not exist."
  6. The nav has "Fabric rolls" after "Inspection". The test writer updates the three §7 pins in this story.
  7. "Fabric rolls to inspect" counts 3 rolls for QC at Bhiwandi. "Stock awaiting inspection" no longer counts roll kilos.
- **Verify:** `cd apps/web && npx vitest run src/modules/stock/rolls src/modules/warehouse/tasks src/shell` + std
- **Deps:** E4.1 merged. Its fixture writes rolls through the repos, so it does not wait for E4.2.

### E4.4 Issue by roll to the work order, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/buying/purchase-orders/work-order-panel.tsx:14-110`
  - `apps/web/src/modules/buying/purchase-orders/data.ts:27-53` (`issueToFactory`: line type with `lotId`; reads the ledger and `rollRows`; `rollIssueProblem` before any write)
  - `apps/web/src/modules/buying/purchase-orders/po-detail.tsx:225-235` (only if the `onConfirm` line type needs it)
  - `apps/web/e2e/e4-fabric-rolls.spec.ts` (new)
  - own test `apps/web/src/modules/buying/purchase-orders/issue-rolls.test.tsx`.
- **AC:**
  1. On PO-IN-000222 with rolls 01 and 03 ready and 02 on hold at Bhiwandi, the dialog lists the group "Rolls of FAB-JER-EMB · Ember jersey" with 01 and 03 only, prefilled with 100.
  2. Roll 01 at 100, roll 03 at 70 and loose 70 confirm. The ledger has 3 out-legs (2 with lots) and 3 lot-free in-legs at the factory. The issue record has the 2 roll codes. The note "Rolls of 2 shades: A, B. Ask the factory to cut each shade separately." was shown. The issues list shows "· roll GRN-…-01".
  3. Roll 03 at 40 m afterwards gives "Roll GRN-…-03 has 30 m left; issue at most that.". A total above 277.2 m gives the existing 5% sentence. In both cases nothing is written.
  4. Every existing issue-to-factory and work-order test passes unchanged (lines without rolls).
  5. e2e (one spec), happy path:
     - sourcing marks PO-IN-000218 confirmed;
     - warehouse receives 300 m in 3 rolls (DL-118 A, DL-118 A, DL-121 B) and posts;
     - QC passes rolls 01 and 03 from the list and holds 02 on its detail page;
     - warehouse issues roll 01 in full and 70 m of roll 03 to PO-IN-000222;
     - roll 01 reads "Used up" with "Issued to PO-IN-000222", and roll 03 shows 30 m left.
  6. e2e key refusals:
     - rolls adding up to 250 m on the 300 m line;
     - roll 02 not offered in the issue dialog;
     - 40 m from roll 03;
     - a store user sees the rolls page read-only.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/purchase-orders src/modules/stock/rolls` + std. Then: `pnpm build && nice -n 19 pnpm e2e e2e/e4-fabric-rolls.spec.ts e2e/work-orders.spec.ts e2e/stock-levels-receipts.spec.ts e2e/warehouse-inbound.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E4.1 merged. E4.3 comes first (same developer). The e2e run waits for E4.2 to be merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E4.1 (M) | (free: not needed by E4) | E4.1 merged |
| 2 | E4.2 (M) | E4.3 (M) | both merged |
| 3 | (done; free for the next epic's research) | E4.4 (L): unit part first, e2e after E4.2 merges | epic gate, founder approval |

Points: **A 4** (E4.1, E4.2) · **B 5** (E4.3, E4.4).

E4.1 is the base for every other story, so wave 1 has one writer. E4.4 goes to B even though it uses E4.1's API (soft rule): it keeps the balance, and B already holds the rolls read model from E4.3.

**File ownership** (no file in both queues):
- **A:** `procurement/receipt.ts`, `stock/roll.ts`, `stock/receipt-stock.ts`, `procurement/work-order.ts`, `procurement/purchase-order.ts`, `buying/receipts/roll-rows.tsx`, `receipt-form.tsx`, `receipt-detail.tsx`, `stock/inspection/inspection-queue.tsx`.
- **B:** `stock/rolls/data.ts`, `rolls-page.tsx`, `roll-detail.tsx`, the two `/stock/rolls` routes, `shell/nav.ts`, `warehouse/tasks/build.ts`, `buying/purchase-orders/work-order-panel.tsx`, `purchase-orders/data.ts`, `po-detail.tsx`, `e2e/e4-fabric-rolls.spec.ts`.

**Cross-developer deps:**
- E4.3 and E4.4 (B) need E4.1 (A).
- E4.4's e2e (B) needs E4.2 (A).

## 7. Spec changes (for the test writer; developers do not edit these)
**Changed (the nav entry, E4.3):**
- `apps/web/src/shell/nav.test.ts:50-64`: the title gains "Fabric rolls". Insert `{ label: "Fabric rolls", href: "/stock/rolls" }` after the Inspection entry (`:62`).
- `apps/web/src/shell/nav-stock.edge.test.tsx:20-33`: "eleven" becomes "twelve". Insert `"Fabric rolls"` after `"Inspection"` (`:31`).
- `apps/web/src/shell/warehouse-access.edge.test.tsx:203-207`: "eleven" becomes "twelve". Insert `"/stock/rolls"` after `"/stock/inspection"` (`:206`).

**Unchanged on purpose (checked):**
- `packages/domain/src/stock/receipt-stock*.test.ts`, `receipt-stock-materials.edge.test.ts`: fabric lines without rolls still post `ready`, and the widened `receiptMovements` type accepts their objects.
- `apps/web/src/modules/buying/purchase-orders/issue-to-factory.edge.test.ts(x)`, `work-order.edge.test.tsx`, `e2e/work-orders.spec.ts`: their lines have no `lotId`, and the loose input label and id are unchanged.
- `buying/receipts/garment-receipts*.test.tsx`, `receipts*.test.tsx`: no rolls; garment QC is unchanged.
- `stock/inspection/inspection-bins.test.tsx`, `e2e/stock-levels-receipts.spec.ts:172`, `e2e/warehouse-inbound.spec.ts:84`: seeds hold no material awaiting inspection, so the new filter hides nothing they assert.
- `warehouse/tasks/build*.test.ts`, `tasks*.test.tsx`: no `mat-` stock in their fixtures (grep: 0 hits), and a 0-count task is not added.
- Seed pins (`seed.test.ts` and the others): no seed changes.

**Docs the orchestrator updates at epic close (not tests):**
- `docs/benchmark/census/ginesys/gap-matrix.md`: `:72` (P8 expiry → N/R), `:77` (P13 → N/R), `:178` (X14 → HAVE), `:224` (E4 row).
- `docs/plan.md:993` (S6C.5 superseded by this epic, ADR-135).
- `docs/benchmark/census/enzi-erp-v1-review.md:22` (BR-B3-03 now true for roll-tracked fabric).

**Web chunks for the per-story runs:** buying (receipts, purchase-orders), stock (inspection, rolls), warehouse (tasks), shell. The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Do you ever need a serial number on each single garment (one code per piece, not per size)? | D1: no. One barcode per SKU (E6). |
| FQ2 | Does anything you buy or sell have an expiry date that we must track? | D2: no. Apparel and fabric do not expire. |
| FQ3 | V1 rule BR-B3-08: should a finished garment batch trace back to the exact fabric rolls it was cut from (for complaints or recalls)? Or is "this work order got these rolls" enough? | D3: work-order level (built). A garment batch trace would be a later epic. |
| FQ4 | Must every fabric delivery record its rolls, or only when the warehouse chooses to? | D4: optional. Lines without rolls go to ready stock at once. |
| FQ5 | Per roll, is quantity + dye lot + shade enough? Or do you also need width, weight/GSM or the supplier's roll number? | D5: quantity and dye lot required, shade optional. |
| FQ6 | When rolls of two shades go to one factory order, should the system stop it, or only warn so the factory cuts each shade apart? | D6: warn only. |
| FQ7 | Do trims (elastic, drawcords, zips) need dye lots too? | D7: no. Fabric only. |
| FQ8 | Is pass / hold / reject per roll enough for the fabric check, or do you score rolls by the 4-point system? | D8: pass / hold / reject. |

## 9. Retrospective
Approved by the founder 2026-12-19 as built, with every demo default (FQ1-FQ8). Built by track session I on `track/i-e4`, merged by the main session.
- 4 stories in 3 waves (E4.1 alone; E4.2 and E4.3 in parallel; E4.4), at most 3 agents at once. Track gate after the rebase on main: domain 9,839, web slice 4,091, lint, typecheck; e2e 11/11 (E4 spec + work orders, receipts, warehouse inbound).
- Edge tests: 22 (E4.1), 19 (E4.2), 22 + 3 nav pins (E4.3), 16 (E4.4).
- Fix rounds: 2, one each. E4.2: the rolls hint printed en-US with 2 decimals while the R1 refusal used en-IN with 3 (1,200 m vs 1,199.995 m). E4.3: the R6 sentence was missing on the roll detail; ruled that R6 applies to every rolls screen.
- Kept: a roll is a ledger lot, so no new store, schema or state; rolls optional, so no seed or existing test changed; the roll's identity ends at the factory, so close-out was untouched.
- Deviations accepted: `DataTable` names come from `caption` (it has no `aria-label`); screens show the seeded material label, not "Ember jersey"; "Used up" uses the neutral pill made fainter.
- Change: e2e AC refusals were missed by the developer and added by the test writer; brief the e2e refusals explicitly. Heavy jobs now use the fair queue (ADR-075 addendum 3); a background lock poll left a stale light slot, so run lock-take and the job in one foreground command.
