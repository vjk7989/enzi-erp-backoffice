# Epic E7: Bundles, conversion and split (bundle SKU sold at the till, stock = min of children; convert A -> B and split A -> B + C at cost, posted in Money)

Status: inception done (2026-12-22). **Awaiting founder approval.** Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track I, fifth and last epic in the track table (`docs/tracks/track-I-inventory.md:17`). ADR range for this epic: **140-159** (track I range, `track-I-inventory.md:5`; 140-159 are unused in `architecture-record-document.md`).
Initiative row: gap matrix E7 (`docs/benchmark/census/ginesys/gap-matrix.md:227`, size **M** = 4-6 stories, depends on E1). This plan has **5 stories and 12 points**, so it stays inside M. It stays inside M because these are cut: multi-packs of one SKU, bundles online, offers on bundles, a conversion type master, entered cost shares, and editing or cancelling a conversion (§2.4, FQ1, FQ3, FQ4, FQ7, FQ10).
Founder answers that apply:
- Own website and own stores only (`initiative-back-office.md` §5). Bundles are sold at our own tills. The website is E29.
- Q7: no new library. E7 adds no dependency and no `@enzi/ui` component.
- ADR-075 is binding. Screens come first: a bundles list, form and detail, and a conversions list, form and detail. The only domain rules are the ones that keep money, stock or tax right:
  - a bundle never sells above the MRP of its pieces;
  - the bundle price splits into child prices that add up to the paisa;
  - GST, COGS and returns work per child;
  - a bundle can sell only what all its children have;
  - a conversion takes only ready stock that exists;
  - the cost of A moves exactly onto B (and C), plus the extra cost.
- ADR-210/211: every new screen uses the page kit (`ListScreen`, `FormScreen`, `useZodForm`, `RecordGate`/`gateFor`, `SelectFilter`). Old screens (till, sale view) move only where they are touched.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Plan rows S6C.8 and S6D.9 (`docs/plan.md:996,1018`) | S6C.8: "A bundle SKU lists child SKUs and quantities in one screen; bundle price split across children by MRP (exact paise); selling or scanning the bundle draws stock per child; GST per child; return QC per child; bundle stock = min over children." S6D.9: "Convert qty of item A into item B (e.g. plain tee → printed tee, re-labelling) without a BOM: one screen, cost carried over plus extra cost, one stock movement pair, posted in Money." |
| Gap matrix (`gap-matrix.md:42-44,78,227`) | I5 "Conversion: Bundle" PLANNED -> E7. I6 "Conversion: Production (item A -> item B)" -> E7. I7 "Conversion: Split (one item -> several)" MISSING: "Same screen, 1 -> N". P14 "Conversion Type master": "One screen, no type master". E7 row: "bundle SKU (stock = min of children); convert A -> B and split A -> B + C, cost carried over, posted". |
| Ginesys (`ginesys/notes-video1.md:67,69`; `notes-video2-part1.md:42,44,113`) | Inventory > Operations > Conversion has three documents: **Bundle, Production, Split**. Product Definition > Setup has a "Conversion Type" master. The videos never open these screens, so we know only the menu. Ginesys spreads one idea over modules (`notes-video2-part1.md:113`). We take the three capabilities. Convert and split become **one** document (1 output = convert, 2-5 = split), with no type master (P14). |
| ENZI-ERP-V1 (`docs/benchmark/census/enzi-erp-v1-review.md`, `-2.md:43`) | The V1 review has no bundle, conversion or repack rule. The only related rule is the storefront spec: "set page picks size per piece to a kit SKU (RULE-D2-10/11)". So a set is a **kit of real SKUs**, with the size chosen per piece. That matches a bundle of distinct child SKUs. Online sets are E29 (FQ4). Nothing on conversion cost, so the cost rule below is ours. |
| Other ERPs (inventory census `inventory.md:71,80`, plus product knowledge) | **Odoo** kits (BoM type "kit"): not stocked; the delivery explodes into components; kit availability = min over components. Unbuild reverses a manufacturing order. **ERPNext** Product Bundle: a non-stock parent item, with the components on the delivery as "packed items". The **Repack** stock entry takes source rows out and puts target rows in, in one document; the incoming value = outgoing value + additional costs. **Zoho Inventory** composite items: an *assembly* is built and stocked, while a *kit* is sold as its parts. We take: the bundle as a **virtual kit** (no stock and no build step; stock = min of children; the sale draws the children), and conversion as **one repack-style document** (out of A, into B..; value carried over + extra cost). We do not take assemblies, unbuild orders or BoMs for conversion. Bigcapital (AGPL) has no kit or repack logic that is relevant here. It was not studied further and nothing is copied. |
| Selling and money code (§1) | Sale lines are priced per SKU and the tax invoice is built **per sale line** with that SKU's HSN (`apps/web/src/modules/selling/till/data.ts:151-155`). So GST per child is free once a bundle becomes child sale lines. Refunds and credit notes look up a line **by `skuId`** (`packages/domain/src/sales/customer-return.ts:230`; `till/returns.ts:39`). So a sale must hold **one line per SKU** (R4). |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) A bundle is its own store, not a style.** Store `enzi:v1:bundles` (v1, new). A bundle has no stock of its own. It names 2-10 **distinct** child SKUs, one piece each (FQ1). `style.ts` and `skusOf` do not change, so the 228-SKU pins and every style seed test stay as they are.
- **(b) Scanning a bundle reuses `findSkuByScan`.** It is generic over `{id, code, gtin?}` (`packages/domain/src/warehouse/scan.ts:6-11`). The till tries SKUs first, then active bundles. A bundle code can never equal a SKU code (R1), so a scan finds one thing at most. `scan.ts` does not change.
- **(c) A bundle sells as child sale lines.** Each child line gets `bundleId` and its share of the bundle price (R2). The ledger, COGS, the tax invoice, credit notes and returns then work per child with no change.
- **(d) Conversion is one document, kind derived.** One output = "Convert", 2-5 outputs = "Split". There is no type master. Ledger: one new movement kind `conversion` (additive). A out of `ready`, outputs into `ready`, owner `co-in`, `refType "conversion"`.
- **(e) Conversion value is worked out by Money, not stored.** This follows how COGS is valued today (`apps/web/src/modules/money/posting.ts:316-345`). A is valued at its average on the day (style cost when it has no average, `finance/valuation.ts:36-40,92-113`). That value plus the extra cost is spread over the outputs by MRP × qty, exact to the paisa (`allocateUnits`, `finance/money.ts:79-99`). The outputs then become `transferIn` cost events, so their averages carry the cost. One domain function feeds **both** cost-event builders: posting (`posting.ts:150-178`) and the stock value page (`landed-costs/data.ts:81-138`).
- **(f) Extra cost clears Work in progress (1330).** Printing and relabelling bills from jobbers already land in 1330 (`finance/post-buying.ts:228`, E18/E19). Journal: Dr 1300 (A value + extra) / Cr 1300 (A value) / Cr 1330 (extra) (FQ6). No new account.
- **(g) Permissions: existing ones only.** Bundles: `style.manage` (sourcing, founder; `packages/domain/src/access.ts:70`). Conversions: `stock.adjust` (founder, sourcing, finance; `access.ts:41,69`). Selling a bundle follows the existing till rights.
- **(h) Cross-area edits (tell the owners in their inboxes):**
  - Selling (main): `packages/domain/src/sales/pos-sale.ts`, `selling/till/data.ts`, `selling/till/till-page.tsx`, `selling/till/sale-view.tsx` (E7.3).
  - Money (main / track F): `modules/money/posting.ts`, `modules/money/landed-costs/data.ts`, `modules/money/landed-costs/stock-value.tsx` (E7.5).
  - Ledger: `packages/domain/src/stock/ledger.ts:17-32`, one enum member. Track B's E28/E21 touch movements too (`track-I-inventory.md:25`). Additive, so whoever merges second rebases.
  - Shell: `shell/nav.ts:78-91`, two Stock entries (E7.5 only).
  - **Not touched:** `masters.ts`, `product/style.ts`, `access.ts`, `warehouse/scan.ts`, `customer-return.ts`, the web order flow, warehouse picks.

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| Style and SKU | `packages/domain/src/product/style.ts:23-57` (`mrp`, `cost` in rupees, `hsn`, `status`), `:64-71` (`Sku`), `:74-90` (`skusOf`), `:93-99` (`parseSkuId`) | Seed (`data/seed/stock/styles.json`): Pace Tee MRP 2,499 / cost 820 / HSN 6109. Flex Jogger 3,299 / 1,120 / 6103. Arch Cap 1,299 / 380 / 6505. Classic tee is discontinued. |
| Styles store | `apps/web/src/modules/stock/styles/data.ts` (`styleRepo`, `useSkus`, `skuLabel`) | Label format "Pace Tee · Ember · M". |
| Scan lookup | `packages/domain/src/warehouse/scan.ts:6-11` (`findSkuByScan`, generic) | Finds exactly one, by code or id (any case) or by GTIN. |
| Ledger | `packages/domain/src/stock/ledger.ts:17-32` (`MOVEMENT_KINDS`), `:35-56` (`MovementSchema`), `:98-127` (`balances`, `onHand`), `:135-143` (`sellable`, store channel = ready), `:226-237` (`saleOut`), `:251-267` (`reverse`), `:272-297` (`validateMovementBatch`) | No conversion kind. `kindLabel` in `sku-detail.tsx:26` and `roll-detail.tsx:23` is generic, so a new kind shows as "Conversion". The stock reports kind filter maps `MOVEMENT_KINDS` (`reports-page.tsx:319`). |
| One-document posting pattern | `packages/domain/src/stock/adjustment.ts:28-42` (record, `nextAdjustmentNumber` via `nextNumber`), `:54-70` (movements), `:72-94` (`ownerAt`, `catalogueProblems`); web `stock/adjustments/data.ts:41-69` (`postAdjustment`: own promise queue, create record, `ledgerRepo.append`, remove the record if the ledger refuses) | Conversions copy this pattern. `ledgerRepo.append` runs the negative guard in its own queue (`stock/ledger/data.ts:43-48`). |
| Till sale | `packages/domain/src/sales/pos-sale.ts:18` (`SaleLine` with `listPrice?`), `:31-54` (`SaleInput`, `SaleContext`), `:68-107` (`priceSaleLines`: member price / MRP / offers), `:109-199` (`planSale`: merges by SKU, tenders, stock per line, `saleOut` across bin rows, `validateMovementBatch`) | Prices are rupees with 2 decimals. |
| Till web | `selling/till/data.ts:41` (sale line schema), `:107-160` (`sell`: plan → ledger → sale → invoice lines per sale line with style HSN), `till-page.tsx:33` (`CartLine`), `:160-175` (`add`, `addByCode` with `findSkuByScan`), `sale-view.tsx:55-56,83` (total, "saved" from `listPrice`) | |
| GST | `packages/domain/src/sales/gst.ts:217-240` (`splitGst`, per piece, paise), legacy band 5%/18% at ₹2,500 a piece (`:212-215`) | The price of each child decides its slab, so GST per child matters. |
| Returns | `domain/sales/customer-return.ts:230` (`price(skuId)` = the **first** order line with that SKU), `till/returns.ts:32-40` (`returnOrderOf`, returned qty per SKU) | So a sale with two lines for one SKU would refund the wrong price. Hence R4. |
| Valuation | `finance/valuation.ts:9-14` (`CostEvent` kinds receipt / transferIn / landed / capitalisation / issue), `:43-89` (`averageCosts`), `:92-113` (`cogs`; standard fallback `:36-40`) | No builder emits `issue` events. Sales do not lower an average, so conversions add only the output events. |
| Posting | `finance/post-stock.ts:16-50` (`buildDraft`), `:65-92` (`postGroups`); web `money/posting.ts:70-100` (`PostingData`, optional stores), `:123-124` (`sourceHref`), `:150-178` (`costEventsOf`), `:182-345` (`pendingPostings`; stock groups `:316-345`), loader `~:420-440` | |
| Stock value | `money/landed-costs/data.ts:64-79` (`ValuationInputs`), `:81-138` (`costEvents`), `:144` (`valuation`); `landed-costs/stock-value.tsx:34` (builds the inputs) | Second cost-event builder; it must match the first. |
| Chart | `finance/books.ts:66` (1300 Inventory finished goods), `:98` (1330 Work in progress) | No new account. |
| Money helpers | `finance/money.ts:42` (`toMinor`), `:79-99` (`allocateUnits`: largest remainder, ties to the earlier part, exact sum) | Used for both splits. |
| Permissions | `access.ts:41-42` (HEAD_OFFICE, BUYERS), `:69` (`stock.adjust`), `:70` (`style.manage`) | E7 adds none. |
| Page kit | `packages/ui/CATALOG.md:374-414` (`RecordGate`/`gateFor`, `ListScreen`, `useZodForm`, `FormScreen`), `:53` (`SelectFilter`), rules `:416-419` (no raw table/button/input/select) | |
| Stock nav | `apps/web/src/shell/nav.ts:78-91` (12 children) | E7 adds "Bundles" and "Conversions". |
| Seed stock (ready, `co-in`) | `data/seed/stock/*movements.json` | Pace Tee Ember M: Bhiwandi 14, Bandra 3. Pace Tee Bone M: Bhiwandi 29. Flex Jogger Sage M: Bhiwandi 17, Bandra 13. The test writer reads the exact figures from the seed. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

Input is trimmed before every check. `*Problem(s)` functions return sentences in the order listed. Money prints as `₹` + `toLocaleString("en-IN", {minimumFractionDigits: 2, maximumFractionDigits: 2})`. "Label" means `skuLabel` ("Pace Tee · Ember · M").

- **R1 Bundle record** (`bundleProblems(draft, {styles, bundles})` in `product/bundle.ts`).
  - `BundleSchema = {id, createdAt, updatedAt, code, name, price, skuIds: string[], status: "active" | "discontinued"}`. `price` is in rupees.
  - Blank name: **"Enter a name for the bundle."**
  - The code is upper-cased first. It must match `^BND-[A-Z0-9]+(-[A-Z0-9]+)*$`, else **"Use BND- followed by capital letters, digits and single hyphens."**
  - Code used by another bundle: **"Another bundle already uses BND-RUN-KIT."**
  - Fewer than 2 children: **"A bundle needs at least 2 items."** More than 10: **"A bundle holds at most 10 items."**
  - A child listed twice: **"Pace Tee · Ember · M is listed twice. A bundle holds one of each item."** (FQ1)
  - A child that is not a SKU of an active style: **"ENZ-SS27-CLASSIC-TEE-BONE-M is not a SKU of an active style."**
  - Price not above 0, or more than 2 decimals: **"Enter a bundle price above ₹0 in rupees and paise."**
  - Price above the sum of child MRPs: **"The bundle price ₹6,000.00 is above the ₹5,798.00 MRP of its items. Sell at or below MRP."** The sentence is `"The bundle price <p> is above the <sum> MRP of its items. Sell at or below MRP."` (Legal Metrology: never above MRP.)
  - Because codes start with `BND-` and SKU codes start with `ENZ-`, the two can never be equal.
- **R2 Price split** (`bundleSplit(bundle, styles)` → `{skuId, unitPrice, listPrice}[]` in `skuIds` order).
  - Weights = each child's MRP in paise (`toMinor(style.mrp, "INR")`). Total = `toMinor(price, "INR")`.
  - Split with `allocateUnits` (largest remainder, ties to the earlier child). `unitPrice` = share / 100 and `listPrice` = child MRP.
  - The shares add up to the bundle price exactly. Members pay the same bundle price and no offer applies (FQ3).
  - Worked example `BND-RUN-KIT` "Run kit" ₹4,999.00 = Pace Tee Ember M (2,499) + Flex Jogger Sage M (3,299): shares 215,462 + 284,438 paise → **₹2,154.62 + ₹2,844.38**.
  - `BND-TEE-TRIO` "Tee trio" ₹5,999.00 = Pace Tee Ember M, Bone M, Charcoal M: **₹1,999.67, ₹1,999.67, ₹1,999.66**.
  - At price = MRP sum, every share equals its MRP.
- **R3 Bundle stock** (`bundleAvailable(bundle, ledger, locationId)`).
  - = min over children of `sellable(ledger, skuId, locationId, {channel: "store", ownerId: "co-in"})`. It is 0 when any child has 0.
  - The detail page shows it for each store: "Can sell now".
- **R4 Selling a bundle at the till** (`planSale`).
  - `SaleInput` gains `bundles?: {bundleId, qty}[]` and `SaleContext` gains `bundleOf?(id)`.
  - Each bundle × qty becomes R2 lines with `qty` = bundle qty and `bundleId`. Their prices skip `priceSaleLines`, so no member price and no offer.
  - **One line per SKU per sale.** If a SKU is both loose and in a bundle, or in two bundles: **"Pace Tee · Ember · M is already in this sale. Sell the bundle in a separate sale."** The till gives the same sentence when the item is added.
  - An unknown or discontinued bundle id: `Unknown item bnd-x`, the existing pattern.
  - Stock is checked per child with the existing sentences (`pos-sale.ts:167,179`). At the till, adding a bundle when `bundleAvailable` minus what is in the cart is below 1 gives the existing **"Only 0 ready at this store"**.
  - Movements are `saleOut` per child (`refType "pos-sale"`), so COGS posts per child unchanged.
  - The tax invoice has one line per child, with the child's HSN, description and share. Its tax is `splitGst` of that share under the child's rate rule.
  - Returns refund the child's share. Inspection is per child. A return puts the piece in `awaiting-inspection`, as today (FQ5).
  - The till scan: `findSkuByScan(code, skus) ?? findSkuByScan(code, activeBundles)`. A miss keeps **"No item with the code …"**.
- **R5 Conversion record** (`conversionProblems(draft, {places, skus, ledger})` in `stock/conversion.ts`).
  - `ConversionSchema = {id, number "CNV-000001", locationId, from: {skuId, qty}, outputs: {skuId, qty}[], extraCost (rupees), note, by, at, createdAt, updatedAt}`.
  - The kind is derived: 1 output → "Convert", 2-5 → "Split".
  - The place and SKUs use the `catalogueProblems` sentences (`adjustment.ts:82-94`): "Stock can be adjusted only at a warehouse or a store." and "<sku> is not a SKU in the style catalogue."
  - From quantity not a whole number above 0: **"Convert a whole number of pieces above zero."**
  - No output: **"Add at least one item to make."** More than 5: **"Split into at most 5 items."**
  - Output quantity not a whole number above 0: **"Make a whole number of pieces above zero of Pace Tee · Ember · M."**
  - Output = input: **"Pace Tee · Bone · M cannot be made from itself."**
  - Output listed twice: **"Pace Tee · Ember · M is listed twice. Raise its quantity instead."**
  - Extra cost below 0 or more than 2 decimals: **"Enter the extra cost in rupees and paise, zero or more."**
  - Not enough ready `co-in` stock (all bins): **"Only 29 Pace Tee · Bone · M are ready at Bhiwandi warehouse. Convert at most that."** The sentence is `"Only <n> <label> are ready at <place>. Convert at most that."`
  - Number: `nextNumber("CNV", existing)`.
- **R6 Conversion movements** (`conversionMovements(conv, ledger)`).
  - The new kind `"conversion"`, appended to `MOVEMENT_KINDS`.
  - A out: `ready`, owner `co-in`, taken from unbinned rows first, then bins in code order (as `pos-sale.ts:63`).
  - Each output in: `+qty`, `ready`, unbinned, owner `co-in`.
  - All carry `refType "conversion"`, `refId` = id and `reason "Conversion CNV-000001"`, and post in **one** `ledgerRepo.append`.
  - If the ledger refuses, the record is removed (the adjustments pattern).
  - No edit or cancel. A mistake is fixed with a conversion the other way (FQ10).
- **R7 Conversion cost and posting** (`finance/post-conversion.ts`).
  - Day = `dayOf(at)` (local, `post-stock.ts:13`). A value = `cogs(events, from.skuId, from.qty, "co-in", day, styles)`. Extra = `toMinor(extraCost)`. Total = A value + extra.
  - Output values = `allocateUnits(outputs.map(o => mrpMinor(o) × o.qty), total)`: by MRP × qty, largest remainder, exact (FQ7).
  - `conversionCostEvents(conversions, baseEvents, styles)` returns one `transferIn` event per output `{qty, valueMinor}`. Conversions are taken in `at` order, so a chain (B made, then B converted) uses B's new average.
  - `postConversion(conv, events, styles)` → `buildDraft("co-in", day, {type: "stock-conversion", id}, "Conversion CNV-000001", [["1300", total]], [["1300", aValue], ["1330", extra]])`. A zero extra drops its line.
  - No cost: refusal `"Conversion CNV-000001: No cost for <sku> on <day>"`.
  - Worked example, convert:
    - CNV-000001 at Bhiwandi: 2 × Pace Tee Bone M → 2 × Pace Tee Ember M, extra ₹50.00, with no cost event for Bone M, so the style cost ₹820 applies.
    - A = 164,000, total = 169,000 paise.
    - Journal: Dr 1300 ₹1,690.00 / Cr 1300 ₹1,640.00 / Cr 1330 ₹50.00.
    - Ember M event: qty 2, value 169,000.
    - Ledger: Bone M 29 → 27, Ember M 14 → 16.
  - Worked example, split: CNV-000002, 2 × Pace Tee Bone M → 1 × Pace Tee Ember M + 1 × Arch Cap Charcoal M, extra ₹30.00. Total 167,000. Weights 249,900 : 129,900 → **109,882 + 57,118**.
- **R8 Permission.**
  - Everyone who can open Stock sees bundles and conversions.
  - Add or edit bundles: `style.manage`. Post a conversion: `stock.adjust`.
  - Without the permission, there is no New/Edit button, and the form shows `ReadOnlyNotice` through `RecordGate`.
  - Selling follows `canSellAt`.
- **R9 Save behaviour** (as in E2 R10). Save and Post are never disabled except while pending (`FormScreen`). Refusals appear under the field or line, and nothing is written.

### 2.2 Constraints
- New stores `bundles` (v1, seed 2 rows) and `conversions` (v1, no seed). Both are audited as usual.
- `MOVEMENT_KINDS` gains `"conversion"`. Nothing else in `MovementSchema` changes.
- `SaleLine` gains `bundleId?: string`, and the till sale schema (`till/data.ts:41`) gains it as an optional field. `SaleInput.bundles?` and `SaleContext.bundleOf?` are optional, so every existing `planSale` caller and test compiles unchanged.
- `PostingData.conversions?` and `ValuationInputs.conversions?` are optional (the `jobberBills?` pattern).
- No dependency, no `@enzi/ui` component, no permission, no account, no change to `style.ts`, `scan.ts`, `access.ts` or `masters.ts`. Two nav entries (§7).
- Dates: `at = new Date().toISOString()`, day = `localToday` through `dayOf`. Never `toISOString().slice(0,10)`. No real personal names in seeds or fixtures.
- Developers never edit `*.edge.test.*`. Leave untouched lines of shared files exactly as they are (E6 retro).

### 2.3 Done when
1. All 5 stories are `[x]` with their commits.
2. The epic gate is green. E7 touches shared domain code (`ledger.ts`, `pos-sale.ts`) and money posting, so the **whole suite** (all 6 web chunks, domain, lint, typecheck, build) runs once (ADR-075 addenda 1 and 3).
3. The E7.5 e2e spec passes, and Pages is republished.
4. The founder approves.

### 2.4 Out of scope (YAGNI)
- Multi-packs of one SKU (3 × the same tee) (FQ1). Bundles with a quantity per child.
- Offers, member prices or offer codes on bundles (FQ3). A bundle GTIN or a bundle label (FQ11).
- Bundles on the website, web orders, the warehouse pick or the handheld (FQ4, E29).
- Stocked (pre-built) bundles, assemblies, unbuild.
- A conversion type master (P14), entered cost shares (FQ7), conversion of materials (fabric, trims), conversion at a factory.
- Editing, cancelling or reversing a conversion document (FQ10; a reverse conversion is the fix). Conversions of SG-owned stock.
- A conversions report. Inventory turns (S6C.9 → E22).

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Question | Demo default |
|---|---|---|
| D1 | Same item more than once in a bundle | No. A bundle holds 2-10 different items, one of each. |
| D2 | How the bundle price is shared | By MRP, exact to the paisa. |
| D3 | Offers and member price on bundles | None. The bundle price is final. |
| D4 | Where bundles sell | Store tills only. |
| D5 | Returning one item of a bundle | Allowed. Its share is refunded and it goes to inspection. |
| D6 | Extra cost on a conversion | Optional. It clears Work in progress (1330). |
| D7 | Cost spread over split outputs | By MRP × quantity. |
| D8 | Who converts | Head office (`stock.adjust`): founder, sourcing, finance. |
| D9 | State of converted goods | Ready. |
| D10 | Undo a conversion | Post a conversion the other way. No edit or cancel. |
| D11 | Bundle barcode | The `BND-…` code, typed or scanned. No GTIN. |

## 3. Data

### 3.1 Domain
- `packages/domain/src/product/bundle.ts` (new): `BundleSchema`, `bundleProblems` (R1), `bundleSplit` (R2), `bundleAvailable` (R3).
- `packages/domain/src/stock/conversion.ts` (new): `ConversionSchema`, `nextConversionNumber`, `conversionKind`, `conversionProblems` (R5), `conversionMovements` (R6).
- `packages/domain/src/stock/ledger.ts:17-32`: `"conversion"` appended to `MOVEMENT_KINDS`.
- `packages/domain/src/finance/post-conversion.ts` (new): `conversionCostEvents`, `postConversion` (R7). Type-only imports from `stock/conversion`.
- `packages/domain/src/sales/pos-sale.ts:18,31-54,109-199`: `SaleLine.bundleId?`, `SaleInput.bundles?`, `SaleContext.bundleOf?`, and the R4 expansion and one-line-per-SKU check.

### 3.2 localStorage keys and seeds
| Key | Status | Seed |
|---|---|---|
| `enzi:v1:bundles` (new, v1) | `Bundle` rows | 2 rows inline in `stock/bundles/data.ts`: `bnd-run-kit` BND-RUN-KIT "Run kit" ₹4,999 (Pace Tee Ember M, Flex Jogger Sage M); `bnd-tee-trio` BND-TEE-TRIO "Tee trio" ₹5,999 (Pace Tee Ember M, Bone M, Charcoal M) |
| `enzi:v1:conversions` (new, v1) | `Conversion` rows | none |
| `enzi:v1:stock-movements` (existing) | may hold `kind "conversion"` | unchanged |
| till sales (existing, unchanged version) | lines may carry `bundleId` | unchanged |

The seeds stay inline (the E6 images pattern), so `data/seed/*.json` and the seed count pins do not change.

### 3.3 Web data
- `apps/web/src/modules/stock/bundles/data.ts` (new): `bundleRepo`, `bundleHooks`, `useSaveBundle()` (runs `bundleProblems`), `bundleHref(id)`.
- `apps/web/src/modules/stock/conversions/data.ts` (new): `conversionRepo`, `conversionHooks`, `postConversion(draft)` (own promise queue, R5, then create + `ledgerRepo.append`, and remove the record on a refusal), `usePostConversion()`, `conversionHref(id)`.
- `money/posting.ts`: `PostingData.conversions?`; the loader reads `conversionRepo`; `costEventsOf` appends `conversionCostEvents`; `pendingPostings` adds one source per unposted conversion (`add("stock-conversion", id, "Conversion CNV-…", day, "co-in", …)`); `sourceHref("stock-conversion", id)` → `/stock/conversions/view?id=…`. The movement-group loop ignores `kind "conversion"` (it already lists the kinds it takes).
- `money/landed-costs/data.ts`: `ValuationInputs.conversions?`; `costEvents` appends `conversionCostEvents`. `stock-value.tsx` passes the conversions.

### 3.4 Migration
None. Every new field is optional, and the new stores start from their seed. Old browsers get the bundle seed on first read, and "Reset demo" restores it.

## 4. Screens (page kit only; no raw table, button, input or select)

### 4.1 Bundles list (`/stock/bundles`, `ListScreen`)
- Columns: Code, Name, Items (count), Price, MRP of items, Status.
- `SelectFilter` "Status" (All, Active, Discontinued).
- "New bundle" button with `style.manage`. A row links to the detail.

### 4.2 Bundle form (`/stock/bundles/edit`, `FormScreen` + `useZodForm`, `RecordGate` for edit)
- Fields: Code `b-code`, Name `b-name`, Price (₹) `b-price`, Status.
- Items: one row per child. An `Input` "Item code" resolved with `findSkuByScan` over active-style SKUs (code, id or GTIN), showing the label and MRP. Then "Add an item" and "Remove <label>".
- A live line: "MRP of items ₹5,798.00".
- R1 refusals under the fields. Save toast **"Bundle BND-RUN-KIT saved."**

### 4.3 Bundle detail (`/stock/bundles/view`, `gateFor`)
- Facts: code, name, price, status.
- `SimpleTable` "Items": item, MRP, share of the bundle price (R2), with a footer total equal to the price.
- `SimpleTable` "Can sell now": one row per store (R3).
- "Edit" with `style.manage`.

### 4.4 Till (`selling/till/till-page.tsx`)
- `addByCode` resolves SKUs first, then active bundles (R4).
- The cart shows a bundle as one row "Run kit × 1 · ₹4,999.00" with its items listed under it. + and − change the bundle quantity.
- R4 refusals in the existing note line. Everything else is unchanged.

### 4.5 Sale view (`selling/till/sale-view.tsx:83`)
- A line with `bundleId` reads "… · in Run kit". The total and "saved" are unchanged in logic: "saved" now includes the bundle saving through `listPrice`.

### 4.6 Conversions list (`/stock/conversions`, `ListScreen`)
- Columns: Number, Date, Kind (Convert or Split), Place, From (label × qty), Makes (labels × qty), Extra cost, By.
- `SelectFilter` "Place". "New conversion" with `stock.adjust`.

### 4.7 Conversion form (`/stock/conversions/new`, `FormScreen`)
- Place `cv-place` (`Select`: warehouses and stores).
- From item code `cv-from` (`findSkuByScan`), with "Ready here: 29". Quantity `cv-qty`.
- Makes: rows of item code + quantity, with "Add an item to make" (up to 5).
- Extra cost (₹) `cv-extra`, with the hint **"Printing or relabelling paid for this job. It clears Work in progress."** Note `cv-note`.
- Submit **"Post conversion"**. R5 refusals under the fields. Toast **"Conversion CNV-000001 posted."** It then opens the detail.

### 4.8 Conversion detail (`/stock/conversions/view`, `gateFor`)
- Facts: number, kind, place, date, by, note, extra cost.
- `SimpleTable` "Stock moved": the `conversion` movements (item, bin, qty ±).
- A Money line: the journal link when posted, else **"Waiting for the next Money posting run."**

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-140: A bundle is a virtual kit in its own store; stock = min of its children; never priced above MRP (E7, 2026-12-22).**
  - Store `enzi:v1:bundles`. A bundle has 2-10 distinct child SKUs, one of each, and no stock of its own.
  - Code `BND-…`, scanned through the shared `findSkuByScan`.
  - Price ≤ the sum of child MRPs. Split over children by MRP with `allocateUnits`, exact to the paisa.
  - Multi-packs of one SKU wait for the founder (FQ1).
- **ADR-141: The till sells a bundle as child sale lines; one line per SKU per sale (E7, 2026-12-22).**
  - Each child line carries `bundleId`, its share and its MRP as `listPrice`. No member price or offer applies.
  - Ledger, COGS, tax invoice (GST per child HSN), credit note and returns are unchanged and work per child.
  - A sale may not hold one SKU twice, because returns price by SKU (`customer-return.ts:230`).
- **ADR-142: Convert and split are one conversion document with a new `conversion` movement kind; no type master (E7, 2026-12-22).**
  - 1 output = convert, 2-5 = split. It takes ready `co-in` stock out and puts the outputs in as ready, unbinned, in one ledger batch.
  - Never edited or cancelled. Corrected by a conversion the other way.
  - Permission `stock.adjust`.
- **ADR-143: Conversion cost is carried at the input's average plus extra cost, spread by MRP × qty, valued by Money (E7, 2026-12-22).**
  - Money values the input with `cogs` on the local day (style cost fallback). It adds the extra cost and allocates the total over the outputs by MRP × qty, exact to the paisa.
  - The outputs become `transferIn` cost events in both cost-event builders.
  - Journal Dr 1300 / Cr 1300 (input value) / Cr 1330 (extra cost) (FQ6).

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`.
"L(…)" = one foreground light run: `source /g/enzi-locks-take.sh; nice -n 19 <cmd> --maxWorkers=1; rc=$?; rmdir /g/enzi-locks/light-$SLOT; exit $rc`.
"H(name, …)" = one foreground heavy run: `source /g/enzi-heavy-take.sh <name>; <cmd>; rc=$?; source /g/enzi-heavy-release.sh; exit $rc`.
Thin route files under `apps/web/app/(console)/stock/{bundles,conversions}/` and the developer's own `*.test.*` files do not count toward the 5-file limit. Each story runs on the rebased branch right before its merge (ADR-075 addendum 2). Edge tests: about 10-20 per story, aimed at R1-R7.

### E7.1 Bundles: domain rules and list / form / detail screens (L)
- **Files:**
  - `packages/domain/src/product/bundle.ts` (new)
  - `apps/web/src/modules/stock/bundles/data.ts` (new, with the 2 seed rows)
  - `apps/web/src/modules/stock/bundles/bundles-list.tsx` (new)
  - `apps/web/src/modules/stock/bundles/bundle-form.tsx` (new)
  - `apps/web/src/modules/stock/bundles/bundle-detail.tsx` (new)
  - routes `app/(console)/stock/bundles/{page,edit/page,view/page}.tsx`
  - own tests `product/bundle.test.ts`, `stock/bundles/bundles.test.tsx`.
- **AC:**
  1. `bundleProblems` gives each R1 sentence in order. Blank → name first. `bnd-run kit` → the code sentence. A duplicate code, 1 item, 11 items, a repeated child, a classic-tee child, price 0 or 4999.001, and price 5,798.01 over a 5,798.00 MRP each give their sentence. Price = MRP sum is accepted.
  2. `bundleSplit` gives the R2 worked examples (Run kit 2,154.62 + 2,844.38; Tee trio 1,999.67 / 1,999.67 / 1,999.66). For any price, the shares sum to it exactly and none is negative.
  3. `bundleAvailable` = min over children at a store, and 0 when one child has none or only held / reserved stock.
  4. The list shows the 2 seed bundles. The Status filter works. A sourcing user creates "BND-SET-A" with two items found by code and by GTIN, and sees toast "Bundle BND-SET-A saved.". Edit keeps the id.
  5. The detail shows the items with shares and a total equal to the price, and "Can sell now" per store from the seed ledger.
  6. A store user and a finance user see no New / Edit. The edit URL shows the read-only notice.
  7. No raw `table` / `button` / `input` / `select` in the new files. Every existing stock test passes unchanged.
- **Verify:** L(`cd packages/domain && npx vitest run src/product`), then L(`cd apps/web && npx vitest run src/modules/stock/bundles src/modules/stock/styles`) + dstd + std
- **Deps:** none. **First tool:** lines given (`scan.ts:6-11`, `money.ts:79-99`, `ledger.ts:135-143`, CATALOG `:374-414`).

### E7.2 Conversion domain, `conversion` movement kind and the posting rule (M)
- **Files:**
  - `packages/domain/src/stock/conversion.ts` (new)
  - `packages/domain/src/stock/ledger.ts:17-32`
  - `packages/domain/src/finance/post-conversion.ts` (new)
  - own tests `stock/conversion.test.ts`, `finance/post-conversion.test.ts`.
- **AC:**
  1. `conversionProblems` gives each R5 sentence: wrong place kind, unknown SKU, qty 0 or 1.5, no outputs, 6 outputs, output qty 0, output = input, repeated output, extra −1 or 0.001, and the "Only 29 … ready at Bhiwandi warehouse" sentence (bins counted, held not counted).
  2. `conversionMovements` for the R7 convert example gives −2 Bone M (taken unbinned first, then bins in code order) and +2 Ember M ready unbinned, all `kind "conversion"`, `refType "conversion"`, owner `co-in`, reason "Conversion CNV-000001". `validateMovementBatch` accepts them on the seed-like fixture.
  3. `MOVEMENT_KINDS` contains `"conversion"` once, and `MovementSchema` accepts it.
  4. `postConversion` gives the R7 journals exactly (convert: 169,000 / 164,000 / 5,000; extra 0 → two lines Dr 1300 / Cr 1300). A missing cost gives the refusal sentence.
  5. `conversionCostEvents` gives the split example values 109,882 + 57,118 (sum = total). A chain (Bone → Ember, then Ember → Arch Cap later) values the second input at Ember's new average.
  6. Every existing domain test passes unchanged (ledger-sale, ledger-consumption, reverse).
- **Verify:** L(`cd packages/domain && npx vitest run`) (whole domain suite: `ledger.ts` is shared, addendum 3), then L(`cd apps/web && npx vitest run src/modules/stock/reports src/modules/stock/sku src/modules/stock/ledger`) + dstd
- **Deps:** none (parallel with E7.1). **First tool:** lines given (`adjustment.ts:28-94`, `valuation.ts:36-113`, `post-stock.ts:13-92`, `pos-sale.ts:63`).

### E7.3 Till sells bundles: child lines, one line per SKU, GST and returns per child (M)
- **Files:**
  - `packages/domain/src/sales/pos-sale.ts:18,31-54,109-199`
  - `apps/web/src/modules/selling/till/data.ts:41,107-160`
  - `apps/web/src/modules/selling/till/till-page.tsx:33,160-176` (and the cart rows)
  - `apps/web/src/modules/selling/till/sale-view.tsx:83`
  - own test `apps/web/src/modules/selling/till/bundles.test.tsx`.
- **AC:**
  1. `planSale` with `bundles: [{bundleId: "bnd-run-kit", qty: 2}]` gives two lines (Pace Tee Ember M qty 2 @ 2,154.62, Flex Jogger Sage M qty 2 @ 2,844.38, each with `bundleId` and `listPrice` = MRP), total 9,998.00, and `saleOut` per child.
  2. A member customer and a live offer code leave bundle prices unchanged. Loose lines still get them.
  3. A loose Pace Tee Ember M plus the Run kit, or Run kit plus Tee trio, gives the R4 "already in this sale" sentence, and nothing is written.
  4. At the Bandra till, typing `BND-RUN-KIT` (any case) adds the bundle row. A discontinued bundle code gives "No item with the code …". Adding beyond `bundleAvailable` gives "Only N ready at this store".
  5. The stored tax invoice has one line per child with the child HSN (6109, 6103) and unit price = share. Each line's tax = `splitGst(share, hsn, …)`.
  6. A counter return of the Pace Tee from a Run kit sale refunds ₹2,154.62 as store credit, and the piece goes to `awaiting-inspection`.
  7. The sale view shows "in Run kit". Every existing till, return and pos-sale test passes unchanged.
- **Verify:** L(`cd packages/domain && npx vitest run src/sales`), then L(`cd apps/web && npx vitest run src/modules/selling/till src/modules/selling/customer-returns src/modules/selling/tax-invoices`) + std
- **Deps:** E7.1 merged (`bundleRepo`, `bundleSplit`). Same developer as E7.1.

### E7.4 Conversion screens: list, one form for convert and split, detail (M)
- **Files:**
  - `apps/web/src/modules/stock/conversions/data.ts` (new)
  - `apps/web/src/modules/stock/conversions/conversions-list.tsx` (new)
  - `apps/web/src/modules/stock/conversions/conversion-form.tsx` (new)
  - `apps/web/src/modules/stock/conversions/conversion-detail.tsx` (new)
  - routes `app/(console)/stock/conversions/{page,new/page,view/page}.tsx`
  - own test `stock/conversions/conversions.test.tsx`.
- **AC:**
  1. A finance user converts 2 Pace Tee Bone M → 2 Pace Tee Ember M at Bhiwandi with extra ₹50. Toast "Conversion CNV-000001 posted.". The detail shows kind Convert and the two movements. The SKU levels read 27 and 16.
  2. A split into 2 items shows kind Split. A 6th "Add an item to make" is refused with the R5 sentence.
  3. Each R5 refusal shows under its field and writes nothing (no record, no movement). Converting 30 Bone M gives the "Only 29 …" sentence.
  4. When the ledger append refuses (a concurrent post took the stock), the record is removed and the sentence is shown.
  5. Two posts in a row get CNV-000001 and CNV-000002 (queue, no gap).
  6. A store or warehouse user sees the list and detail but no "New conversion", and `/new` shows the read-only notice.
  7. The detail shows "Waiting for the next Money posting run." when unposted. Every existing adjustments and ledger test passes unchanged.
- **Verify:** L(`cd apps/web && npx vitest run src/modules/stock/conversions src/modules/stock/adjustments src/modules/stock/ledger src/modules/stock/sku`) + std
- **Deps:** E7.2 merged. Same developer as E7.2.

### E7.5 Money posts conversions, stock value carries their cost, Stock nav entries, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/money/posting.ts` (`:70-100`, `:123-124`, `:150-178`, `:182-345`, loader `~:420-440`)
  - `apps/web/src/modules/money/landed-costs/data.ts:64-138`
  - `apps/web/src/modules/money/landed-costs/stock-value.tsx:34`
  - `apps/web/src/shell/nav.ts:78-91` ("Bundles" after "Styles and sizes", "Conversions" after "Adjustments")
  - `apps/web/e2e/e7-bundles-conversion.spec.ts` (new)
  - own test `apps/web/src/modules/money/conversion-posting.test.ts`.
- **AC:**
  1. With CNV-000001 stored, Money pending shows "Conversion CNV-000001" with the R7 journal for `co-in` on the local day. After posting, it is gone from pending, and the detail links the journal.
  2. A conversion whose input has no cost shows as an exception with the refusal and a link to the conversion.
  3. Stock value: after the conversion, Pace Tee Ember M's average includes the 169,000 event. The total stock value changes by exactly +5,000 paise (the extra cost) against the same data without the conversion. Posting and stock value use the same events.
  4. Bundle sales post COGS per child under the existing "COGS <sale>" sources (no new source).
  5. Stock nav has 14 children in the §7 order. Every other money test passes unchanged.
  6. e2e (one spec), happy path:
     - sourcing: Stock → Bundles shows Run kit; create "BND-DUO" from two codes; its detail shows shares summing to the price;
     - store user at the Bandra till: `BND-RUN-KIT` → cart row "Run kit"; complete the sale; the sale view shows two lines "in Run kit"; the invoice has two HSN lines;
     - finance: Stock → Conversions → New: 2 Pace Tee Bone M → 2 Pace Tee Ember M at Bhiwandi, extra 50 → "Conversion CNV-000001 posted.";
     - Money → posting shows "Conversion CNV-000001"; post it; the journal is Dr 1300 1,690.00 / Cr 1300 1,640.00 / Cr 1330 50.00.
  7. e2e key refusals:
     - bundle price above MRP → the R1 MRP sentence;
     - till: Pace Tee Ember M loose, then `BND-RUN-KIT` → "Pace Tee · Ember · M is already in this sale. Sell the bundle in a separate sale.";
     - converting 999 pieces → the "Only … ready" sentence;
     - a store user sees no "New conversion".
- **Verify:** L(`cd apps/web && npx vitest run src/modules/money src/shell src/modules/stock/conversions`) + std. Then H(e7-e2e, `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e7-bundles-conversion.spec.ts e2e/selling-till.spec.ts e2e/money-posting.spec.ts e2e/e9-opening-shrinkage-close.spec.ts e2e/stock-views.spec.ts --workers=1`). Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E7.2 and E7.4 merged (same developer). The e2e run waits for E7.1 and E7.3 to be merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E7.1 (L) | E7.2 (M) | both merged |
| 2 | E7.3 (M) | E7.4 (M) | both merged |
| 3 | (free: no story) | E7.5 (L): unit part, then the e2e | epic gate, founder approval |

Points: **A 5** (E7.1, E7.3) · **B 7** (E7.2, E7.4, E7.5). A gap of 2 is accepted: E7.5 reuses E7.2's posting API and E7.4's store, so it stays with B (soft rule). Moving it to A would hand-off context for no time gain, because it cannot start before E7.4 merges.

Why this split:
- E7.1 and E7.2 share no file and no API, so wave 1 has two writers.
- E7.3 needs E7.1's `bundleRepo` and `bundleSplit`, so it goes to A (soft rule, context).
- E7.4 needs E7.2's domain, so it goes to B.
- `nav.ts` is edited **once**, in E7.5, so the nav pins change once and no two developers touch it.
- One heavy job at a time: only E7.5's build and e2e, then the epic gate.

**File ownership** (no file in two queues):
- **A:** `product/bundle.ts`, `stock/bundles/*`, bundle routes, `sales/pos-sale.ts`, `selling/till/data.ts`, `selling/till/till-page.tsx`, `selling/till/sale-view.tsx`.
- **B:** `stock/conversion.ts`, `stock/ledger.ts`, `finance/post-conversion.ts`, `stock/conversions/*`, conversion routes, `money/posting.ts`, `money/landed-costs/data.ts`, `money/landed-costs/stock-value.tsx`, `shell/nav.ts`, `e2e/e7-bundles-conversion.spec.ts`.

**Cross-developer deps:** E7.5's e2e (B) needs E7.1 and E7.3 (A).

## 7. Spec changes (for the test writer; developers do not edit these)
**Changed:**
- `apps/web/src/shell/nav.test.ts:52-65` (E7.5): Stock has 14 children: Overview, Styles and sizes, **Bundles**, Locations, Transfers, Moves within a place, Adjustments, **Conversions**, Counts, Stock levels, Replenishment, Inspection, Fabric rolls, Reports. Hrefs `/stock/bundles`, `/stock/conversions`.
- `apps/web/src/shell/nav-stock.edge.test.tsx:32` (E7.5): the same list.

**Unchanged on purpose (checked):**
- `stock/ledger-consumption.edge.test.ts:14-15` and `ledger-sale.edge.test.ts:24-26`: they pin uniqueness and membership, not the count.
- `stock/reports/reverse-page.edge.test.tsx:206-209`: it loops over `MOVEMENT_KINDS`, and a `conversion` movement reverses like any other.
- `sku-detail.tsx:26` and `roll-detail.tsx:23`: generic `kindLabel`, so the new kind reads "Conversion" with no edit.
- Seed pins (`data/seed/seed.test.ts`, `seed.edge.test.ts`, `pos-sales-seed.edge.test.ts:84`): no seed JSON changes. Bundles are seeded inline and conversions are empty.
- Style and `skusOf` tests: `style.ts` is untouched.
- Till, return, tax-invoice and `planSale` tests: carts without bundles plan exactly as before. `bundleId` is absent on every existing line.
- `e2e/selling-till.spec.ts`, `e2e/money-posting.spec.ts`, `e2e/e9-opening-shrinkage-close.spec.ts`: no seeded conversions, so the pending postings and stock values are unchanged.

**Docs the orchestrator updates at epic close (not tests):**
- `docs/benchmark/census/ginesys/gap-matrix.md`:
  - `:42` I5 → HAVE (`/stock/bundles`, ADR-140/141)
  - `:43` I6 → HAVE (`/stock/conversions`)
  - `:44` I7 → HAVE (same screen, 1 → 5)
  - `:78` P14 → N/R (kind derived, no master, ADR-142)
  - `:227` E7 row: done, with cuts FQ1/FQ4.
- `docs/plan.md`:
  - `:996` S6C.8: built by E7; one of each child, till only;
  - `:1018` S6D.9: built by E7 as convert + split, extra cost to 1330 (ADR-143);
  - `:999` S6C.11: "sell a bundle" is covered by the E7 e2e.
- `docs/tracks/track-I-inventory.md:17`: E7 done. Track I complete.

**Web chunks for the per-story runs:** stock (bundles, conversions, adjustments, ledger, sku, reports), selling (till, customer-returns, tax-invoices), money, shell. The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Do you sell multi-packs of the **same** item (for example 3 identical tees for one price)? That needs per-piece prices that don't divide evenly, and it changes how returns are refunded. | D1: no. A bundle has 2-10 different items, one of each. A "trio" is three colours. |
| FQ2 | When a bundle sells, its price is shared between the items in proportion to their MRP (this decides GST and the refund on a return). Is that right, or do you want to set each item's share yourself? | D2: by MRP, exact to the paisa. |
| FQ3 | Should members' prices or offer codes also cut a bundle's price? | D3: no. The bundle price is already the deal. |
| FQ4 | Should bundles also sell on the website (as sets where the customer picks a size per piece)? | D4: store tills only for now. The website comes with E29. |
| FQ5 | If a customer returns one item from a bundle, is refunding that item's share fine? | D5: yes. The item goes to inspection like any return. |
| FQ6 | A conversion can add an extra cost (printing, relabelling). Is that paid through a jobber bill (so it clears Work in progress), or in some other way? | D6: optional extra cost that clears Work in progress (1330). |
| FQ7 | When one item is split into several, its cost is shared by MRP × quantity. Is that fair, or do you want to type the shares? | D7: by MRP × quantity. |
| FQ8 | Who may convert stock: only head office, or also the warehouse? | D8: head office only (founder, sourcing, finance). |
| FQ9 | Should converted goods be checked by quality before they can be sold? | D9: no, they are ready at once. |
| FQ10 | If a conversion is wrong, is posting a conversion the other way enough, or do you need a cancel button? | D10: convert back. No edit or cancel. |
| FQ11 | Does a bundle need its own barcode label (GTIN), or is the BND code enough? | D11: the BND code, typed or scanned. |

## 9. Retrospective
(Empty until the epic is built and approved.)
