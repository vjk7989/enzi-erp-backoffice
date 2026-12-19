# Epic E16: Stage list on the style, multi-level BOM with shrinkage, make-to-order / make-to-stock

Status: inception done (2026-12-18). Planner: lean-planner (Opus), acting as BMAD product owner and analyst. File saved by the orchestrator.
Thread A, fourth epic. Depends on E1 (`docs/bmad/initiative-back-office.md:50`); absorbs S6D.1 and S6D.2 (`docs/plan.md:1010-1011`). E17 (BOM shortage), E18 (jobber issue/receive, challan, bill) and E19 (WIP, cost) build on it (`initiative-back-office.md:51-53`).

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| `docs/bmad/initiative-back-office.md:50` | Stage list on the style, multi-level BOM with shrinkage, MTO/MTS. Size L. Depends on E1. |
| `docs/plan.md:1010` S6D.1 | A BOM line is a material or a semi-finished item (collar, cuff, printed panel) with its own BOM, any depth; cycles refused; explode gives total raw materials per garment and per order; colour lines still apply; production order carries MTO (linked to a sales order) or MTS. |
| `docs/plan.md:1011` S6D.2 | Ordered stages with any names, each in-house or job work, with standard minutes; default list plus alternates; the order picks one. Semi-finished tracking per stage is E18 (ruling 7); the route master is replaced by ruling 3. |
| `docs/benchmark/research/e16-research.md:4-12` | BOM is flat (`tech-pack.ts:28-35`); stages are a fixed enum (`order.ts:16`); no semi-finished kind, no shrinkage, no MTO/MTS. Lists the tests that pin stage names and BOM shape. |
| `e16-research.md:15-17` (Ginesys M9, M10, M12, M13) | Routes per style (default + alternates), no route-group master; the tenant had 269 routes, 216 groups, 176 sub-assemblies, many junk, so masters stay tiny. Shrinkage % on the BOM line. Substitutes (M13) need a yes to F-Q12. |
| `e16-research.md:20-24` (ENZI-ERP-V1 B3) | `waste_pct` per BOM line, qty × (1 + pct/100): taken. Stage caps "stage n ≤ stage n-1 good" (RULE-B3-11): generalised. V1 has no multi-level, routes or MTO; E16 is our own design. |
| `e16-research.md:27-29` (Odoo, ERPNext) | Explode = recursive walk, qty × parent qty, leaves summed by material; cycles caught with a visited path; depth cap. MTO/MTS = enum plus optional sales-order id. |
| `architecture-record-document.md:265-275` | ADR-045 one order per job-work PO line (kept). ADR-046 approved tech pack frozen (kept; line gains a field). ADR-047 raw materials in the ledger, consumption at close-out (kept; consumption becomes the exploded leaves). ADR-048 fixed 4 stages (superseded in part, §5). |
| `packages/domain/src/sales/order.ts:5, 48-59` | The only sales orders are **web orders** (`channel: "web"`, `ENZ-\d{6}`). Wholesale E25 is not built, so **MTO links a web order** for now. |

## 1. Current code (grounding)

| What | Where | Note |
|---|---|---|
| BOM line | `packages/domain/src/production/tech-pack.ts:28-35` | `{materialId, qtyPerGarment>0, uom, colourCode?}`; on `TechPackSchema.bom` `:46`. |
| BOM rules | `tech-pack.ts:83-85` `bomFor`, `:88-110` `validateContent` | Refuses duplicate material + colour, and a material with both coloured and uncoloured lines. tech-pack.ts imports `nextNumber` from masters. |
| Materials | `packages/domain/src/masters.ts:134-155` | `MATERIAL_KINDS` fabric/trim/packaging/garment. masters.ts imports only `./sales/gst`; a BOM schema on the material must not import tech-pack.ts (import cycle) → new zod-only `production/bom.ts`. |
| Cost sheet | `packages/domain/src/production/costing.ts:45-91` | Flat `bomFor`; `CostLine.qty = qtyPerGarment`. Web: `apps/web/src/modules/making/tech-packs/cost-sheet.tsx:35`. |
| Consumption plan | `packages/domain/src/production/close-out.ts:34-52` | `planned = round3(qtyPerGarment × receivedGood)`. Web callers: `production-orders/close-out.tsx:65`, `production-orders/data.ts:113`. |
| Stages | `packages/domain/src/production/order.ts:16-19` STAGES; `:21-28` PlanSchema (fixed keys); `:34` report stage enum; `:49-71` order schema; `:129-142` offsets/`defaultPlan`; `:144-157` `planProblems`; `:160-238` create; `:242-297` `addStageReport` (cap on previous stage); `:300-305` `wipByStage`; `:309-319` `lateStages`; `:321-346` late reason | Everything keyed by the fixed 4 stages. |
| Scorecard | `packages/domain/src/production/scorecard.ts:85-91` | Reads `w.cut.in` and four `rejected`; would crash on an order without `cut`. |
| Style | `packages/domain/src/product/style.ts:21-53` | No stage field. Store `styles` v1 (`apps/web/src/modules/stock/styles/data.ts:12-18`). Detail: `style-detail.tsx` (155 lines). |
| Web stage users | `production-orders/detail.tsx:6, 53-55, 77, 87-90, 102, 135-140`; `list.tsx:4, 78-90`; `stage-report-dialog.tsx:4, 24, 41-42, 71-80`; `attention/making-items.ts:2, 15, 51-60`; `production-orders/form.tsx:8-14, 49-56 (PLAN_FIELDS), 65-130, 245-256`; `data.ts:83` (`DueStage`) | |
| Tech pack form | `tech-packs/form.tsx:38, 65-110, 223-280` | BOM row ids `bom-mat-i / bom-qty-i / bom-uom-i / bom-col-i` and the button "Add a material" are pinned by `tech-packs.edge.test.tsx:439-489`. |
| Tech pack BOM tab | `tech-packs/detail.tsx:192-207` | `tech-packs.edge.test.tsx:276-282` counts "All colours" (4 on the jogger). |
| Material form | `apps/web/src/modules/buying/materials/material-form.tsx:26-140` | Kind select maps `MATERIAL_KINDS` (`:132`); the material has its own "Colour" and "Unit" fields. |
| Web orders | `apps/web/src/modules/selling/orders/data.ts:30-36` `orderHooks` (store `sales-orders`); `recordHref("orders", id)` (`src/shell/links.ts:20`) | Seed: ENZ-100239 and ENZ-100245 wait for pace-tee ember XXL (1 and 2). |
| Seeds | `apps/web/src/data/seed/materials.json` (42: fabric 30, trim 8, packaging 2, garment 2); `making/tech-packs.json` (4; `tp-shift-hoodie-v1` in-review, BOM try-bone 0.62 kg, rib-bone 0.08 kg, drw 1, lbl-care 1); `stock/styles.json` (24); `making/production-orders.json` (4, all on the fixed keys); PO-IN-000222 (pace-tee ember ×1,200, sent) is the only unplanned job-work line | Repos: materials v2, tech-packs v1, production-orders v1, styles v1. A repo reseeds only when its storage key is empty (`src/data/local-store.ts:128-139`). |

## 2. Epic spec

### 2.1 Requirements
- **R1 Semi-finished kind.** `MATERIAL_KINDS` gains `semi-finished`. Such a material carries its own `bom` (same line schema as the tech pack). Stock uses the ledger with `skuId = material id` (ADR-047). No new store; not a style. Only `semi-finished` may carry a `bom`, and it needs at least one line.
- **R2 Shrinkage.** Every BOM line (tech pack or semi-finished) has optional `shrinkagePct`; absent = 0; ≥ 0 and < 100. Effective qty = qty × (1 + pct/100).
- **R3 Explode.** `explodeBom(bom, colourCode?, materials, pieces = 1)` walks recursively:
  - child factor = parent factor × line qty × (1 + line shrinkage/100), so shrinkage compounds down the levels;
  - at every level only the lines for the colour apply (uncoloured + that colour); without a colour, only uncoloured lines;
  - leaves = materials that are not semi-finished (including unknown ids), summed per material in order of first appearance, rounded to 3 dp at the end, no -0;
  - returns `{lines: {materialId, uom, qty}[], problem: string | null}`; a branch with a problem is skipped and the problem named.
- **R4 Tree rules** (on save and at explode):
  - Cycle (path based): "<A> is made from itself (<A> → <B> → <A>)."
  - Depth: tech pack line = level 1; a level above 6 is refused: "The materials list is more than 6 levels deep at <name>."
  - Semi-finished without lines: "<name> has no materials list yet."
  - Non-semi-finished with a `bom`: "Only semi-finished items have their own materials list."
  - Names come from the material, or the id when unknown.
- **R5 Explode consumers.** Cost sheet costs exploded raw materials per garment (qty includes shrinkage; an explode problem becomes a flag). Close-out consumption plans exploded raw materials × good received. Production order detail shows "Raw materials for this order" = explode × planned pieces. With shrinkage 0 and no semi-finished lines every output is identical to today.
- **R6 Stage list.** A stage = `{name, mode: "in-house" | "job-work", minutes?}`. Name lower-case, `^[a-z][a-z0-9 -]{0,29}$`, unique in its list, not `final`; minutes > 0 and finite when set; 1–10 stages. Label = name with first letter capitalised. In-house = the order's own maker (the factory on the job-work PO); job-work = another jobber (E18 does issue, challan, bill).
- **R7 Style lists.** Optional `stages` (default list; absent = **Standard**: cut / stitch / finish / pack, all in-house). At most one `altStages: {name, stages}`, name 1–40 characters, not "Standard". Edited on the style detail with `style.manage`; each change writes one activity line.
- **R8 Order copies the list.** `createProductionOrder` takes `stageList?: "standard" | "alternate"` (default standard) and copies that list into `order.stages`, frozen. Orders without `stages` (all seeds) read as Standard. Alternate on a style without one: "This style has no alternate stage list."
- **R9 Stage rules follow the order's list** (supersedes ADR-048's enum). A report's stage must be in the list; the refusal is built from the list (Standard stays "Choose cut, stitch, finish or pack."). First stage capped at planned × (1 + tolerance); text stays "Cutting N pieces …" when the first stage is `cut`, else "<Label> taking in N pieces …". Every other stage takes in at most the previous stage's good (text unchanged). `wipByStage`, `lateStages`, late reasons and the scorecard use the order's list; the scorecard counts "cut in" as the first stage's in and "rejected" as the sum over all stages.
- **R10 Plan.** `PlanSchema` = `{final, exFactory}` plus one date per stage name (catchall); seeds still parse. `defaultPlan(exFactory, stages = Standard)`: Standard keeps ADR-048 offsets −21/−10/−7/−3; any other list of n stages spreads offsets evenly from 21 to 3: offset_k = Math.round(21 − 18·k/(n−1)), 3 when n = 1; final stays −2. `planProblems(plan, stages = Standard)` checks each stage's date, then final, then ex-factory, in order; texts unchanged.
- **R11 MTO/MTS.** `supply?: "to-order" | "to-stock"` (default to-stock); to-order stores `salesOrderId`. To-order needs a web order: "Choose the customer order this is made for." The order must have an open line (qty − cancelled − shipped > 0) whose SKU (`parseSkuId`) is this style + colour: "<ENZ-…> has no open pieces of this style and colour." To-stock never stores an order id. To-order history gains ", made to order for <ENZ-…>"; to-stock text unchanged.
- **R12 Screens.** Material form: kind semi-finished shows a "Made from" BOM editor. Tech pack form: "Shrinkage %" per row; semi-finished items can be picked. BOM tab: Shrinkage column, " · semi-finished" label. Cost sheet: exploded. Style detail: "Stages" card with an edit dialog. Plan production: stage list chosen; "Made for" Stock / Customer order. Production order detail, list, stage dialog and attention items follow the order's stages; job-work stages show " (job work)" in the Stage cell; detail has a "Made for" fact and "Raw materials for this order".

### 2.2 Constraints
- No new store and no store version bump; every new field is optional, so stored data and seeds still parse (gotcha: §4).
- No new dependency, no new nav item. Permissions reused: `techpack.edit`, `material.manage`, `style.manage`, `production.manage`.
- Domain stays pure. `production/bom.ts` and `production/stages.ts` import only zod (plus type-only imports), so masters.ts → bom.ts has no import cycle.
- `BomLineSchema` moves to `bom.ts` and is re-exported from `tech-pack.ts`; existing imports keep working.
- Backward-compatible exports stay: `STAGES` (now "the Standard list's names"), `Stage` and `DueStage` (now `string`), `PlanSchema` / `Plan`. Domain and web tests on the research list stay green without edits (§4).
- No new column in the production Stages table (`detail.edge.test.tsx:142` pins "Finish30 Dec000No").
- Tech pack BOM row ids and "Add a material" stay; the shared editor takes `idPrefix` (default `bom`).
- Developers never edit existing tests (`*.edge.test.*` or those §4 pins); every spec change in §4 goes to the test writer.

### 2.3 Done when
1. Every story `[x]` with its commit; gate green.
2. The E16.14 Playwright flow passes locally and on the Pages build; Pages republished.
3. Founder approves.

### 2.4 Out of scope
- **E18:** jobber issue/receive, job-work challan, jobber bill, rate cards, semi-finished stock movements per stage, backflush. Job-work is only a flag in E16.
- **E19:** WIP value, labour cost per stage, cost to MRP. Minutes stored and shown, not costed.
- **E17:** BOM shortage in Suggested buys (`explodeBom` with `pieces` is the hook).
- Route master or groups; more than one alternate list; planned loss per stage.
- Substitutes (Q12 = no). Versioning semi-finished BOMs (D3). Wholesale orders (E25).
- A "Semi-finished" chip on the materials list; extra filters.

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Open point | Demo default |
|---|---|---|
| D1 | Shrinkage formula | qty × (1 + pct/100) (ENZI-ERP-V1 `waste_pct`), compounded down the levels; pct < 100. |
| D2 | Depth cap | 6 levels including the tech pack's own level. |
| D3 | Semi-finished BOM version | Live on the material, not versioned; an edit affects every tech pack using it from then on. Approved tech packs stay frozen at their own level only. |
| D4 | Default stage list | Standard = cut / stitch / finish / pack, all in-house, no minutes. |
| D5 | T&A for another list | Even spread from −21 to −3 days; final −2 as today; editable on the form. |
| D6 | Stage list editors | `style.manage`. |
| D7 | MTO target | A web order with open pieces of the style + colour; wholesale is E25. |
| D8 | Legacy orders | No `stages` → Standard; no `supply` → Make to stock. |
| D9 | Seed | 2 new materials (`mat-ink-plst-wht` trim, `mat-sf-prt-panel` semi-finished), materials 42 → 44. Hoodie TP-000004 gets the panel line. Pace Tee gets the alternate list "With embroidery". No new production order, PO or price list. |
| D10 | Close-out | Consumes the exploded raw materials at the factory (ADR-047 timing kept). E18 may move semi-finished consumption to the stage that uses it. |

### 2.6 Design calls (with reasons)
1. Semi-finished = a material kind with a BOM on the record (ruling 1): reuses the ledger, PO lines and the material form. A separate sub-assembly master is the Ginesys junk lesson.
2. `bom.ts` is a zod-only module so masters.ts can hold a BOM schema without importing tech-pack.ts.
3. Explode returns `{lines, problem}`; the cost sheet flags the problem and close-out blocks on it. It never throws.
4. The list lives on the style and the order copies it (ruling 3), mirroring the pinned tech pack version; the order stays readable after a style edit.
5. Stage keys are lower-case names, so plan dates and reports stay keyed by name; old seed keys are already valid.
6. Messages are generated from the list, so Standard reproduces today's sentences byte for byte (~30 pinned tests stay green).
7. MTO stores only `supply` and `salesOrderId`: no reservation, no change to the web order (YAGNI until E25).

## 3. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`; "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Heavy runs under `nice -n 19` with `--maxWorkers=1`.

### E16.1 Domain: BOM module, shrinkage, semi-finished kind (L)
- **Files:** `packages/domain/src/production/bom.ts` (new); `production/tech-pack.ts:28-35, 88-110`; `masters.ts:134-155`; `production/bom.test.ts` (new).
- **AC:**
  1. `bom.ts`: `BomLineSchema` (moved) + `shrinkagePct: z.number().min(0).lt(100).optional()`; `MAX_BOM_LEVELS = 6`; `bomLinesProblem(bom)` = the BOM half of `validateContent` (same sentences and order) plus "Shrinkage must be 0 or more and below 100 %." for NaN, infinite, negative or ≥ 100. `tech-pack.ts` re-exports `BomLineSchema` / `BomLine`; `validateContent` calls `bomLinesProblem`.
  2. `MATERIAL_KINDS` = [fabric, trim, packaging, garment, semi-finished]; `MaterialSchema.bom = z.array(BomLineSchema).optional()`; no schema refine (the form uses `.omit`).
  3. `explodeBom` per R3. `bomTreeProblem(bom, materials, {selfId?, startLevel})` walks all lines whatever their colour and returns the first R4 problem or null. `semiFinishedProblems(material, materials)` returns the first R4 problem for that material (startLevel 2), or the `bomLinesProblem` sentence, or null.
  4. Pinned example: hoodie-like data, bone: try-bone 0.62 + panel(1, 2 %) → [try-bone 0.12 bone 4 %, try-ember 0.12 ember 4 %, ink 0.02 10 %] gives try-bone 0.747, rib 0.08, drw 1, lbl 1, ink 0.022. Ember gives try-ember 0.127. With `pieces` 100: try-bone 74.73, ink 2.244.
  5. Edge cases: self-reference; A → B → A with its path text; depth 7 refused, depth 6 accepted; semi-finished without lines; unknown material = leaf; garment as a component = leaf; shrinkage 0 / absent equal; pieces 0 → all 0, no -0; no colour → only uncoloured lines at every level.
- **Verify:** `cd packages/domain && npx vitest run src/production/bom src/production/tech-pack src/production/colour-bom src/masters` + dstd
- **Deps:** none. Spec change §4.1 lands with this story.

### E16.2 Domain: stage lists on the style (M)
- **Files:** `packages/domain/src/production/stages.ts` (new); `product/style.ts:21-50`; `production/stages.test.ts` (new).
- **AC:**
  1. `STAGE_MODES`, `StageDefSchema`, `StageDef`, `STANDARD_STAGES` (the 4, in-house), `stageLabel(name)`, `stagesOf(x: {stages?}) = x.stages ?? STANDARD_STAGES`, `isStandard(list)`.
  2. `stageListProblems(list)` sentences: "Add at least one stage." / "A stage list can have at most 10 stages." / "Stage names use lower-case letters, digits, spaces and hyphens, and start with a letter." / "<Label> is in the list twice." / "final is kept for the final inspection; choose another name." / "Standard minutes for <Label> must be above 0."
  3. `StyleFieldsSchema` gains `stages?: StageDef[]` and `altStages?: {name: 1–40, stages: StageDef[] min 1}`.
  4. `styleStageLists(style)` → `[{key: "standard", name: "Standard", stages}, {key: "alternate", name, stages}?]`.
  5. `styleStageProblems(style)` → problems of each list plus "The alternate list needs a name other than Standard."
  6. Edge cases: empty list; 11 stages; "Cut" refused; trailing space trimmed by the caller, not the domain; minutes 0, NaN, Infinity; alternate named "standard" refused; style with no fields → Standard only.
- **Verify:** `cd packages/domain && npx vitest run src/production/stages src/product` + dstd
- **Deps:** none.

### E16.3 Domain: production order follows its own stage list (L)
- **Files:** `packages/domain/src/production/order.ts:16-46, 49-71, 129-157, 160-238, 242-346`; `production/scorecard.ts:85-91`; `production/order-stages.test.ts` (new).
- **AC:**
  1. `STAGES` kept (Standard names). `Stage`, `DueStage` = `string`. `PlanSchema` = `z.object({final, exFactory}).catchall(isoDate)`. `StageReportSchema.stage` = `z.string().min(1)`. `ProductionOrderSchema.stages = z.array(StageDefSchema).min(1).optional()`.
  2. `createProductionOrder` input gains `stageList?` and `style.stages? / altStages?`; R8 copies the chosen list into `stages`; `planProblems(plan, stages)` runs against it.
  3. `defaultPlan(exFactory, stages?)`, `planProblems(plan, stages?)` per R10. Example: `defaultPlan("2027-01-31", cut / embroidery / stitch / finish / pack)` = cut 01-10, embroidery 01-14, stitch 01-19, finish 01-23, pack 01-28, final 01-29, exFactory 01-31.
  4. `addStageReport`, `wipByStage`, `stageDone`, `lateStages`, `recordStageLateReason` use `stagesOf(order)` per R9. Embroidery capped by cut's good; stitch capped by embroidery's good on the alternate list.
  5. Scorecard per R9, same numbers for Standard orders.
  6. Existing `order.test.ts`, `order.edge.test.ts`, `scorecard(.edge).test.ts`, `close-out(.edge).test.ts` pass without edits.
  7. Edge cases: report for a stage not in the list ("Choose cut, embroidery, stitch, finish or pack."); first stage not `cut` ("<Label> taking in …"); plan missing the embroidery date; legacy order without `stages`; late reason on embroidery; one-stage list (offset 3).
- **Verify:** `cd packages/domain && npx vitest run src/production/order src/production/scorecard src/production/close-out src/production/stages` + dstd
- **Deps:** E16.2 merged.

### E16.4 Domain: make-to-order / make-to-stock (S)
- **Files:** `packages/domain/src/production/order.ts:49-71, 160-238`; `production/order-supply.test.ts` (new).
- **AC:**
  1. `SUPPLY_MODES = ["to-order", "to-stock"]`, `SUPPLY_LABELS` (Make to order / Make to stock). Schema gains `supply?`, `salesOrderId?`.
  2. Input gains `supply?` (default to-stock) and `salesOrder?: Pick<Order, "id" | "number" | "lines">`. Refusals and history text per R11. To-stock stores `supply: "to-stock"` and no id.
  3. Edge cases: to-order with no order; matching line fully cancelled or fully shipped; a line of another colour only; to-stock with an order given (ignored); two matching lines.
- **Verify:** `cd packages/domain && npx vitest run src/production/order` + dstd
- **Deps:** E16.3 merged.

### E16.5 Domain: cost sheet and consumption plan use explode (M)
- **Files:** `packages/domain/src/production/costing.ts:45-91`; `production/close-out.ts:19-52`; `production/explode-consumers.test.ts` (new).
- **AC:**
  1. `costSheet` costs `explodeBom(techPack.bom, colourCode, materials).lines`; `CostLine.qty` = exploded qty; an explode problem is pushed to `flags`; "Some lines are colour-specific; pick a colour" is flagged when any line at any level is coloured and no colour is given.
  2. `ConsumptionPlanInput.materials?` added. Rows = `explodeBom(bom, order.colourCode, materials ?? [], receivedGood)` (planned includes shrinkage). Issued, consumed, leftover, variance and the factory-fabric rule unchanged.
  3. Flat BOM, no shrinkage: identical output. `costing(.edge)`, `close-out(.edge)`, `colour-bom.edge` stay green without edits.
  4. Edge cases: two-level BOM costs leaves only (no panel line); shrinkage on a costed leaf; cycle → flag, nothing costed below it; leaf with no rate flagged by name; planned for 0 received.
- **Verify:** `cd packages/domain && npx vitest run src/production/costing src/production/close-out src/production/bom src/production/colour-bom` + dstd
- **Deps:** E16.1 merged.

### E16.6 Seed: printed panel, ink, hoodie BOM, Pace Tee alternate list (M)
- **Files:** `apps/web/src/data/seed/materials.json` (append 2); `apps/web/src/data/seed/making/tech-packs.json` (`tp-shift-hoodie-v1.bom` append 1); `apps/web/src/data/seed/stock/styles.json` (`sty-pace-tee` + `altStages`); `apps/web/src/data/seed/e16-seed.test.ts` (new).
- **AC:**
  1. `mat-ink-plst-wht`: kind trim, code `INK-PLST-WHT`, name "Plastisol print ink, white", uom kg, `preferredSupplierId: "sup-metro"`, same optional fields as other trims.
  2. `mat-sf-prt-panel`: kind semi-finished, code `SF-PRT-PANEL`, name "Printed front panel", uom pcs, no supplier; `bom`: `mat-try-bone` 0.12 kg colour bone 4 %; `mat-try-ember` 0.12 kg colour ember 4 %; `mat-ink-plst-wht` 0.02 kg 10 %.
  3. Hoodie TP-000004 gains `{materialId: "mat-sf-prt-panel", qtyPerGarment: 1, uom: "pcs", shrinkagePct: 2}`; status and history unchanged.
  4. Pace Tee `altStages` = `{name: "With embroidery", stages: cut in-house 3 min; embroidery job-work 6 min; stitch in-house 14 min; finish in-house 4 min; pack in-house 2 min}`.
  5. Test pins: 44 materials; both new pass `MaterialSchema`; `semiFinishedProblems(panel) === null`. Hoodie: `validateContent` null, `bomTreeProblem` null; explode bone = [try-bone 0.747, rib-bone 0.08, drw 1, lbl-care 1, ink 0.022]; ember = [try-bone 0.62, rib-bone 0.08, drw 1, lbl-care 1, try-ember 0.127, ink 0.022]. Pace Tee: `styleStageProblems` empty; `styleStageLists` names [Standard, With embroidery]; no other style has stages. All 4 production orders parse and read as Standard. `suggestBuys(seed)` lines unchanged.
  6. `tech-packs-seed.edge.test.ts`, `production-orders-seed.edge.test.ts`, `stock/styles/seed.edge.test.ts`, `work-order.edge.test.tsx` pass unedited.
- **Verify:** `cd apps/web && npx vitest run src/data/seed src/modules/buying/materials src/modules/buying/suggested-buys src/modules/buying/purchase-orders/work-order src/modules/making src/modules/stock/styles` + std
- **Deps:** E16.1 and E16.2 merged. Spec changes §4.2–4.4 land with this story.

### E16.7 Tech pack: shrinkage, semi-finished lines, exploded cost sheet (L)
- **Files:** `apps/web/src/modules/making/tech-packs/bom-rows.tsx` (new, extracted from `form.tsx:38, 65-110, 223-280`); `tech-packs/form.tsx`; `tech-packs/detail.tsx:192-207`; `tech-packs/cost-sheet.tsx:35-60`; `tech-packs/tech-pack-bom.test.tsx` (new).
- **AC:**
  1. `BomRows` props `{rows, onChange, materials, colours, idPrefix = "bom"}`: Material, Quantity, Unit, Colour, new "Shrinkage %" (`<prefix>-shr-i`, blank = 0); "Add a material" and remove. Ids `bom-mat/qty/uom/col-i` unchanged in the tech pack form.
  2. Tech pack form: materials of every kind can be picked; semi-finished show " · semi-finished". Save refused with the `validateContent` or `bomTreeProblem(bom, materials, {startLevel: 1})` sentence.
  3. BOM tab: Shrinkage column ("2 %", blank when 0); semi-finished label suffix; "All colours" count unchanged.
  4. Cost sheet: rows are the exploded raw materials for the picked colour; note "Semi-finished items are shown as the raw materials they are made from." when the BOM has one. Caption "Cost of materials per garment" and headers unchanged.
  5. `tech-packs(.edge)`, `cost-sheet(.edge)`, `style-techpack-link.edge`, `e2e/making-tech-packs.spec.ts` pass unedited.
  6. Edge cases: shrinkage "abc", -1, 100 refused with the sentence; hoodie Bone cost sheet has no "Printed front panel" row and shows the ink; switching to Ember shows try-ember.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/tech-packs src/modules/stock/styles/style-techpack-link` + std
- **Deps:** E16.1 and E16.5 merged (E16.6 for seed-based tests).

### E16.8 Material form: semi-finished items and their materials list (M)
- **Files:** `apps/web/src/modules/buying/materials/material-form.tsx:26-140`; `apps/web/src/modules/buying/materials/semi-finished.test.tsx` (new).
- **AC:**
  1. Kind "semi-finished" shows fieldset "Made from" with `BomRows` (`idPrefix "sf"`); colours = every style colour (unique code, name). Other kinds hide it and save no `bom`.
  2. Save refuses with `semiFinishedProblems(candidate, materials)` as a FieldError, nothing written; otherwise one record and the usual activity line.
  3. Editing `mat-sf-prt-panel` shows its 3 lines with 4 %, 4 %, 10 %.
  4. `materials(.edge).test.tsx` pass (after §4.3).
  5. Edge cases: semi-finished with no lines; a line pointing at itself (cycle text); switching kind semi-finished → trim drops the lines; duplicate material + colour.
- **Verify:** `cd apps/web && npx vitest run src/modules/buying/materials` + std
- **Deps:** E16.7 merged (uses `bom-rows.tsx`, no edit).

### E16.9 Style detail: stage lists (M)
- **Files:** `apps/web/src/modules/stock/styles/style-detail.tsx`; `apps/web/src/modules/stock/styles/stage-lists-dialog.tsx` (new); `apps/web/src/modules/stock/styles/stage-lists.test.tsx` (new).
- **AC:**
  1. Card "Stages": each list as "Standard: Cut → Stitch → Finish → Pack"; job-work stages " (job work)"; minutes when set.
  2. With `style.manage`, "Edit stage lists" opens a Dialog: rows Stage n name, Done by (In-house / Job work), Standard minutes; add, remove, move up/down. "Alternate list" toggle shows "Alternate list name" and its rows. Labels never repeat the style form's "Name", "Colour", "Unit".
  3. Names trimmed and lower-cased before checking; `stageListProblems` / `styleStageProblems` sentences shown; nothing saved while any is shown.
  4. Save: when the default list equals Standard, `stages` is stored absent. One update and one activity line: "Changed the stage lists of Pace Tee."
  5. Without `style.manage` there is no button. Existing style tests pass unedited.
  6. Edge cases: duplicate name refused; "final" refused; removing the alternate list removes `altStages`; 10 stages max (Add disabled at 10).
- **Verify:** `cd apps/web && npx vitest run src/modules/stock/styles` + std
- **Deps:** E16.2 merged.

### E16.10 Production screens follow the order's stages (L)
- **Files:** `apps/web/src/modules/making/production-orders/detail.tsx:6, 53-55, 87-90, 135-140`; `production-orders/list.tsx:4, 78-90`; `production-orders/stage-report-dialog.tsx:4, 24, 41-80`; `apps/web/src/modules/attention/making-items.ts:2, 15, 57-60`; `production-orders/order-stages-ui.test.tsx` (new).
- **AC:**
  1. Label maps replaced by `stageLabel`. Stage table, WIP totals, the list's stage figures and the dialog's Stage options come from `stagesOf(order)`. Ex-factory row kept.
  2. A job-work stage's Stage cell reads "<Label> (job work)"; no new column. Late buttons "Record late reason for <Label>".
  3. Standard orders render exactly as today. `detail(.edge)`, `production-orders(.edge)`, `close-out(.edge)`, `attention/making-items.edge`, `factories/scorecard(.edge)`, `e2e/making-production.spec.ts` pass unedited. `data.ts` not touched.
  4. Edge cases: stored alternate-list order shows 5 stage rows + ex-factory; dialog offers Embroidery; an embroidery report above cut's good shows the domain sentence; late embroidery in Needs attention as "embroidery".
- **Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders src/modules/attention src/modules/making/factories` + std
- **Deps:** E16.3 merged.

### E16.11 Plan production: pick the stage list, make to order or stock (M)
- **Files:** `apps/web/src/modules/making/production-orders/form.tsx:8-14, 49-56, 65-130, 245-256`; `production-orders/plan-e16.test.tsx` (new).
- **AC:**
  1. "Stage list" Select: "Standard (cut, stitch, finish, pack)" and, when the style has one, "<alt name> (cut, embroidery, …)"; default Standard; changing it resets the plan to `defaultPlan(due, list)`; plan fields labelled by `stageLabel`, then "Final inspection" and "Ex-factory".
  2. "Made for" Select: "Stock" (default) / "Customer order"; with Customer order a "Customer order" Select lists web orders (`orderHooks`) with open pieces of this style + colour, by number.
  3. Submit passes `stageList`, `supply`, `salesOrder`; domain refusals shown as today. The record stores `stages`, `supply`, `salesOrderId`.
  4. `production-orders(.edge).test.tsx` and `e2e/making-production.spec.ts` (Standard, Stock) pass unedited.
  5. Edge cases: Customer order with none chosen refused; style without an alternate shows one option; switching lists after editing a date resets dates; double click creates once.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders` + std
- **Deps:** E16.3 and E16.4 merged (E16.6 for the seeded alternate list).

### E16.12 Order detail: raw materials for this order, Made for (M)
- **Files:** `apps/web/src/modules/making/production-orders/raw-materials.tsx` (new); `production-orders/detail.tsx` (facts + render); `production-orders/raw-materials.test.tsx` (new).
- **AC:**
  1. Table "Raw materials for this order": Material, Per garment, Unit, For <n> pieces (n = Σ sizeRatio); rows from `explodeBom` of the pinned tech pack, colour = the order's; per garment = explode with pieces 1; an explode problem shows as an alert.
  2. Fact "Made for": "Make to stock", or "Make to order · " + link `ENZ-…` (`recordHref("orders", id)`). Legacy orders show "Make to stock".
  3. PRD-000001 (pace-tee ember, 500 pieces) shows Single jersey Ember 0.28 kg → 140 and care label 1 → 500.
  4. `detail(.edge)` pass unedited.
  5. Edge cases: tech pack not loaded yet (skeleton, no crash); stored to-order order with an unknown order id shows the id without a link; two-level stored data shows leaves only.
- **Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders` + std
- **Deps:** E16.1, E16.4, E16.10 merged.

### E16.13 Close-out uses the exploded materials (S)
- **Files:** `apps/web/src/modules/making/production-orders/close-out.tsx:60-80`; `production-orders/data.ts:105-120` (`closeOutOrder`); `production-orders/close-out-explode.test.tsx` (new).
- **AC:**
  1. Both callers pass `materials` to `consumptionPlan`; close-out rows for a stored two-level order list raw leaves (fabric, ink), never the panel.
  2. An explode problem shows as a FieldError and Close is disabled.
  3. `close-out(.edge).test.tsx` pass unedited (`close-out.edge.test.tsx:174` still 4 rows).
- **Verify:** `cd apps/web && npx vitest run src/modules/making/production-orders/close-out` + std
- **Deps:** E16.5 merged.

### E16.14 E2E and publish (M)
- **Files:** `apps/web/e2e/e16-stage-list-bom.spec.ts` (new).
- **AC:**
  1. Materials → "Printed front panel" shows 3 "Made from" lines; adding the panel to its own list is refused with "… is made from itself …".
  2. TP-000004 BOM tab shows the panel line with "2 %"; Cost sheet (Bone) shows "Plastisol print ink, white" and no "Printed front panel" row.
  3. Style Pace Tee → Stages card lists Standard and "With embroidery" with "Embroidery (job work)"; the edit dialog refuses a duplicate stage name.
  4. Plan production on PO-IN-000222 with sizes 1:2:2:1: Stage list "With embroidery" → "Embroidery" date field; Made for: Customer order ENZ-100245 → saved; detail Stages table has "Embroidery (job work)"; "Made for" links ENZ-100245; "Raw materials for this order" shows jersey Ember 336 and care label 1,200.
  5. Report cut 100 in / 95 good; embroidery 96 in refused with "Only 95 good pieces came out of cut, so embroidery cannot take in 96."
  6. A user without `production.manage` sees no stage-list or plan actions (check `access.ts`).
  7. `making-production`, `making-tech-packs`, `making-overview` specs still pass.
- **Verify:** `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e16-stage-list-bom.spec.ts e2e/making-production.spec.ts e2e/making-tech-packs.spec.ts e2e/making-overview.spec.ts --workers=1`, then the Pages steps as in E11.8.
- **Deps:** all.

### 3.1 Waves and balance (3 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Dev C | Gate before next |
|---|---|---|---|---|
| 1 | E16.1 (L) | E16.2 (M) | - | E16.1, E16.2 merged |
| 2 | E16.5 (M) | E16.3 (L) | E16.6 (M) | each merged |
| 3 | E16.7 (L) | E16.4 (S) | E16.9 (M) | each merged |
| 4 | E16.8 (M) | E16.10 (L) | E16.11 (M) | each merged |
| 5 | - | E16.12 (M) | E16.13 (S) | each green |
| 6 | - | - | E16.14 (M) + publish | founder approval |

Points: A 10 · B 11 · C 9 (29). Cross-developer dependencies start only after merge: E16.6 ← E16.1 + E16.2; E16.9 ← E16.2 (B); E16.11 ← E16.3 + E16.4 (B); E16.12 ← E16.1 (A); E16.13 ← E16.5 (A).

File ownership (no file in two queues):
- **A:** `production/bom.ts`, `bom.test.ts`, `tech-pack.ts`, `masters.ts`, `costing.ts`, `close-out.ts`, `explode-consumers.test.ts`, `tech-packs/bom-rows.tsx`, `tech-packs/form.tsx`, `tech-packs/detail.tsx`, `tech-packs/cost-sheet.tsx`, `tech-pack-bom.test.tsx`, `materials/material-form.tsx`, `semi-finished.test.tsx`.
- **B:** `production/stages.ts`, `stages.test.ts`, `product/style.ts`, `production/order.ts` (E16.3 then E16.4), `scorecard.ts`, `order-stages.test.ts`, `order-supply.test.ts`, `production-orders/detail.tsx` (E16.10 then E16.12), `list.tsx`, `stage-report-dialog.tsx`, `attention/making-items.ts`, `raw-materials.tsx`, `order-stages-ui.test.tsx`, `raw-materials.test.tsx`.
- **C:** `seed/materials.json`, `seed/making/tech-packs.json`, `seed/stock/styles.json`, `seed/e16-seed.test.ts`, `styles/style-detail.tsx`, `styles/stage-lists-dialog.tsx`, `stage-lists.test.tsx`, `production-orders/form.tsx`, `plan-e16.test.tsx`, `production-orders/data.ts`, `production-orders/close-out.tsx`, `close-out-explode.test.tsx`, `e2e/e16-stage-list-bom.spec.ts`.

## 4. Seed and migration impact; spec changes for the test writer

**Migration.** No store version bump. All new fields optional (`Material.bom`, `BomLine.shrinkagePct`, `Style.stages/altStages`, `ProductionOrder.stages/supply/salesOrderId`); plan keys are a catchall. Stored data and the 4 seeded production orders parse unchanged (Standard / Make to stock).
**Gotcha:** a browser that already wrote to `materials`, `tech-packs` or `styles` keeps its old rows; the new materials, the hoodie panel line and the Pace Tee alternate list appear only after "Reset demo data" (`local-store.ts:95`) or in fresh contexts (e2e, first Pages visit). Say so in the hand-off and publish note.

**Intended reds (test writer only)**
1. `packages/domain/src/masters.edge.test.ts:47`: kinds sorted → `["fabric", "garment", "packaging", "semi-finished", "trim"]`. With E16.1. `:61` (`it.each(MATERIAL_KINDS)`) stays green.
2. `apps/web/src/data/seed/seed.test.ts:48`: materials 42 → 44. With E16.6.
3. `apps/web/src/modules/buying/materials/materials.test.tsx:30`: `/of 42 materials/` → `/of 44 materials/`. With E16.6.
4. `apps/web/src/modules/buying/suggested-buys/seed.edge.test.ts:142-143`: `toHaveLength(42)` → 44; retitle "materials are 44 (E16 adds ink and the printed panel) and the Shift Hoodie material is not seeded (D7 ruling)". With E16.6.

**Must stay green without edits:** `order.test.ts:127-133`; `order.edge.test.ts:323-361`, `:377`, `:598`; `scorecard(.edge)`; `production-orders-seed.edge.test.ts:2, 47, 53, 77, 118`; `detail.edge.test.tsx:134-148`, `:334`; `detail.test.tsx`; `production-orders(.edge).test.tsx`; `attention/making-items.edge.test.ts`; `sample-stage.edge.test.ts`; `tech-pack(.edge)`, `colour-bom.edge`, `costing(.edge)`, `close-out(.edge)`, `cost-sheet(.edge)` (`cost-sheet.test.tsx:32-39` tolerates "No price"); `tech-packs(.edge).test.tsx` (`:439-489`, `:280`, `tech-packs.test.tsx:36`); `tech-packs-seed.edge.test.ts`; `work-order.edge.test.tsx:152, 224, 234`; `close-out.edge.test.tsx:174`; e2e `making-production`, `making-tech-packs`, `making-overview`.

**Check, no planned change:** tests that count material Select options in the tech pack or PO form, and `search-making` tests indexing materials. The test writer runs them after E16.6 and reports any count pin as a new §4 item; do not weaken them.

**New edge tests:** one `*.edge.test.*` per story from the diff and AC.

## 5. ADR candidates (draft text)

### ADR-070 — Multi-level BOM: semi-finished items, shrinkage, explode (E16, 2026-12-18)
A semi-finished item (collar, cuff, printed panel) is a new material kind `semi-finished` carrying its own materials list (`Material.bom`, same line schema as the tech pack); stock uses the ledger with skuId = material id (ADR-047); not a style; no sub-assembly or route master. Every BOM line gains optional `shrinkagePct` (0 default, ≥ 0, < 100); effective qty = qty × (1 + pct/100) (ENZI-ERP-V1 `waste_pct`), compounding down the levels. `explodeBom` walks recursively with a path-based cycle refusal and a cap of 6 levels (tech pack level = 1); colour lines apply at every level; returns raw leaves summed per material, per garment or for n pieces. The cost sheet, close-out consumption plan and the order's "Raw materials for this order" use the explode; with no shrinkage and no semi-finished lines output is unchanged. The BOM line schema moves to zod-only `production/bom.ts` (re-exported from tech-pack.ts). Semi-finished BOMs are live, not versioned; an approved tech pack stays frozen (ADR-046) at its own level only. Consumption stays at close-out (ADR-047), now over exploded raw materials; E18 may move semi-finished consumption to the stage that uses it. Substitutes (Q12) not built. Consequence: E17 reads explode × open order pieces.

### ADR-071 — Stage list on the style, copied onto the production order (E16, 2026-12-18; supersedes ADR-048's fixed stages)
ADR-048's fixed cut / stitch / finish / pack become a stage list: stage = `{name, mode: in-house | job-work, minutes?}`, lower-case unique names, 1–10 stages, "final" reserved. In-house = the order's own maker (factory on the job-work PO); job-work = another jobber (E18: issue, challan, bill); minutes stored and shown, not costed (E19). A style has a default list (absent = Standard, all in-house) and at most one named alternate; no route master. Creating a production order picks Standard or the alternate and copies it onto the order, frozen; orders without a list read as Standard. ADR-048's rules apply to the order's list: append-only reports; good + rejected ≤ in; first stage ≤ planned × (1 + PO tolerance); every other stage ≤ previous stage's good; late = past due and not done, same late reasons and notify. T&A: Standard keeps −21/−10/−7/−3 (final −2); other lists spread evenly from −21 to −3, all editable. Plan dates keyed by stage name plus `final`, `exFactory`. Messages are generated from the list, so Standard reads exactly as before. ADR-048's other parts unchanged (staff key factory reports, no cutting detail, sourcing-lead routing, penalty on the PO).

### ADR-072 — Make-to-order / make-to-stock on the production order (E16, 2026-12-18)
A production order carries `supply`: to-stock (default; legacy orders read as to-stock) or to-order. To-order must link a sales order with open pieces of the order's style and colour; until wholesale (E25) that is a web order (`ENZ-…`), stored as `salesOrderId` only — no reservation, no change to the web order. ADR-045 (one production order per job-work PO line) unchanged. Consequence: E25 widens the link to wholesale orders.

## 6. Founder questions (none blocking; demo defaults in §2.5 apply)
1. Shrinkage (D1): should 5 % mean "add 5 %" (qty × 1.05, our default, as in ENZI-ERP-V1) or "5 % of what goes in is lost" (qty ÷ 0.95)?
2. Semi-finished lists are live (D3): changing the printed panel's recipe changes every style using it from then on, including orders already planned. Right, or should an approved tech pack also freeze its semi-finished recipes?
3. Who may edit a style's stage lists (D6): the people who keep styles today, or only sourcing and the founder?
4. Make to order links a web order until wholesale (E25) (D7). Useful now for a single web customer, or only for wholesale?
5. T&A for a non-standard list (D5): even spread from 21 to 3 days before ex-factory, editable — or per-stage standard lead days on the list?
6. Can a semi-finished item also be bought ready-made (printed panels from a print house)? Today it simply appears in the PO material list; E18 treats it as job work.

## 7. Retrospective (approved by the founder 2026-12-19, all demo defaults kept)
- 14 stories, whole suite 21,513/21,513, e2e 20/20 for the epic; published gh-pages f8dcd98.
- Fix rounds: 6 (fixture id clash, extra plan keys, shared Standard list editable, cost sheet exact qty, double full stop and colour picker, Close enabled while loading). One lint miss on main from merging rebased branches without a re-run, which led to ADR-075 addendum 2.
- Kept: domain stories first, then screens in parallel waves of 3-4 developers.
- Change: re-run touched folders on the rebased branch right before every merge.
