# Epic E3: Company, site and GSTIN settings, with GST accounts mapped automatically

Status: inception done (2026-12-18). **Approved by the founder 2026-12-19.** Planner: lean-planner (Opus), acting as BMAD product owner and analyst. Track F, first epic, ADR range 100-129 (`docs/tracks/track-F-finance.md:5,12`).
Initiative row: `docs/bmad/initiative-back-office.md:60` (size S, no dependencies). **E3 blocks track B's E21** (`initiative-back-office.md:76`; `track-F-finance.md:19`).
Founder answers that apply (`initiative-back-office.md` §5):
- Q1: B2B is in scope.
- Q2/Q3: own website and own stores only.
- Q11: cost centres per store only.
- Q9 (adviser) is open, but it blocks E20 and E21, not E3.

> **Simplified 2026-12-18 (ADR-075, founder: "simple admin console, basic CRUD").** E3.1 and E3.2 are built as written. For the rest:
> - **E3.6:** drop the "state and country are fixed once saved" lock (D2, R7 last sentence). State and PIN are plain fields.
> - **E3.7:** one Playwright spec. The happy path, plus two refusals (wrong check digit, and a store in a state with no GSTIN). Drop the separate edge spec.
> - **E3.3, E3.4 and E3.5:** keep the screens plain: a list, a dialog form, and inline refusals. No extra polish.
> - **Edge tests:** about 10-20 focused cases per story.

## 0. Inputs and what they say

| Source | Finding used here |
|---|---|
| `docs/benchmark/research/e3-company-site-gstin-research.md` | Rules R1-R8, the 8 conflicts (§5), the YAGNI scope (§6) and the open points (§7). The open points are settled by the orchestrator rulings below. |
| Ginesys (`docs/benchmark/census/ginesys/notes-video1.md:12,26-30,105-107`, `gap-matrix.md:20-25`) | The chain is company, then site, then one GSTIN per state. Ginesys makes the user pick 16 GST ledgers by hand; we replace those picks with a derived map. Its pain points: a "Discard changes?" prompt on an untouched form, a Save button disabled with no reason, and sites with a blank state or PIN. |
| ENZI-ERP-V1 (`india-gst.ts:14-44,59`, `entity-admin.ts:493-511`, RULE-A1-02) | A table of 36 current state codes, `gstinState`, and the rule that a site's GSTIN state must match the site. V1 has no check digit and no GST account map. |
| Bigcapital (`docs/benchmark/census/bigcapital/accounting-reports.md:37,82`) | Base currency locks once books exist. Nothing India-specific, and no code to port (ADR-074 does not apply). |
| ADR-055 / ADR-066 to ADR-068 (E8 chart) | System account codes are the posting keys. There is one input GST account, 1400. |

**Orchestrator rulings (decisions):**
- **(a)** The four demo GSTINs stay unchanged, because they are the keys of invoice series used across tests. They keep `demo: true` and are exempt from the check digit. Any GSTIN added, or any GSTIN whose number is edited, must pass the GSTN check digit. In `GstRegistrationSchema`, `demo` becomes an optional boolean, so old data still parses.
- **(b)** E3 may edit `apps/web/src/modules/stock/locations/location-form.tsx` (and the detail page) to add state and PIN on India sites.
- **(c)** E3 adds no input GST account per head. The account map is derived and read-only, from the existing chart (1400, 2200, 2210, 2220, 1410). Splitting input GST is E22's job.
- **(d)** Telangana keeps our key `TG`. Singapore holds a UEN, not a GSTIN. A company has one GSTIN per state. A site's GSTIN is derived from the site's state.

## 1. Current code (grounding)

| What | Where | Note |
|---|---|---|
| State table | `packages/domain/src/sales/gst.ts:4-6` | 8 states (`MH DL HR KA TG TN WB RJ`). `StateAbbr` is `keyof`. |
| Registration schema | `gst.ts:10-20` | `demo: z.literal(true)` (`:18`). `locationIds` has min 1. |
| Demo GSTINs (constant) | `gst.ts:23-60` | MH `27AAEZD1234A1Z5`, DL `07AAEZD1234A1Z6`, KA `29AAEZD1234A1Z3`, TG `36AAEZD1234A1Z8`. The same data is in `apps/web/src/data/seed/selling/gst-registrations.json`. |
| `registrationFor(locationId)` | `gst.ts:62-66` | Reads the constant. |
| Invoice series | `packages/domain/src/sales/invoice.ts:20-35` | `nextNumber` checks the GSTIN against the constant (`:21`). The number prefix is the state key. |
| Web readers | `selling/tax-invoices/data.ts:3,45-54,85,104,131,138`; `tax-invoice-list.tsx:4,17,33,102`; `tax-invoice-print.tsx:3,30`; `selling/till/data.ts:7,137` | All of them read the constant directly. `STATE_NAMES` has 8 entries, typed `Record<StateAbbr,string>` (`data.ts:45`). |
| Company | `packages/domain/src/masters.ts:20-26`; seed `apps/web/src/data/seed/companies.json` | Has `{id,name,country,currency}` only. Repo `companies` v1, not exported (`apps/web/src/modules/buying/masters.ts:23-26`). |
| Location | `masters.ts:46-55`; seed `locations.json` (17 rows) | No state and no PIN. Repo `locations` **v2** (`buying/masters.ts:21`). Own sites in India: `loc-hq`, `loc-bhiwandi` and four stores. Mills and factories belong to suppliers (`sup-x` maps to `loc-x`). |
| Location screens | `apps/web/src/modules/stock/locations/location-form.tsx:22,51-141`, `location-detail.tsx:120-135` | Founder only (`location.manage`). New form defaults: kind `store`, country `India`. |
| GST accounts | `packages/domain/src/finance/books.ts:69-70,75-77`; `post-selling.ts:56-60`; `post-buying.ts:144,188,265` | 1400 GST input, 1410 Import IGST recoverable, 2200/2210/2220 CGST/SGST/IGST output. |
| Settings | `apps/web/app/(console)/settings/page.tsx:22-70` | Cards for users, roles, approvals and audit. No company or GSTIN screen. |
| Store helper | `apps/web/src/data/local-store.ts:23,121` | Key format `enzi:v<version>:<name>`. Seed rows need an `id`. A row that fails to parse reseeds the store. |

## 2. Epic spec

### 2.1 Rules (exact sentences)

GSTIN input is trimmed and upper-cased before every check. `gstinProblem` returns the **first** sentence that fails, in this order: R1 empty, R5 number in use, R1 shape, R2, R5 state move, R3, R4, legal name, address.

- **R1 Shape.** Format: 2-digit state code, 10-character PAN, entity character (1-9 or A-Z), a literal `Z`, then 1 check character. Regex: `^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$` (unchanged, `gst.ts:8`).
  - Empty: **"Enter the GSTIN."**
  - Bad shape: **"Enter a 15-character GSTIN, like 27AAPFU0939F1ZV."**
- **R2 State from the prefix.** The first 2 characters are looked up in the 36-code table (§3.1). Unknown codes (00, 25, 28, 39, 97, 99 and every other code not in the table) are refused: **"28 is not a GST state code in use."** The sentence is `"<code> is not a GST state code in use."`. State and state code are never typed by the user; they are computed from the GSTIN and checked on write.
- **R3 Check digit (GSTN algorithm).**
  - Charset `0-9A-Z`, with values 0 to 35.
  - For each of the first 14 characters, with index i counted from 0: factor = 1 when i is even, 2 when i is odd. p = value × factor. term = ⌊p/36⌋ + (p mod 36).
  - check = charset[(36 − (Σterms mod 36)) mod 36].
  - Refusal: **"This GSTIN's last character is wrong. It should be 8."** The sentence is `"This GSTIN's last character is wrong. It should be <c>."`.
  - **Exemption:** a record with `demo: true` whose number has not changed skips R3. Changing the number drops `demo`. New records never have `demo`.
  - Worked example 1, `27AAPFU0939F1Z` (the widely quoted sample):

    | i | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
    |---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
    | char | 2 | 7 | A | A | P | F | U | 0 | 9 | 3 | 9 | F | 1 | Z |
    | value×factor | 2 | 14 | 10 | 20 | 25 | 30 | 30 | 0 | 9 | 6 | 9 | 30 | 1 | 70 |
    | term | 2 | 14 | 10 | 20 | 25 | 30 | 30 | 0 | 9 | 6 | 9 | 30 | 1 | 1+34=35 |

    The sum is 221, and 221 mod 36 = 5. Then (36−5) mod 36 = 31, which is **V**. So `27AAPFU0939F1ZV` is valid.
  - Worked example 2, `24AAEZD1234A1Z` (Gujarat): the terms are 2, 8, 10, 20, 14, 35, 13, 2, 2, 6, 4, 20, 1, 35. The sum is 172, and 172 mod 36 = 28, so the check is **8**. `24AAEZD1234A1Z8` is valid. `24AAEZD1234A1Z0` is refused with "...It should be 8."
  - Zero case: `27AAEZD1234B1Z` has sum 180, and 180 mod 36 = 0, so the check is **0**. `27AAEZD1234B1Z0` is valid.
  - Other valid examples: `33AAEZD1234A1Z9` (Tamil Nadu), `32AAEZD1234A1ZB` (Kerala).
  - The four demo GSTINs fail R3. Their correct check characters would be 2, 4, Y and 3. They are exempt under ruling (a).
- **R4 One GSTIN per state per company.** Only the company whose country is India holds GSTINs.
  - A second GSTIN with the same state code is refused: **"ENZI India already has a GSTIN for Maharashtra (27AAEZD1234A1Z5)."** The sentence is `"<company> already has a GSTIN for <state name> (<existing gstin>)."`.
  - Worked: adding `27AAEZD1234B1Z0` (valid, Maharashtra) gives this sentence.
  - The same GSTIN twice is covered by this rule. Different states may share the PAN (characters 3-12), as all four demo GSTINs do.
- **R5 Editing a GSTIN.**
  - Legal name and registered address can be edited at any time.
  - Blank legal name: **"Enter the legal name."** Blank address: **"Enter the registered address."**
  - The number may change only while no tax invoice or credit note carries it: **"Tax invoices already carry 27AAEZD1234A1Z5, so its number cannot change."**
  - The state prefix never changes: **"A GSTIN cannot move to another state. Add a new GSTIN for Gujarat instead."** The sentence is `"...for <new state name> instead."`.
  - There is no delete and no end date.
- **R6 A site's GSTIN is derived.**
  - A site needs a GSTIN when `country === "India"` and `kind` is store, warehouse or office.
  - Its GSTIN is the record whose `state` equals `site.state`.
  - `registrationsFrom(records, locations)` returns `GstRegistration[]`, with `locationIds` = the ids of those sites, in locations order (may be empty).
  - Other sites never have a GSTIN: Singapore, and supplier mills and factories.
  - Worked: Bandra store (MH), Bhiwandi warehouse (MH) and the Mumbai head office (MH) all get `27AAEZD1234A1Z5`. Khan Market (DL) gets `07AAEZD1234A1Z6`. Indiranagar (KA) gets `29…Z3`. Jubilee Hills (TG) gets `36…Z8`. These sets equal today's `locationIds` in `gst.ts:30,39,48,57`.
- **R7 Site state and PIN** (only for sites that need a GSTIN, R6).
  - No state: **"Choose the state this site is in."**
  - PIN must match `^[1-9]\d{5}$`, otherwise: **"Enter the 6-digit PIN code, like 400050."**
  - No GSTIN for the chosen state: **"ENZI India has no GSTIN for Kerala. Add one in Settings, GSTINs first."**
  - Once a state is saved, State and Country are read-only (D2), with the hint **"A site's state cannot change. Add a new site instead."**
  - Other sites do not show the fields, and save `state` and `pin` as undefined.
- **R8 GST accounts, derived and read-only.** One set per company book, from the system codes of the starter chart. Names come from the live chart, so a renamed account still shows.

  | Key | Label | Code |
  |---|---|---|
  | outputCgst | CGST on sales | 2200 |
  | outputSgst | SGST on sales | 2210 |
  | outputIgst | IGST on sales | 2220 |
  | input | GST paid on buys | 1400 |
  | importIgst | IGST paid on imports | 1410 |

  - Worked: a sale of ₹1,050 at Bandra at 5% has taxable value ₹1,000. CGST ₹25 is credited to 2200 and SGST ₹25 to 2210, with the line tagged `loc-store-bandra`, which gives `27AAEZD1234A1Z5`.
  - The same goods shipped to Karnataka from Bhiwandi carry IGST ₹50, credited to 2220.
  - Posting stays as it is (`gstSides`, `post-selling.ts:56-60`). The map only explains it.
- **R9 Company.**
  - Blank name: **"Enter the company name."**
  - Legal name and registered address are optional and trimmed.
  - The tax ID is optional. In India it is a PAN `^[A-Z]{5}\d{4}[A-Z]$`, otherwise **"Enter a 10-character PAN, like AAEZD1234A."** In Singapore it is a UEN `^(\d{8}[A-Z]|\d{9}[A-Z]|[TSR]\d{2}[A-Z]{2}\d{4}[A-Z])$`, otherwise **"Enter a UEN, like 201912345K."**
  - Country and currency are always read-only.
- **R10 Save.**
  - Closing or cancelling never asks to discard changes.
  - Save is never disabled. Refusals appear under the field and nothing is saved.
  - Toasts:
    - **"ENZI India is saved."**
    - **"24AAEZD1234A1Z8 is added for Gujarat."**
    - **"27AAEZD1234A1Z5 is saved."**
  - History is the audit trail, which `local-store` writes automatically. There are no extra activity lines.
- **R11 Permission.**
  - Company and GSTIN editing reuse `money.post` (finance and the founder).
  - Other roles see the pages read-only, with **"Only finance and the founder can change company details and GSTINs."**
  - Sites stay `location.manage` (founder only).

### 2.2 Constraints
- `GST_REGISTRATIONS` stays exported, unchanged, and still equal to the JSON seed. It is the default argument of `registrationFor` and `nextNumber`, so domain tests keep working. After E3.3, no non-test file under `apps/web/src` reads it.
- Existing schemas only gain optional fields, so old rows parse. The one exception is the locations store, which goes to v3 (§3.4).
- E3 adds no new dependency, no new `@enzi/ui` component, no nav change and no new permission.
- Developers never edit `*.edge.test.*` files. Spec changes (§7) go to the test writer.

### 2.3 Done when
1. Every story is `[x]` with its commit. The gate is green: lint, typecheck, domain and web unit tests (selling, stock, settings, data and money chunks), and build.
2. The E3.7 Playwright specs pass, and Pages is republished.
3. The founder approves.

### 2.4 Out of scope (YAGNI)
- E-invoice, PPOB, cess, registration dates and end dates, an "extinct" flag.
- Splitting input GST per head (E22), any new chart account.
- A city master, terminal or channel readiness, number-series screens.
- VAT or GST for Singapore. Tax IDs other than PAN and UEN.
- Logo, language, date format, editing the fiscal year.
- Checking that a GSTIN's PAN matches the company PAN.
- A check digit on supplier GSTINs (FQ4).
- A per-site GSTIN override (R4 makes it impossible). A "same GSTIN?" helper (E21 compares `registrationFor(a).gstin`).

### 2.5 Demo defaults (labelled; the founder can change them)
| # | Question | Demo default |
|---|---|---|
| D1 | Who edits company details and GSTINs | Finance and the founder (`money.post`). |
| D2 | Can a site move to another state | No. State and country are fixed once a state is saved. |
| D3 | The four demo GSTINs | Kept, `demo: true`, exempt from R3 (ruling a). |
| D4 | Which sites need a state, a PIN and a GSTIN | India store, warehouse and office. Mills and factories belong to suppliers. |
| D5 | Fiscal year | April for both companies (`books.json`). Not shown or edited in E3. |
| D6 | Singapore | Holds a UEN. No GSTIN page entry. |

### 2.6 Design calls (with reasons)
1. **A store, with the constant kept as the seed and the default.** This is the same pattern as E8's `STARTER_CHART` default. Domain tests stay unchanged, and web code passes the live list.
2. **`locationIds` is derived, not stored.** The stored record drops it, and `registrationsFrom` builds it from site states. There is one source of truth (ADR-066 "data once").
3. **The schema refine applies the check digit unless `demo`.** It also checks that `stateCode` = the table code = the GSTIN prefix. This keeps today's assertions true (`gst.edge.test.ts:210-211`) for the right reason.
4. **The state table grows to 36 entries.** Adding a GSTIN for any real state is the point of the register. Telangana stays `TG` (ruling d).
5. **The account map is a constant plus live names.** Nothing is stored and there is nothing to undo, which meets ADR-066's automation rule.

## 3. Data

### 3.1 State table (`gst.ts`, in code order)
01 JK Jammu and Kashmir · 02 HP Himachal Pradesh · 03 PB Punjab · 04 CH Chandigarh · 05 UK Uttarakhand · 06 HR Haryana · 07 DL Delhi · 08 RJ Rajasthan · 09 UP Uttar Pradesh · 10 BR Bihar · 11 SK Sikkim · 12 AR Arunachal Pradesh · 13 NL Nagaland · 14 MN Manipur · 15 MZ Mizoram · 16 TR Tripura · 17 ML Meghalaya · 18 AS Assam · 19 WB West Bengal · 20 JH Jharkhand · 21 OD Odisha · 22 CG Chhattisgarh · 23 MP Madhya Pradesh · 24 GJ Gujarat · 26 DH Dadra and Nagar Haveli and Daman and Diu · 27 MH Maharashtra · 29 KA Karnataka · 30 GA Goa · 31 LD Lakshadweep · 32 KL Kerala · 33 TN Tamil Nadu · 34 PY Puducherry · 35 AN Andaman and Nicobar Islands · 36 TG Telangana · 37 AP Andhra Pradesh · 38 LA Ladakh.

That is 36 entries. 25, 28, 97 and 99 are refused.
- `STATE_CODES` is a `{abbr: code}` object literal in this order.
- `STATE_NAMES` is a `Record<StateAbbr,string>`.
- `STATE_ABBRS` follows the same order.

### 3.2 Schemas
- `GstRegistrationBaseSchema` (object): `gstin`, `state` enum, `stateCode`, `legalName`, `address`, `locationIds` (min 1, unchanged), `demo: z.boolean().optional()`.
- `GstRegistrationSchema = Base.superRefine(checkRegistration)`.
- `GstinRecordSchema = Base.omit({locationIds}).extend({id, createdAt, updatedAt}).superRefine(checkRegistration)`.
- `CompanySchema` gains optional fields `legalName`, `address`, `taxId`.
- `LocationBaseSchema` gains optional fields `state` (`z.enum(STATE_ABBRS)`) and `pin` (`^[1-9]\d{5}$`).

### 3.3 localStorage keys and seeds
| Key | Status | Seed |
|---|---|---|
| `enzi:v1:gst-registrations` | **new**; repo `gst-registrations`, idPrefix `gst` | `gst-registrations.json` (file unchanged), mapped to `{id: "gst-<stateCode>", gstin, state, stateCode, legalName, address, demo}`, which gives `gst-27`, `gst-07`, `gst-29`, `gst-36`. |
| `enzi:v3:locations` | version bumped from **v2** | `locations.json`. New fields on 6 rows: `loc-hq` MH 400051 · `loc-bhiwandi` MH 421302 · `loc-store-bandra` MH 400050 · `loc-store-khan` DL 110003 · `loc-store-indira` KA 560038 · `loc-store-jubilee` TG 500033. No other row changes. |
| `enzi:v1:companies` | version unchanged | `co-sg`: legalName "ENZI Apparel Pte Ltd (demo)", address "Tanjong Pagar, Singapore (demo)", taxId "201912345K". `co-in`: legalName "ENZI Apparel Pvt Ltd (demo)", address "Bandra Kurla Complex, Mumbai, Maharashtra 400051 (demo)", taxId "AAEZD1234A". All values are fictional. |

### 3.4 Migration
- **Locations go from v2 to v3.** Saved rows from before E3 have no state, so they would derive no GSTIN and the till would throw. The bump discards a visitor's saved location edits and reseeds them (precedent: v2).
- **Companies need no migration.** The new fields are optional, and there is no screen that could have saved older rows.
- **GSTINs:** the new store starts from the seed. Saved invoices keep their `supplierGstin` and `supplierAddress` snapshots unchanged.
- **How readers get registrations:**
  - `loadRegistrations()` (in `settings/gstins/data.ts`) returns `registrationsFrom(await gstinRepo.list(ALL), await locationRepo.list(ALL))`.
  - The hook `useGstRegistrations()` returns `{registrations, records, isPending}`.
  - `registrationFor(locationId, registrations = GST_REGISTRATIONS)` and `nextNumber(scope, existing, registrations = GST_REGISTRATIONS)` take the list as an argument.
  - Tax invoices (`issueTaxInvoice`, `issueCreditNote`, `build`), the list, the print view and the till all pass the loaded list.

## 4. Screens

### 4.1 `/settings/company` (thin route, `CompanyPage`)
- PageHeader with eyebrow "Settings", title "Company", subtitle "Your companies. Country and currency are fixed."
- One `Card` per company: name, legal name, registered address, "PAN" (India) or "UEN" (Singapore), country, currency.
- Button "Edit ENZI India" opens a `Dialog` titled "Edit ENZI India", with fields:
  - "Company name" `co-name`
  - "Legal name" `co-legal`
  - "Registered address" `co-address` (`Textarea`)
  - "PAN" or "UEN" `co-taxid`
  - Country and currency as plain text.
- Buttons "Save" and "Cancel".
- The India card links "GSTINs" to `/settings/gstins`. The Singapore card notes "ENZI Singapore holds a UEN, not a GSTIN."
- Without `money.post`: no Edit buttons, and the R11 sentence.

### 4.2 `/settings/gstins` (thin route, `GstinsPage`)
- PageHeader with eyebrow "Settings", title "GSTINs", subtitle "ENZI India's GST registrations, one per state. Each site uses the GSTIN of its state."
- `DataTable` with aria-label "GSTINs" and columns:
  - GSTIN (mono), with a "Demo" `Badge` when `demo`
  - State, e.g. "Maharashtra (27)"
  - Legal name
  - Sites: names joined by ", ", or "No sites yet"
  - Button "Edit <gstin>".
- Button "Add GSTIN" opens a `Dialog` titled "Add a GSTIN". Edit opens "Edit <gstin>". Fields:
  - "GSTIN" `g-gstin`, with the `FieldHint` "State: Gujarat" once 2 known digits are typed
  - "Legal name" `g-legal`, prefilled from the company legal name
  - "Registered address" `g-address`.
  - Refusals appear under GSTIN (R1-R5) or under the field they concern.
- `Card` "GST accounts" with the description "Every GSTIN of ENZI India posts to these accounts of the chart. They are set by the system and cannot be picked." It has 5 rows "<label>: <code> <live name>" (R8).
- Empty state "No GSTINs yet." with "Add one for each state where ENZI India has a store, warehouse or office."
- Read-only follows R11.

### 4.3 Settings landing (`app/(console)/settings/page.tsx`)
Two new cards:
- "Company": "Names, addresses and tax IDs of your companies."
- "GSTINs": "GST registrations per state, and the GST accounts they post to."

### 4.4 Location form and detail
- For India store, warehouse and office only:
  - "State" `Select` `l-state`, with options "Maharashtra (MH)" and so on, in table order.
  - "PIN code" `Input` `l-pin`.
  - "GSTIN" read-only text `l-gstin`: "27AAEZD1234A1Z5 (Maharashtra)" or "No GSTIN for Kerala yet".
- R7 refusals appear under State and PIN. Once a state is saved, State and Country are disabled, with the R7 hint.
- The detail page adds FactRows "State", "PIN code" and "GSTIN" for those sites.

## 5. Draft ADRs (the orchestrator appends them)
- **ADR-100 — GSTINs are an editable store; one per state per company (E3, 2026-12-18).**
  - GST registrations move from the code constant to the localStorage store `enzi:v1:gst-registrations`, seeded from `gst-registrations.json`.
  - `GST_REGISTRATIONS` stays as the seed and as the default argument of `registrationFor` and `nextNumber`. Web code reads the store.
  - Only the India company holds GSTINs, one per state. ENZI Singapore holds a UEN.
  - Company and GSTIN editing reuse `money.post`; there is no new permission.
  - The number of a GSTIN that a tax document carries is frozen. A GSTIN never moves to another state and is never deleted.
- **ADR-101 — GSTN check digit on new or changed GSTINs; demo GSTINs exempt (E3, 2026-12-18).**
  - `GstRegistrationSchema` refines with the GSTN mod-36 check digit unless `demo` is true. `demo` becomes an optional boolean.
  - The four demo GSTINs (`27AAEZD1234A1Z5`, `07…Z6`, `29…Z3`, `36…Z8`) fail the check digit. They stay unchanged as invoice-series keys used across tests, and keep `demo: true`.
  - Changing a demo GSTIN's number drops the exemption.
  - Supplier GSTINs are unchanged (format only).
- **ADR-102 — A site's GSTIN is derived from its state; sites gain state and PIN (E3, 2026-12-18).**
  - India stores, warehouses and offices carry `state` and `pin`. Their GSTIN is the company's GSTIN for that state; `locationIds` is derived, not stored.
  - State and country are fixed once a state is saved (demo default).
  - The locations store goes to v3, so saved rows without a state cannot break the till.
  - Mills and factories belong to suppliers and need no GSTIN.
- **ADR-103 — The GST account map is derived and read-only (E3, 2026-12-18).**
  - Output 2200/2210/2220, input 1400 and import IGST 1410, from the system codes of the starter chart (ADR-066 to ADR-068). Shown with live names, never picked or stored. Posting rules are unchanged.
  - Input GST per head (CGST/SGST/IGST input accounts) is deferred to E22.
- **ADR-104 — The state table has the 36 current GST state codes; Telangana stays TG (E3, 2026-12-18).**
  - Replaces the 8-state table. Abbreviations follow V1's `india-gst.ts` (ISO 3166-2:IN), except 36 = `TG`, because stored data and tests use `TG`.
  - Codes 25, 28, 97 and 99 are refused.

## 6. Stories (build order)

"+ std" = `pnpm --filter web lint && pnpm turbo run typecheck --concurrency=1`; "+ dstd" = `pnpm --filter @enzi/domain lint && pnpm turbo run typecheck --concurrency=1`. Thin route files and the developer's own `*.test.*` files do not count toward the 5-file limit. Heavy runs use `nice -n 19` and `--maxWorkers=1`. Vitest TZ comes from config (ADR-064).

### E3.1 Domain: state table, GSTIN rules, registrations from a list, GST account map (M)
- **Files:**
  - `packages/domain/src/sales/gst.ts:1-66`
  - `packages/domain/src/sales/invoice.ts:1-35`
  - `packages/domain/src/finance/gst-accounts.ts` (new)
  - `apps/web/src/modules/selling/tax-invoices/data.ts:3,45-54`: delete the local `STATE_NAMES` and import the domain one, so typecheck stays green
  - `packages/domain/src/sales/gstin.test.ts` (new).
- **AC:**
  1. §3.1 table: `STATE_CODES` (36 entries), `STATE_NAMES`, `STATE_ABBRS`.
  2. §3.2 schemas. The 4 constants and the JSON seed still parse. `{...MH, demo:false}` and `{...MH, state:"GJ"}` are refused.
  3. `gstinCheckChar(first14)` and `isValidGstin(s)`. The §2.1 R3 worked examples hold: V, 8, 0, 9, B, and the demo values 2, 4, Y, 3.
  4. `gstinProblem(next, {records, before?, issued, companyName})` returns the R1-R5 sentences in the stated order, or `null`.
  5. `registrationsFrom(records, locations)` (R6). `registrationFor(locationId, registrations = GST_REGISTRATIONS)`, with the message unchanged. `nextNumber(scope, existing, registrations = GST_REGISTRATIONS)`.
  6. `siteGstProblem(site, registrations, companyName)` returns `{field: "state"|"pin", message}` or `null` (R7).
  7. `GST_ACCOUNTS`: the 5 R8 rows, each code in `STARTER_CHART`.
  8. Edge cases: lowercase input with spaces around it is accepted after normalising; codes 00/25/28/97/99 are refused; a record with no sites gets `locationIds: []`.
- **Verify:** `cd packages/domain && npx vitest run src/sales src/finance/gst-accounts src/finance/post-selling` + dstd
- **Deps:** none. **Spec changes:** §7 items 1-2. **First tool:** lines given.

### E3.2 Masters and seeds: company fields, site state and PIN, locations v3 (M)
- **Files:**
  - `packages/domain/src/masters.ts:20-26,46-55`
  - `apps/web/src/data/seed/companies.json`
  - `apps/web/src/data/seed/locations.json` (6 rows)
  - `apps/web/src/modules/buying/masters.ts:21-26`
  - `apps/web/src/data/seed/e3-sites-seed.test.ts` (new).
- **AC:**
  1. `CompanySchema` gains optional `legalName`, `address` and `taxId`. `companyProblem(input, country)` returns the R9 sentences or `null`.
  2. `LocationBaseSchema` gains optional `state` and `pin`.
  3. Seeds follow §3.3 exactly.
  4. `locationRepo` is version 3. `companyHooks` is exported. The companies store stays v1.
  5. Seed test: the 6 India own sites have a state and a PIN; `loc-sg`, the mills and the factories have neither; both companies pass `companyProblem`.
- **Verify:** `cd packages/domain && npx vitest run src/masters && cd ../../apps/web && npx vitest run src/data src/modules/stock src/modules/buying` + std
- **Deps:** none. The seed states MH, DL, KA and TG exist in both the old and the new table. **Spec change:** §7 item 3.

### E3.3 GSTIN store and every reader (L)
- **Files:**
  - `apps/web/src/modules/settings/gstins/data.ts` (new)
  - `apps/web/src/modules/selling/tax-invoices/data.ts:85-163`
  - `apps/web/src/modules/selling/tax-invoices/tax-invoice-list.tsx:4,17,31-37,100-106`
  - `apps/web/src/modules/selling/tax-invoices/tax-invoice-print.tsx:3,30`
  - `apps/web/src/modules/selling/till/data.ts:7,137`.
- **AC:**
  1. Repo and hooks as in §3.3 and §3.4, with `loadRegistrations()` and `useGstRegistrations()`.
  2. Invoices, credit notes, the list (chips, GSTIN filter, labels), the print legal name and the till all read the store. Seed invoice numbers and totals are identical to today, so existing selling tests stay green.
  3. Changing the MH record's address in the store changes `supplierAddress` on the next MH invoice.
  4. `issuedGstins(): Promise<Set<string>>` covers the `supplierGstin` of invoices and credit notes.
  5. `grep -rn "GST_REGISTRATIONS" apps/web/src --include=*.ts --include=*.tsx | grep -v test` prints nothing.
- **Verify:** `cd apps/web && npx vitest run src/modules/settings/gstins src/modules/selling src/data/pos-sales src/data/shipped src/data/gst-registrations` + std
- **Deps:** E3.1 (same developer), E3.2 merged.

### E3.4 Company page (S)
- **Files:**
  - `apps/web/src/modules/settings/company-page.tsx` (new)
  - `apps/web/app/(console)/settings/company/page.tsx` (new, thin)
  - `apps/web/src/modules/settings/company-page.test.tsx` (new).
- **AC:**
  1. §4.1 labels and ids. Both companies are shown.
  2. Edit saves name, legal name, address and tax ID, with the toast "ENZI India is saved."
  3. A bad PAN or UEN, or a blank name, shows the R9 sentence and saves nothing.
  4. Country and currency are not editable.
  5. A store user sees the page read-only, with the R11 sentence.
  6. Cancel on an untouched form closes it with no prompt.
- **Verify:** `cd apps/web && npx vitest run src/modules/settings` + std
- **Deps:** E3.2 (same developer).

### E3.5 GSTIN register page and settings cards (M)
- **Files:**
  - `apps/web/src/modules/settings/gstins/gstins-page.tsx` (new)
  - `apps/web/src/modules/settings/gstins/gstin-dialog.tsx` (new)
  - `apps/web/app/(console)/settings/gstins/page.tsx` (new, thin)
  - `apps/web/app/(console)/settings/page.tsx:22-70`
  - `apps/web/src/modules/settings/gstins/gstins-page.test.tsx` (new).
- **AC:**
  1. §4.2 table: 4 seed rows with Demo badges. The MH row's sites are "ENZI head office Mumbai, Bhiwandi warehouse, Mumbai Bandra store".
  2. Add `24AAEZD1234A1Z0` shows "…It should be 8." Add `24AAEZD1234A1Z8` saves, with the toast "24AAEZD1234A1Z8 is added for Gujarat." and the sites cell "No sites yet".
  3. `27AAEZD1234B1Z0` gives the R4 sentence. `28…` gives the R2 sentence.
  4. Editing the `27AAEZD1234A1Z5` number gives the "already carry" sentence (seeded invoices). Its address can be edited and saved.
  5. The GST accounts card shows the 5 rows with live names.
  6. Read-only without `money.post`.
  7. The landing page has the cards "Company" and "GSTINs".
- **Verify:** `cd apps/web && npx vitest run src/modules/settings "app/(console)/settings"` + std
- **Deps:** E3.3 (same developer), E3.4 merged (link target).

### E3.6 Location form and detail: state, PIN, derived GSTIN (M)
- **Files:**
  - `apps/web/src/modules/stock/locations/location-form.tsx:22,51-141`
  - `apps/web/src/modules/stock/locations/location-detail.tsx:120-135`
  - `apps/web/src/modules/stock/locations/locations-gst.test.tsx` (new).
- **AC:**
  1. §4.4 fields appear only for India store, warehouse and office. They hide, and save undefined, for other countries or for mill or factory.
  2. A new store "Pune store", MH, 411001 saves and shows GSTIN `27AAEZD1234A1Z5`.
  3. No state, a bad PIN, or Kerala (no GSTIN) shows the R7 sentences and saves nothing.
  4. Editing Bandra shows State and Country disabled, with the hint.
  5. The detail page shows State, PIN code and GSTIN.
- **Verify:** `cd apps/web && npx vitest run src/modules/stock` + std
- **Deps:** E3.2 (same developer), E3.3 merged (`useGstRegistrations`). **Spec changes:** §7 items 4-6.

### E3.7 E2E and publish (M)
- **Files:**
  - `apps/web/e2e/e3-company-gstin.spec.ts` (new)
  - `apps/web/e2e/e3-company-gstin.edge.spec.ts` (new).
- **AC (happy path):**
  1. A finance user edits the ENZI India legal name.
  2. On GSTINs, the user adds `24AAEZD1234A1Z8`.
  3. The founder adds "Ahmedabad store" (Gujarat, 380009). Its GSTIN shows `24AAEZD1234A1Z8`, and the Gujarat row lists the store.
- **AC (edge):** `24…Z0` refused (should be 8) · `27AAEZD1234B1Z0` refused (R4) · MH number change refused · a store in Kerala refused · Bandra state disabled · a store user sees both pages read-only · ENZI Singapore shows its UEN.
- **Verify:** `cd apps/web && pnpm build && nice -n 19 pnpm e2e e2e/e3-company-gstin.spec.ts e2e/e3-company-gstin.edge.spec.ts e2e/wave-g-stock.spec.ts e2e/selling-till.spec.ts --workers=1`, then the Pages steps in `hand-off.md`.
- **Deps:** all.

### 6.1 Waves and balance (2 developers; S=1, M=2, L=3)
| Wave | Dev A | Dev B | Gate before next |
|---|---|---|---|
| 1 | E3.1 (M) | E3.2 (M) | both merged |
| 2 | E3.3 (L) | E3.4 (S) | both merged |
| 3 | E3.5 (M) | E3.6 (M) | both green |
| 4 | epic gate | E3.7 (M) | founder approval |

Points: A 7 (E3.1, E3.3, E3.5) · B 7 (E3.2, E3.4, E3.6, E3.7).

**File ownership:**
- **A:** `gst.ts`, `invoice.ts`, `finance/gst-accounts.ts`, `tax-invoices/data.ts`, `tax-invoice-list.tsx`, `tax-invoice-print.tsx`, `till/data.ts`, `settings/gstins/*`, the gstins route, `settings/page.tsx`.
- **B:** `masters.ts` (domain), `companies.json`, `locations.json`, `buying/masters.ts`, `settings/company-page.tsx`, the company route, `location-form.tsx`, `location-detail.tsx`, the e2e specs.
- No file is in both queues.

**Cross-developer deps:**
- E3.3 (A) needs E3.2 (B).
- E3.5 (A) needs E3.4 (B), for the link only.
- E3.6 (B) needs E3.3 (A).
- E3.7 needs everything.

## 7. Spec changes (for the test writer; developers do not edit these)
1. `packages/domain/src/sales/gst.edge.test.ts:174-179`: the test title becomes "is the 36 current GST state codes, TG for Telangana". `STATE_CODES` must equal the §3.1 object, and `STATE_ABBRS` must equal its 36 keys in §3.1 order (JK … LA). (E3.1)
2. `packages/domain/src/sales/gst.edge.test.ts:158`: `["XX", "", "GJ"]` becomes `["XX", "", "XY"]`, because GJ is now a known state. (E3.1)
3. `apps/web/src/modules/stock/moves/moves.edge.test.tsx:39`: `"enzi:v2:locations"` becomes `"enzi:v3:locations"`. (E3.2)
4. `apps/web/src/modules/stock/locations/locations.edge.test.tsx:249-254, 289-299, 314-328` (the new-store tests that expect a save): before Save, pick State "Maharashtra (MH)" and type PIN code "411001". (E3.6)
5. `apps/web/src/modules/stock/locations/locations.test.tsx:83-101`: the same State and PIN before the first "Save location". (E3.6)
6. `apps/web/e2e/wave-g-stock.spec.ts:31` (after City "Pune"): pick State "Maharashtra (MH)" and fill "PIN code" with "411001". (E3.6, run in E3.7)

**Unchanged on purpose:**
- `gst.test.ts:33-53` and `gst.edge.test.ts:182-226`: the constant is unchanged, the demo GSTINs are exempt, and `GJ` and `demo:false` are still refused through the refine.
- `invoice*.test.ts` and `invoice-series.edge.test.ts`: they use the default list.
- `pos-sales-seed*.test.ts:72/171`, `gst-registrations-seed.edge.test.ts`, `suppliers-seed.edge.test.ts:39` (`GSTIN_FORMAT` unchanged), `shipped-seed.edge.test.ts:61,208`.
- `till/data.edge.test.ts:442`.
- Location tests that edit seeded sites: v3 seeds carry a state.

**Web chunks for the gate:** selling, stock, settings, data, money (chart names).

## 8. Founder questions (none blocking; the §2.5 defaults apply)
| # | Question | Demo default |
|---|---|---|
| FQ1 | Who may change company details and GSTINs? | D1: finance and the founder. |
| FQ2 | May a store or warehouse ever move to another state? | D2: no; add a new site. |
| FQ3 | Are PIN and state required on every India store, warehouse and office? | D4: yes. |
| FQ4 | Should supplier GSTINs also be checked with the check digit? | Not in E3 (format only). |
| FQ5 | Does ENZI own any factory in India that needs a GSTIN? | No; mills and factories are suppliers'. |
| FQ6 | Replace the four demo GSTINs with check-digit-valid ones later? | D3: keep them, exempt. |

## 9. Retrospective
Approved by the founder 2026-12-19 with every demo default (FQ1-FQ6).
- 7 stories in 3 waves; published gh-pages f8dcd98.
- Fix rounds: 3 (double-click saved the company twice; the till wrote the sale before the GSTIN check; the edge test misread the audit lines). One ruling: two field errors may show at once (E3.6).
- Kept: the code constant as the default argument while the store becomes the source (copied by E2).
- Change: plan screens as plain admin forms from the start (ADR-075 landed mid-epic).
