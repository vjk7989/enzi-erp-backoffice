# Epic E2: Tax master (HSN codes, GST rate by date, ITC eligibility, bulk update with an effective date)

Status: inception done (2026-12-18). **Approved by the founder 2026-12-19.** Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track I, first epic, ADR range 130-159 (`docs/tracks/track-I-inventory.md:5,11`).
Initiative row: `docs/bmad/initiative-back-office.md:59` (size **M** = 4-6 stories, depends on E1). This plan has **5 stories, 11 points**, so it stays inside M. E3 was planned at 14 points.
Founder answers that apply (`initiative-back-office.md` §5):
- Q2/Q3: own website and own stores only, so only own invoices and credit notes are taxed.
- Q7: no new library. E2 adds no dependency.
- ADR-075 is binding: list, form and dialog screens first. The only domain rules are the ones that keep the GST on an invoice right.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| Ginesys (`docs/benchmark/census/ginesys/notes-video1.md:69,114,170-173`) | Ginesys has 7 tax masters (HSN/SAC master, GST rate, tax region, tax group, tax rates, excise tariff, cess). The item form needs HSN/SAC ID, ITC eligibility (defaults to "Input Applicable") and Tax Group. The department/article fills HSN, and the user can override it. Our version keeps only an HSN master. Region comes from the GSTIN (E3), and the "tax group" is the rate rule on the HSN. |
| Gap matrix (`gap-matrix.md:71,80,222`) | P7 is "HSN + ITC eligibility on the item": PARTIAL, ITC missing on items. P16 is "HSN master, GST rate": PARTIAL. The slab rule is hard-coded in `splitGst`. The E2 target is "HSN master (code, slab rule, effective date); ITC eligibility per item/material; bulk HSN/GST update with preview". |
| Plan row S6C.7 (`docs/plan.md:995`) | "Pick styles by filter; set HSN and GST slab with an effective date; preview of changed rows; applied in one serial step with an audit line per style; sales use the rate effective on the sale date." |
| ENZI-ERP-V1 (`gh api`: D1 frd RULE-D1-27 and :149; E1 frd RULE-E1-30 and POL-tax.gst_rates :461; A1 frd RULE-A1-33) | Tax per line = `computeGst({hsn, price_incl, date, place_of_supply})`, "slabs by HSN and price band". The policy shape is `{by_hsn: [{hsn, slab, mrp_threshold?}], placeholder}`, and the adviser confirms the values (ASM-89). Masters are effective-dated, and a later version starts at or after the request instant, never in the past ("an answer already given for a past instant never changes"). We take the rule shape and the no-back-dating rule. We do not take versioned style or material records. |
| E1 (`docs/bmad/epics/e1-product-hierarchy.md:41-42,69,78-79`; ADR-066) | A department carries an `hsn` default and `itc` (3 values). A new style takes its HSN from the department, and the user can change it. The style shows ITC read-only. E1 handed "tax master, GST slabs, bulk HSN with effective date" to E2 (`:69`). |
| E3 (`docs/bmad/epics/e3-company-site-gstin.md`; ADR-100 to ADR-104) | State table, GSTIN store and `loadRegistrations()`. Invoices read the live list, and the code constant stays as the default argument (the pattern we copy for the rate rule). |

**Orchestrator rulings (decisions; the orchestrator confirms):**
- **(a) Dates live on the rate, not on the style.** A GST change is notified per HSN code from a date. So "bulk update with an effective date" means a **dated rate change on one or more ticked HSN codes**. Moving styles to another HSN code (a reclassification) takes effect at once (FQ3).
- **(b) Seed rates reproduce today's code exactly.** HSN 61xx/62xx is 5% up to ₹2,500 a piece before tax, else 18%. Every other code that styles sell is 18%. So every seeded invoice and every selling test keeps its numbers. The first version of each seeded rate starts on 2017-07-01 (GST start), so back-dated test invoices still find a rate.
- **(c) Cross-area edits (tell the owners in their inboxes):**
  - `packages/domain/src/sales/gst.ts:208-232` and `apps/web/src/modules/selling/tax-invoices/data.ts` (track F, E3). The change is small and additive: a default argument, plus a rate lookup in `build`.
  - `apps/web/src/modules/buying/materials/material-form.tsx` and `packages/domain/src/masters.ts:168` (track B, shared). Each gets one optional field and one check.
- **(d) The seed includes 6105, 6203 and 6211.** Existing tests and the E1 e2e save these codes (`setup-page.test.tsx:36`, `e1-product-hierarchy.spec.ts:18`, `department-form.edge.test.tsx:214`, `tax-invoices/data.edge.test.ts:277`). With them in the seed, no existing test changes.

## 1. Current code (what exists; do not build twice)

| What | Where | Note |
|---|---|---|
| ITC list and labels | `packages/domain/src/product/hierarchy.ts:5-11` | `ITC_ELIGIBILITY` = inputs, capital-goods, ineligible. `ITC_LABELS`: "Input tax credit allowed", "Capital goods", "Not allowed". |
| Department HSN + ITC | `hierarchy.ts:34-49` (`hsn` min 1, `itc` enum); `departmentDefaults` `:122-133` | E1, done. Seed: 11 departments, all `itc: "inputs"` (`apps/web/src/data/seed/stock/hierarchy.json`). |
| Style HSN | `packages/domain/src/product/style.ts:40` (`hsn` min 1, free text) | Seed: 24 styles, 10 codes (4202, 6103, 6104, 6109, 6110, 6115, 6201, 6212, 6217, 6505). |
| Material HSN | `packages/domain/src/masters.ts:168` (`hsn` optional) | Seed `materials.json`: 44 rows, 14 codes. No ITC field. |
| Department dialog | `apps/web/src/modules/stock/product-setup/level-dialog.tsx:36,42,64-83,140-148` | "HSN code" `lv-hsn` Input. **Local `ITC_LABELS` duplicate** ("Inputs", "Not eligible") that differs from the domain labels. |
| Style form / detail | `apps/web/src/modules/stock/styles/style-form.tsx:79,110,134,223,246-247`; `style-detail.tsx:112-113` | "HSN code" `s-hsn` Input, refilled from the department. ITC is read-only from the department. |
| Material form | `apps/web/src/modules/buying/materials/material-form.tsx:68,106,128,198-199` | "HSN code" `m-hsn` Input, optional. |
| GST rate rule (hard-coded) | `packages/domain/src/sales/gst.ts:208-232` (`APPAREL_HSN = /^6[12]/`, `APPAREL_5_LIMIT = 250000` paise, `splitGst`) | 5% when HSN is 61/62 and price/1.05 ≤ ₹2,500, else 18%. There are no dates. |
| Invoice and credit note build | `apps/web/src/modules/selling/tax-invoices/data.ts:74-98` (`build`), `:122-133` (`issueTaxInvoice`), `:143-158` (`issueCreditNote`) | `build` calls `splitGst(...).rate` only (`:78`) and does its own paise split. **A credit note recomputes the rate from today's rule and takes its HSN from the caller**, not from the invoice. |
| Callers | `selling/till/data.ts:143-154` (HSN from `style.hsn`), `selling/shipments/data.ts:118`, `selling/customer-returns/actions.ts:163`, `selling/till/returns.ts:118` | All go through `issueTaxInvoice` / `issueCreditNote`. |
| Seeded documents | `seed/selling/tax-invoices-pos.json`, `tax-invoices-web.json`, `credit-notes.json` | Stored with their rate (60 × 18, 3 × 5). They are never recomputed. |
| Input GST on purchases | none | POs and receipts carry no GST. Only import IGST (1410) and fee GST (1400) post. **So nothing reads ITC eligibility today** (that comes in E13/E22). |
| UI parts | `@enzi/ui`: `DataTable` with `selection {rowId,label,selected,onChange,canSelect?}` (`packages/ui/src/components/data-table.tsx:60-113`), `Checkbox`, `Dialog`, `Field`/`FieldHint`, `Select` | E2 adds no new ui component. |
| Permission | `packages/domain/src/access.ts:69` `style.manage` (buyers), `:101` `money.post` (finance, founder) | E2 adds no new permission. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

Input is trimmed before every check. The `*Problem` functions return the **first** failing sentence, or `null`.

- **R1 HSN code record.**
  - Code shape `^\d{4}(\d{2}){0,2}$` (4, 6 or 8 digits).
  - Empty: **"Enter the HSN code."**
  - Bad shape: **"Enter an HSN code of 4, 6 or 8 digits, like 6109."**
  - Already in the master (exact match): **"HSN 6109 is already in the tax master."** The sentence is `"HSN <code> is already in the tax master."`. Codes 6109 and 610910 may both exist; a lookup is always an exact match.
  - Blank description: **"Enter a description."** At most 120 characters: **"Use 120 characters or fewer."**
  - The code never changes after it is added (it is read-only in Edit). There is no delete.
- **R2 Rate rule.** Slabs: **0, 5, 18, 40** (demo default D2).
  - `{kind: "flat", rate}`.
  - `{kind: "band", low, high, upTo}`: `upTo` is whole rupees per piece **before tax**, and must be > 0. The low rate applies when `paise × 100 ≤ upTo × 100 × (100 + low)`, where `paise` is the tax-inclusive price of one piece. Otherwise the high rate applies.
  - Bad limit: **"Enter the price limit per piece in whole rupees, like 2500."**
  - `low ≥ high`: **"The rate up to the limit must be lower than the rate above it."**
  - Text shown everywhere (`rateText`): flat gives **"18%"**; band gives **"5% up to ₹2,500 a piece, else 18%"**.
  - Worked examples (band 5/18/2500; the split formula is unchanged from `data.ts:79-84`):
    - ₹2,625.00 → 26,250,000 ≤ 26,250,000, so 5%. Taxable ₹2,500.00, tax ₹125.00.
    - ₹2,625.01 → 18%.
    - ₹1,049 → 5%. Taxable ₹999.05, tax ₹49.95, CGST ₹24.97, SGST ₹24.98.
    - Flat 18 (HSN 4202): ₹1,180 → taxable ₹1,000, tax ₹180.
    - Flat 0: taxable = price, tax 0.
- **R3 Rate in force on a date.**
  - `rates` is a list of `{from: YYYY-MM-DD, rule}`, sorted by `from`, with each `from` used only once.
  - The rule on date D is the last entry with `from ≤ D`.
  - No entry: **"HSN 6109 has no GST rate on 30 Jun 2017."** The sentence is `"HSN <code> has no GST rate on <d MMM yyyy>."`.
  - "Next change" is the first entry with `from > today`. It is shown as "5% from 1 Apr 2027", or "None planned".
- **R4 Rate change (one or many codes, with a start date).**
  - No date: **"Choose the date the new rate starts."**
  - `from ≤ today`: **"A new rate starts tomorrow at the earliest (19 Dec 2026). Invoices already issued keep their rate."** The sentence is `"...earliest (<tomorrow>)..."`.
  - Same `from` as a change that has not started yet: the new rule **replaces** it (this is how a typo is fixed). An entry with `from ≤ today` is never edited or removed.
  - Otherwise the new entry is inserted in date order. A new code added through the UI gets one entry with `from: "2017-07-01"`.
  - Worked (today 2026-12-18):
    - 6109 + {from 2027-04-01, flat 5} gives 2 entries.
    - Adding again on 2027-04-01 with flat 18 gives still 2 entries, the second now 18.
    - {from 2026-12-18} is refused.
- **R5 HSN must be in the master** (style, department, and material when an HSN is given; also checked at sale).
  - Form: **"HSN 6111 is not in the tax master. Add it in Tax master first."**
  - Sale or credit: **"HSN 6111 is not in the tax master, so it cannot be taxed. Add it in Tax master first."**
  - The existing empty-field messages stay as they are ("Enter an HSN code", `level-dialog.tsx:83`, and the style form's own).
- **R6 Sales use the rate on the document date; credit notes copy the invoice.**
  - An invoice line's rate = `rateFor(ruleOn(code, invoice.date), unitPrice)`.
  - A credit-note line takes the **HSN and rate of the first line of the original invoice with the same SKU**. It does not use today's style HSN or today's rule.
  - Worked: 6109 changes to flat 5 from 2027-04-01. A ₹2,999 tee:
    - Invoice dated 2027-03-31: 18%. Taxable ₹2,541.53, tax ₹457.47 (CGST ₹228.73, SGST ₹228.74).
    - Invoice dated 2027-04-01: 5%. Taxable ₹2,856.19, tax ₹142.81 (CGST ₹71.40, SGST ₹71.41).
    - A credit note dated 2027-04-02 against the 31 March invoice stays at 18% and reverses ₹457.47.
- **R7 Move styles to another HSN code (at once).**
  - Input: `from` code, `to` code (both in the master), and an optional department.
  - The plan contains:
    - styles with `hsn === from` (and `departmentId` = the department, when one is picked);
    - departments with `hsn === from` (and only that department, when one is picked).
  - Materials are never moved.
  - Same code: **"Pick a different HSN code to move to."**
  - Empty plan: **"Nothing uses HSN 6109 in this choice."**
  - Worked:
    - 6109 → 6105 in Men tops moves 3 styles (pulse-tank, stride-long-sleeve, classic-tee) and 1 department (Men tops).
    - With no department it moves 7 styles (pace-tee, base-layer, the 3 above, aura-tee, glide-crop-tee) and 4 departments (Unisex tops, Men layers, Men tops, Women tops). Material GAR-PACE-TEE keeps 6109.
- **R8 ITC eligibility.**
  - One list and one set of labels (`ITC_LABELS`), used by the department dialog, style form, style detail and material form.
  - Materials gain optional `itc`. A new material defaults to "Input tax credit allowed". A material with no value reads as "Input tax credit allowed".
  - No posting reads it (E13/E22).
- **R9 Permission.**
  - Tax master changes (add, edit, change rate, move styles) need `money.post` (finance and the founder).
  - Everyone else sees the page read-only, with no ticks and no buttons, and the sentence **"Only finance and the founder can change the tax master."**
  - The HSN on a style or department stays under `style.manage` (E1). The HSN on a material follows the material form's existing permission.
- **R10 Save and toasts** (as in E3 R10).
  - The Save/Apply button is never disabled. Refusals appear under the field and nothing is saved. Closing never asks to discard changes.
  - History is the local-store audit trail.
  - Toasts:
    - **"HSN 6114 is added."**
    - **"HSN 6109 is saved."**
    - **"HSN 6109 changes to 5% from 1 Apr 2027."** For several codes: **"2 HSN codes change to 5% from 1 Apr 2027."**
    - **"3 styles and 1 department now use HSN 6105."** Plurals follow the counts, and a zero part is left out, as in "7 styles now use HSN 6105."

### 2.2 Constraints
- `splitGst(price, hsn, pos, reg)` keeps its signature. A 5th argument `rule: RateRule = legacyRule(hsn)` is added, and `legacyRule` is today's code. So the domain tests `gst.test.ts` and `gst.edge.test.ts` do not change.
- Existing schemas gain optional fields only. There are no store version bumps.
- E2 adds no dependency, no `@enzi/ui` component, no nav entry and no permission.
- Developers never edit `*.edge.test.*`.

### 2.3 Done when
1. All 5 stories are `[x]` with their commits.
2. The epic gate is green. Because E2 touches shared domain code and seeds, the **whole suite** (all 6 web chunks, domain, lint, typecheck, build) runs once (ADR-075 addendum 1).
3. The E2.5 e2e spec passes, and Pages is republished.
4. The founder approves.

### 2.4 Out of scope (YAGNI)
- SAC codes and services (E14), cess, excise, a tax-region or tax-group master, e-invoice.
- A per-style dated HSN change (FQ3).
- Moving material HSNs in bulk. A per-style ITC override (FQ5).
- Input GST on purchases and ITC posting (E13/E22). A GST report by HSN (E22).
- Deleting an HSN code. Editing or removing a rate that has started. Rate-history reports.
- A tax master card in Settings. A nav entry.

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Question | Demo default |
|---|---|---|
| D1 | Who edits the tax master | Finance and the founder (`money.post`). |
| D2 | Rate slabs | 0, 5, 18, 40. |
| D3 | Seeded rates | Apparel 61xx/62xx: 5% up to ₹2,500 a piece, else 18%. Fabrics and trims (5209, 5309, 6001, 6006, 5806-5808): 5%. Everything else: 18%. These are demo values that the adviser must confirm. |
| D4 | Moving styles to another code | Takes effect at once. |
| D5 | ITC on materials | Optional, read as "Input tax credit allowed". |

## 3. Data

### 3.1 Domain (`packages/domain/src/product/hsn.ts`, new)
- `ITC_ELIGIBILITY`, `ItcEligibility` and `ITC_LABELS` **move here** from `hierarchy.ts:5-11`. `hierarchy.ts` re-exports them, so imports do not change. `masters.ts` imports from `./product/hsn`. `hsn.ts` must import nothing from `masters.ts` or `sales/*` (no import cycle).
- `HSN_CODE = /^\d{4}(\d{2}){0,2}$/`, `GST_SLABS = [0, 5, 18, 40] as const`.
- `RateRuleSchema` = discriminated union on `kind` (`flat` | `band`). It refines R2.
- `HsnCodeSchema = {id, createdAt, updatedAt, code, description (1-120), rates: [{from: YYYY-MM-DD, rule}] (min 1, sorted, unique from)}`.
- Functions:
  - `rateFor(rule, price)`
  - `ruleOn(record, date)`: returns `{rule}` or `{problem}`
  - `rateText(rule)`
  - `nextChange(record, today)`
  - `hsnProblem(input, records)` (R1)
  - `rateChangeProblem(change, today)` (R2/R4)
  - `withRateChange(record, change)` (R4 merge)
  - `hsnUseProblem(code, records, "form"|"sale")` (R5)
  - `hsnMovePlan({from, to, departmentId?}, styles, departments)`: returns `{styles, departments}` or `{problem}` (R7)
- `gst.ts`: `legacyRule(hsn)` replaces the inline test at `:225`. `splitGst` takes `rule = legacyRule(hsn)` and uses `rateFor`.

### 3.2 localStorage keys and seeds
| Key | Status | Seed |
|---|---|---|
| `enzi:v1:hsn-codes` | **new**; repo `hsn-codes`, idPrefix `hsn` | `apps/web/src/data/seed/stock/hsn-codes.json`, 25 rows `{id: "hsn-<code>", code, description, rates: [{from: "2017-07-01", rule}]}`. No timestamps, like `hierarchy.json`. |
| `enzi:v1:materials` (existing) | unchanged version | no seed change; `itc` is optional. |

The 25 seed codes (band = 5/18/2500):
- **Band:** 6103 Men's suits, trousers and shorts, knitted · 6104 Women's suits, trousers and shorts, knitted · 6105 Men's shirts, knitted · 6109 T-shirts and vests, knitted · 6110 Sweatshirts and pullovers, knitted · 6115 Socks, knitted · 6201 Men's jackets and coats, woven · 6203 Men's suits and trousers, woven · 6211 Track suits and other garments, woven · 6212 Bras and supports · 6217 Other clothing accessories.
- **Flat 18:** 3215 Printing ink · 3923 Plastic packing · 4202 Bags and wallets · 4819 Cartons and paper boxes · 6505 Caps and hats · 9606 Buttons · 9607 Zips.
- **Flat 5:** 5209 Woven cotton fabric · 5309 Woven linen fabric · 5806 Narrow woven tape · 5807 Woven labels · 5808 Braids and cords · 6001 Pile knit fabric · 6006 Other knitted fabric.

Coverage: every HSN of `styles.json`, `hierarchy.json` and `materials.json`, plus 6105, 6203 and 6211 (ruling d).

### 3.3 Web data (`apps/web/src/modules/stock/tax/data.ts`, new)
`hsnRepo`, `hsnHooks` (`createEntityHooks("hsn-codes", hsnRepo)`), `loadHsnCodes(): Promise<HsnCode[]>`, `useHsnCodes()`.

### 3.4 Migration
None. The new store starts from the seed. Stored invoices and credit notes keep their rates. `itc` is optional on materials, and old rows parse.

## 4. Screens

### 4.1 `/stock/styles/tax` (thin route, `TaxMasterPage`)
- PageHeader:
  - eyebrow "Stock", title **"Tax master"**
  - subtitle **"HSN codes and their GST rates. Sales use the rate in force on the sale date."**
  - back link "Stock · Styles and sizes" → `/stock/styles`.
- `DataTable` aria-label **"HSN codes"**. Columns:
  - "HSN code" (mono)
  - "Description"
  - "Rate today" (`rateText`)
  - "Next change" ("5% from 1 Apr 2027" / "None planned")
  - "Used by" ("7 styles · 4 departments · 1 material" / "Not used")
  - button "Edit 6109".
- With `money.post`: row selection (checkbox label "Select 6109") and the actions:
  - "Add HSN code"
  - "Move styles"
  - "Change rate for N codes" (shown while N ≥ 1 rows are ticked).
- Add/Edit `Dialog` ("Add an HSN code" / "Edit 6109"):
  - "HSN code" `h-code` (read-only text in Edit)
  - "Description" `h-desc`
  - Add only:
    - "Rate" `h-kind` Select: "One rate" / "Lower rate up to a price"
    - "GST rate" `h-rate` Select: 0%, 5%, 18%, 40%
    - or, for the band: "Rate up to the limit" `h-low`, "Rate above the limit" `h-high`, "Price limit per piece, before tax, in rupees" `h-upto`.
  - Edit shows "Rate history", one line per entry: "From 1 Jul 2017: 5% up to ₹2,500 a piece, else 18%".
- Read-only: R9 sentence, no selection, no buttons.
- Styles list (`styles-list.tsx:168-179`): an outline button link **"Tax master"**, shown to every role (outside the `manage` block).

### 4.2 Change-rate dialog
- Title "Change the GST rate of 2 HSN codes" ("of HSN 6109" for one).
- Fields:
  - "Starts on" `r-from` (date, default tomorrow)
  - `r-kind`, `r-rate` / `r-low` `r-high` `r-upto` (same labels as 4.1).
- Preview `DataTable` aria-label **"Rate change preview"**, columns: "HSN code", "Rate now", "New rate", "Styles".
- Buttons "Apply" and "Cancel". Apply writes one update per code (in series), then shows the R10 toast.

### 4.3 Move-styles dialog
- Title "Move styles to another HSN code".
- Fields:
  - "From HSN code" `mv-from`
  - "To HSN code" `mv-to` (Selects of master codes "6109 · T-shirts and vests, knitted")
  - "Department" `mv-dept` (default "Every department").
- Preview aria-label **"Move preview"**, columns: "Kind" (Style/Department), "Name", "Department", "Change" ("6109 → 6105").
- R7 refusals appear under `mv-to` / the preview.
- Buttons "Apply" and "Cancel".

### 4.4 Forms
- Style form `s-hsn`, department dialog `lv-hsn`, material form `m-hsn`: they stay text Inputs.
  - A known code shows a `FieldHint`: "T-shirts and vests, knitted · 5% up to ₹2,500 a piece, else 18%".
  - An unknown code is refused on save (R5).
- Department dialog `lv-itc` uses the domain `ITC_LABELS`, and its local copy is deleted.
- Material form gains "ITC eligibility" `m-itc` Select (3 domain labels, default "Input tax credit allowed").

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-130: HSN codes are a master with dated GST rate rules (E2, 2026-12-18).**
  - New store `enzi:v1:hsn-codes`. Each code has a description and a list of `{from, rule}`.
  - A rule is flat or a price band. The slabs are 0/5/18/40 (demo).
  - The seed reproduces today's hard-coded rule, so issued documents and tests do not change.
  - `splitGst` keeps that rule as its default argument (the E3 pattern).
  - Rates are demo values until the tax adviser confirms them.
- **ADR-131: Rates are never back-dated; issued documents keep their rate (E2, 2026-12-18).**
  - A rate change starts tomorrow at the earliest. A change on the same date that has not started replaces the earlier one.
  - Entries already in force are never changed.
  - Invoices use the rule in force on their date.
  - Credit notes copy the HSN and rate of the original invoice line.
  - Source: V1 RULE-A1-33 ("an answer already given never changes").
- **ADR-132: Moving styles to another HSN code takes effect at once (E2, 2026-12-18).**
  - The effective date of the bulk update lives on the HSN rate, not on the style. Styles carry no scheduled HSN.
  - The move covers styles and department defaults, but never materials.
- **ADR-133: One ITC list; materials carry ITC eligibility (E2, 2026-12-18).**
  - `ITC_ELIGIBILITY`/`ITC_LABELS` live in `product/hsn.ts`. Departments (E1) and materials (optional) use them.
  - Nothing posts from ITC until input GST is built (E13/E22).
- **ADR-134: The tax master is edited with `money.post` and lives at `/stock/styles/tax` (E2, 2026-12-18).**
  - It adds no permission and no nav entry. It is reached from the Styles list.
  - An HSN must be in the master before a style, department or material can save it, or a sale can tax it.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`. "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit. Heavy runs use `nice -n 19` and `--maxWorkers=1`. Each story runs on the rebased branch right before its merge (ADR-075 addendum 2). Edge tests: about 10-20 per story.

### E2.1 Domain HSN master, rate by date, seed and store (M)
- **Files:**
  - `packages/domain/src/product/hsn.ts` (new)
  - `packages/domain/src/product/hierarchy.ts:5-11` (move ITC out, re-export)
  - `packages/domain/src/sales/gst.ts:208-232`
  - `apps/web/src/data/seed/stock/hsn-codes.json` (new)
  - `apps/web/src/modules/stock/tax/data.ts` (new)
  - own tests `packages/domain/src/product/hsn.test.ts`, `apps/web/src/modules/stock/tax/hsn-seed.test.ts`.
- **AC:**
  1. §3.1 exports exist. The R1-R4 and R7 sentences come back as written.
  2. The R2 worked examples hold: 2625.00 → 5, 2625.01 → 18, 1049 → 5, flat 18 at 1180 → taxable 1000.
  3. `ruleOn` picks the last `from ≤ date`. Before 2017-07-01 it gives the R3 sentence. `nextChange` matches the R3 text.
  4. `withRateChange` follows the R4 worked example (insert in order; the same future date replaces).
  5. `hsnMovePlan` follows the R7 worked examples on the seed styles and departments.
  6. `legacyRule(h)` equals the seeded rule for every HSN used by `styles.json` and `hierarchy.json`. `splitGst` with no 5th argument gives the same rates as before.
  7. The seed has the 25 rows of §3.2, all parse, and every style, department and material HSN is in it. `hsnRepo` is `enzi:v1:hsn-codes`. `loadHsnCodes` returns 25 rows.
- **Verify:** `cd packages/domain && npx vitest run src/product src/sales/gst && cd ../../apps/web && npx vitest run src/modules/stock/tax src/modules/stock/product-setup` + dstd + std
- **Deps:** none. **First tool:** lines given.

### E2.2 Tax master page: list, add, edit (M)
- **Files:**
  - `apps/web/src/modules/stock/tax/tax-page.tsx` (new)
  - `apps/web/src/modules/stock/tax/hsn-dialog.tsx` (new)
  - `apps/web/app/(console)/stock/styles/tax/page.tsx` (new, thin)
  - `apps/web/src/modules/stock/styles/styles-list.tsx:168-179`
  - own test `apps/web/src/modules/stock/tax/tax-page.test.tsx`.
- **AC:**
  1. §4.1 labels and ids. 25 rows. The 6109 row reads "5% up to ₹2,500 a piece, else 18%" · "None planned" · "7 styles · 4 departments · 1 material".
  2. Add "6114", "Other garments, knitted", band 5/18/2500 saves, with the toast "HSN 6114 is added." Adding "6109" gives the R1 duplicate sentence. "61X9" gives the shape sentence. A blank description gives "Enter a description." In each refused case nothing is saved.
  3. Edit 6109: the code is read-only. A changed description saves, with "HSN 6109 is saved.". The rate history shows the one 2017 line.
  4. Band with low 18 and high 5 gives the R2 sentence.
  5. A store user sees the R9 sentence, no checkboxes and no buttons.
  6. The Styles list shows the "Tax master" link for a store user too.
- **Verify:** `cd apps/web && npx vitest run src/modules/stock/tax src/modules/stock/styles` + std
- **Deps:** E2.1 merged.

### E2.3 Sales tax from the master on the sale date; credit notes keep the invoice's HSN and rate (M)
- **Files:**
  - `apps/web/src/modules/selling/tax-invoices/data.ts:74-98,122-158`
  - own test `apps/web/src/modules/selling/tax-invoices/hsn-rates.test.ts`.
- **AC:**
  1. `build` takes each line's rate from `ruleOn(code, date)` through `loadHsnCodes()`. Every existing selling test and seeded number is unchanged, including the rates `[5,5,5,18,18,5]` (`data.edge.test.ts:295-297`).
  2. After 6109 gets {2027-04-01, flat 5}: a ₹2,999 tee dated 2027-03-31 is 18% (tax ₹457.47), and one dated 2027-04-01 is 5% (tax ₹142.81).
  3. A credit note dated 2027-04-02 against the 31 March invoice is 18% and carries the invoice line's HSN, even when the caller passes another HSN.
  4. A line whose HSN is not in the master is refused with the R5 sale sentence, and no number is used.
  5. `issueCreditNote`'s existing refusals and their order do not change.
- **Verify:** `cd apps/web && npx vitest run src/modules/selling src/modules/settings/gstins src/data` + std
- **Deps:** E2.1 (same developer). **First tool:** lines given.

### E2.4 HSN checked on style, department and material forms; ITC on materials (M)
- **Files:**
  - `apps/web/src/modules/stock/styles/style-form.tsx:79,110,134,246-247`
  - `apps/web/src/modules/stock/product-setup/level-dialog.tsx:36-42,64-83,140-148`
  - `apps/web/src/modules/buying/materials/material-form.tsx:68,106,128,198-199`
  - `packages/domain/src/masters.ts:168` (`itc: z.enum(ITC_ELIGIBILITY).optional()`)
  - own test `apps/web/src/modules/stock/tax/hsn-forms.test.tsx`.
- **AC:**
  1. Each of the three forms shows the §4.4 `FieldHint` for a known code.
  2. Each form refuses an unknown code ("6111") with the R5 form sentence and saves nothing. The existing empty-HSN messages are unchanged.
  3. The department dialog's ITC options read "Input tax credit allowed", "Capital goods", "Not allowed", and its local label map is gone.
  4. The material form has "ITC eligibility" `m-itc`. A new material saves `itc: "inputs"` by default, and "Capital goods" saves `capital-goods`. A seeded material without `itc` opens showing "Input tax credit allowed".
  5. Every existing style, product-setup and material test passes unchanged (seed includes 6105 and 6211).
- **Verify:** `cd packages/domain && npx vitest run src/masters src/product && cd ../../apps/web && npx vitest run src/modules/stock/styles src/modules/stock/product-setup src/modules/buying/materials` + dstd + std
- **Deps:** E2.1 (same developer).

### E2.5 Bulk update: dated rate change for ticked codes, move styles, and the epic e2e (L)
- **Files:**
  - `apps/web/src/modules/stock/tax/rate-change-dialog.tsx` (new)
  - `apps/web/src/modules/stock/tax/move-hsn-dialog.tsx` (new)
  - `apps/web/src/modules/stock/tax/bulk.ts` (new: `applyRateChange(codes, change)` and `applyHsnMove(plan, to)`, serial writes)
  - `apps/web/src/modules/stock/tax/tax-page.tsx` (selection and the 2 actions)
  - `apps/web/e2e/e2-tax-master.spec.ts` (new)
  - own test `apps/web/src/modules/stock/tax/tax-bulk.test.tsx`.
- **AC:**
  1. Ticking 6109 and 6110 shows "Change rate for 2 codes". With "Starts on" 2027-04-01 and flat 5%, the preview lists both with "Rate now" and "New rate".
  2. Apply shows the toast "2 HSN codes change to 5% from 1 Apr 2027." Both rows then show "5% from 1 Apr 2027".
  3. Starting on today gives the R4 sentence. Re-applying the same date with 18% replaces it (still 2 entries).
  4. Move 6109 → 6105 in Men tops previews 3 styles and 1 department. Apply shows "3 styles and 1 department now use HSN 6105." The styles and the department now hold 6105, and material GAR-PACE-TEE keeps 6109.
  5. Same code gives "Pick a different HSN code to move to."; an empty plan gives "Nothing uses HSN 6109 in this choice."
  6. e2e (one spec), happy path:
     - finance adds HSN 6114;
     - ticks 6109 and changes its rate from a future date;
     - a buyer moves Men tops 6109 → 6105;
     - a new style with HSN 6105 saves and shows the hint.
  7. e2e key refusals:
     - a start date of today;
     - duplicate code 6109;
     - a style saved with HSN 6111;
     - a store user sees the page read-only.
- **Verify:** `cd apps/web && npx vitest run src/modules/stock/tax` + std. Then: `pnpm build && nice -n 19 pnpm e2e e2e/e2-tax-master.spec.ts e2e/e1-product-hierarchy.spec.ts e2e/selling-till.spec.ts --workers=1`. Then the epic gate (whole suite once) and the Pages steps in `hand-off.md`.
- **Deps:** E2.2 (same developer). The e2e run waits for E2.3 and E2.4 to be merged.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E2.1 (M) | (free: not needed by E2) | E2.1 merged |
| 2 | E2.3 (M) | E2.2 (M) | both merged |
| 3 | E2.4 (M) | E2.5 (L): unit part first, e2e after E2.4 merges | epic gate, founder approval |

Points: **A 6** (E2.1, E2.3, E2.4) · **B 5** (E2.2, E2.5).

E2.1 is the base for every other story, so wave 1 has one writer.

**File ownership** (no file in both queues):
- **A:** `product/hsn.ts`, `product/hierarchy.ts`, `sales/gst.ts`, `masters.ts`, `seed/stock/hsn-codes.json`, `stock/tax/data.ts`, `selling/tax-invoices/data.ts`, `style-form.tsx`, `level-dialog.tsx`, `material-form.tsx`.
- **B:** `stock/tax/tax-page.tsx`, `hsn-dialog.tsx`, `rate-change-dialog.tsx`, `move-hsn-dialog.tsx`, `bulk.ts`, the `/stock/styles/tax` route, `styles-list.tsx`, `e2e/e2-tax-master.spec.ts`.

**Cross-developer deps:**
- E2.2 (B) needs E2.1 (A).
- E2.5's e2e (B) needs E2.3 and E2.4 (A).

## 7. Spec changes (for the test writer; developers do not edit these)
**No existing assertion changes.** The seed includes 6105, 6203 and 6211 (ruling d), and `splitGst` keeps its default rule.

**Unchanged on purpose (checked):**
- `packages/domain/src/sales/gst.test.ts`, `gst.edge.test.ts`, `order-promo.edge.test.ts`: `splitGst` with 4 arguments keeps `legacyRule`.
- `apps/web/src/modules/selling/tax-invoices/data.edge.test.ts:277,295-297,336-341`: 6203 is seeded, the rates are `[5,5,5,18,18,5]`, and the credit for "Shift Hoodie L" stays 18 (its invoice line is 18).
- `tax-invoices/data.test.ts:63,99-101`: credit notes on 6109 copy the invoice's 5%.
- `stock/product-setup/setup-page.test.tsx:36,55`, `setup-page.edge.test.tsx:115,245,269,280,288-291,428`: 6105, 4202 and 6505 are seeded, and the empty message "Enter an HSN code" is unchanged.
- `stock/styles/department-form.edge.test.tsx:191,199,214,228`: 9999 and 1234 are typed but replaced before save; 6211 is seeded and saved.
- `stock/styles/styles.test.tsx:138,152,171`, `styles.edge.test.tsx:137`: 6109.
- `stock/styles/list-levels.edge.test.tsx:447-448`, `list-levels.test.tsx:121`: they assert only "Product setup" and "New style" are absent; the new "Tax master" link does not clash.
- `e2e/e1-product-hierarchy.spec.ts:18,38`, `e1-product-hierarchy.edge.spec.ts:18,40,118-131`: 6105 is seeded.
- No test asserts the old department ITC labels "Inputs" / "Not eligible" (grep: 0 hits).

**Web chunks for the per-story runs:** stock, selling, buying (materials). The epic gate runs the whole suite.

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Who may change HSN codes and GST rates? | D1: finance and the founder. |
| FQ2 | Will your tax adviser confirm the seeded rates (apparel 5% up to ₹2,500 a piece before tax, 18% above; fabrics and trims 5%; packing, buttons, zips, caps and bags 18%)? | D3: demo rates, labelled. |
| FQ3 | When a style moves to another HSN code, must the move wait for a future date, or is "at once" enough? (GST rate changes already carry their date.) | D4: at once. |
| FQ4 | Are 0, 5, 18 and 40% the only GST slabs you need? | D2: yes. |
| FQ5 | Should one style ever have a different ITC eligibility from its department? | No; the department decides (E1). |
| FQ6 | For finished pieces bought from a factory (garment materials), should their HSN follow the style's HSN? | No; materials keep their own HSN. |

## 9. Retrospective
Approved by the founder 2026-12-19 with every demo default (FQ1-FQ6).
- 5 stories in 3 waves with 2 developers; epic gate domain 9,588, web 12,529, e2e 185/185; published gh-pages c275e69.
- Fix rounds: 3 (blank band limit showed a raw zod message; Used by went stale after a move; the gate found UTC-sliced dates, fixed with localToday).
- Kept: seed reproduces the old hard-coded rule, so no existing invoice or test changed.
- Change: the e2e start date 2027-04-01 is hard-coded; refresh it before that date. Merge only after reading the failure count.
